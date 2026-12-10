const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Database = require("better-sqlite3");
const { runMigrations } = require("../electron/migrations.cjs");
const { executePosCommand, PosDomainError } = require("../electron/posTransactionDomain.cjs");
const shiftService = require("../electron/shiftService.cjs");

async function createMigratedDb() {
  const raw = new Database(":memory:");
  const db = {
    raw,
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => raw.prepare(sql).run(...params),
    transaction: async (queries) => {
      const tx = raw.transaction((ops) => {
        for (const op of ops) raw.prepare(op.sql).run(...(op.params || []));
      });
      tx(queries);
    },
  };
  await runMigrations(db);
  return { raw, db };
}

test("Slice 1: Custom non-inventory items complete checkout without stock lookup", async () => {
  const { raw } = await createMigratedDb();
  const orderId = crypto.randomUUID();
  const res = executePosCommand(raw, "checkout", {
    requestId: crypto.randomUUID(),
    orderId,
    storeId: "default",
    paymentMethod: "cash",
    items: [
      { isCustom: true, name: "Express Tailoring", price: 12.5, quantity: 2 },
    ],
  });

  assert.equal(res.success, true);
  assert.equal(res.subtotal, 25);
  assert.equal(res.total, 25);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].isCustom, true);
  assert.equal(res.items[0].productId, null);

  const savedItem = raw.prepare("SELECT product_id, is_custom, name, total_minor FROM order_items WHERE order_id=?").get(orderId);
  assert.equal(savedItem.product_id, null);
  assert.equal(savedItem.is_custom, 1);
  assert.equal(savedItem.name, "Express Tailoring");
  assert.equal(savedItem.total_minor, 2500);
});

test("Slice 2: Split payments, partial-to-credit, line-item discount, and tax-exempt math", async () => {
  const { raw } = await createMigratedDb();
  raw.prepare("INSERT INTO settings (key, value) VALUES ('tax_enabled', 'true'), ('tax_rate_default', '10') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run();

  const p1 = crypto.randomUUID();
  const p2 = crypto.randomUUID();
  const custId = crypto.randomUUID();
  raw.prepare("INSERT INTO products (id,store_id,name,sku,price,price_minor,wholesale_price,wholesale_price_minor,stock,track_stock) VALUES (?,?,?,?,?,?,?,?,?,1)")
    .run(p1, "default", "Shirt", "SKU-1", 100, 10000, 80, 8000, 10);
  raw.prepare("INSERT INTO products (id,store_id,name,sku,price,price_minor,wholesale_price,wholesale_price_minor,stock,track_stock) VALUES (?,?,?,?,?,?,?,?,?,1)")
    .run(p2, "default", "Milk", "SKU-2", 50, 5000, 40, 4000, 10);
  raw.prepare("INSERT INTO customers (id,store_id,name,store_credit_balance,store_credit_balance_minor) VALUES (?,?,?,0,0)")
    .run(custId, "default", "Ali Khan");

  // 1) Walk-in partial payment must fail
  assert.throws(
    () =>
      executePosCommand(raw, "checkout", {
        requestId: crypto.randomUUID(),
        orderId: crypto.randomUUID(),
        storeId: "default",
        taxEnabled: true,
        items: [{ productId: p1, quantity: 1 }],
        payments: [{ method: "cash", amount: 50 }],
      }),
    (err) => err instanceof PosDomainError && err.code === "INSUFFICIENT_PAYMENT",
  );

  // 2) Line discount (10 off Shirt -> 90 taxable @ 10% = 9 tax; Milk 50 tax-exempt -> 0 tax) => total = 149
  // Split payment: cash 100 + card 30 = 130 paid, 19 remaining to customer credit
  const orderId = crypto.randomUUID();
  const res = executePosCommand(raw, "checkout", {
    requestId: crypto.randomUUID(),
    orderId,
    storeId: "default",
    customerId: custId,
    customerName: "Ali Khan",
    taxEnabled: true,
    items: [
      { productId: p1, quantity: 1, discountAmount: 10 },
      { productId: p2, quantity: 1, taxExempt: true },
    ],
    payments: [
      { method: "cash", amount: 100 },
      { method: "card", amount: 30 },
    ],
  });

  assert.equal(res.subtotal, 150);
  assert.equal(res.discount, 10);
  assert.equal(res.tax, 9);
  assert.equal(res.total, 149);
  assert.equal(res.paymentMethod, "mixed");
  assert.equal(res.creditBalanceDue, 19);
  assert.equal(res.payments.length, 2);

  const paymentRows = raw.prepare("SELECT method, amount_minor FROM order_payments WHERE order_id=? ORDER BY method").all(orderId);
  assert.deepEqual(paymentRows, [
    { method: "card", amount_minor: 3000 },
    { method: "cash", amount_minor: 10000 },
  ]);

  const customer = raw.prepare("SELECT store_credit_balance_minor FROM customers WHERE id=?").get(custId);
  assert.equal(customer.store_credit_balance_minor, -1900);
});

test("Slice 3: Cash drawer shift lifecycle, auto-linking, drawer events, and Z-Report variance", async () => {
  const { raw, db } = await createMigratedDb();
  const p1 = crypto.randomUUID();
  raw.prepare("INSERT INTO products (id,store_id,name,sku,price,price_minor,wholesale_price,wholesale_price_minor,stock,track_stock) VALUES (?,?,?,?,?,?,?,?,?,1)")
    .run(p1, "default", "Coffee", "SKU-C", 20, 2000, 15, 1500, 50);

  // Open shift with 100 float
  const shift = await shiftService.openShift(db, { storeId: "default", staffId: "staff-1", openingCash: 100, notes: "Morning" });
  assert.equal(shift.status, "open");
  assert.equal(shift.openingCash, 100);

  // Prevent duplicate open shift
  await assert.rejects(
    () => shiftService.openShift(db, { storeId: "default", staffId: "staff-1", openingCash: 50 }),
    (err) => err instanceof shiftService.ShiftError && err.code === "SHIFT_ALREADY_OPEN",
  );

  // Sale auto-links to active shift: 3 * 20 = 60 split as 40 cash + 20 card
  const orderId = crypto.randomUUID();
  const sale = executePosCommand(raw, "checkout", {
    requestId: crypto.randomUUID(),
    orderId,
    storeId: "default",
    staffId: "staff-1",
    items: [{ productId: p1, quantity: 3 }],
    payments: [
      { method: "cash", amount: 40 },
      { method: "card", amount: 20 },
    ],
  });
  assert.equal(sale.shiftId, shift.id);

  // Cash refund of 1 item (20) auto-links to active shift
  executePosCommand(raw, "return", {
    requestId: crypto.randomUUID(),
    returnId: crypto.randomUUID(),
    orderId,
    storeId: "default",
    staffId: "staff-1",
    balanceOutcome: "cash_refund",
    items: [{ productId: p1, quantity: 1 }],
  });

  // Cash In 50, Paid Out 15
  await shiftService.addDrawerEvent(db, { storeId: "default", staffId: "staff-1", shiftId: shift.id, type: "cash_in", amount: 50, reason: "Change refill" });
  await shiftService.addDrawerEvent(db, { storeId: "default", staffId: "staff-1", shiftId: shift.id, type: "paid_out", amount: 15, reason: "Courier" });

  // Expected cash = 100 (float) + 40 (cash sale) - 20 (cash refund) + 50 (cash in) - 15 (paid out) = 155
  const summary = await shiftService.getShiftSummary(db, { storeId: "default", shiftId: shift.id });
  assert.equal(summary.orderCount, 1);
  assert.equal(summary.payments.cash, 40);
  assert.equal(summary.payments.card, 20);
  assert.equal(summary.cashRefunds, 20);
  assert.equal(summary.cashIn, 50);
  assert.equal(summary.paidOut, 15);
  assert.equal(summary.expectedCash, 155);

  // Close shift with 152 counted -> variance -3
  const closed = await shiftService.closeShift(db, { storeId: "default", staffId: "staff-1", shiftId: shift.id, countedCash: 152, notes: "Short by 3" });
  assert.equal(closed.shift.status, "closed");
  assert.equal(closed.shift.countedCash, 152);
  assert.equal(closed.shift.variance, -3);

  const activeAfter = await shiftService.getActiveShift(db, "default");
  assert.equal(activeAfter, null);
});
