const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { runMigrations } = require("../electron/migrations.cjs");
const { createOrder } = require("../electron/orderService.cjs");
const { recordReturn } = require("../electron/returnService.cjs");
const { finalizeExchange } = require("../electron/exchangeService.cjs");

async function database() {
  const raw = new Database(":memory:");
  raw.pragma("foreign_keys = ON");
  const db = {
    raw,
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => raw.prepare(sql).run(...params),
    transaction: async (queries) => raw.transaction((ops) => ops.forEach((op) => raw.prepare(op.sql).run(...(op.params || []))))(queries),
    close: () => raw.close(),
  };
  await runMigrations(db);
  return db;
}

function addProduct(db, { id, price, wholesale = price, stock = 10, taxRate = 0, unit = "item" }) {
  db.raw.prepare("INSERT INTO products (id,store_id,name,sku,price,wholesale_price,stock,tax_rate,unit,price_minor,wholesale_price_minor) VALUES (?,'default',?,?,?,?,?,?,?,?,?)")
    .run(id, id, `SKU-${id}`, price, wholesale, stock, taxRate, unit, Math.round(price * 100), Math.round(wholesale * 100));
}

function sale(id, items, extra = {}) {
  return {
    id, requestId: id, orderId: id, storeId: "default", staffId: "admin-001",
    customerName: "Cash Customer", paymentMethod: "cash", discountType: "fixed",
    discountValue: 0, taxEnabled: false, items, ...extra,
  };
}

test("checkout uses authoritative retail and wholesale prices and ignores renderer money", async () => {
  const db = await database();
  addProduct(db, { id: "fabric", price: 125.5, wholesale: 99.25, stock: 10 });

  const result = await createOrder(db, sale("sale-prices", [
    { productId: "fabric", quantity: 1, priceType: "retail", price: 0.01, total: 0.01 },
    { productId: "fabric", quantity: 2, priceType: "wholesale", price: 9999, total: 19998 },
  ], { subtotal: 0.02, total: 0.02 }));

  assert.equal(result.subtotal, 324);
  assert.equal(result.total, 324);
  assert.deepEqual(result.items.map((item) => item.price), [125.5, 99.25]);
  assert.equal(db.raw.prepare("SELECT subtotal_minor FROM orders WHERE id=?").get("sale-prices").subtotal_minor, 32400);
  db.close();
});

test("checkout accepts three-decimal measured quantities and rejects invalid quantities", async () => {
  const db = await database();
  addProduct(db, { id: "metered", price: 20, stock: 5, unit: "meter" });

  const accepted = await createOrder(db, sale("sale-decimal", [{ productId: "metered", quantity: 1.125, priceType: "retail" }]));
  assert.equal(accepted.total, 22.5);
  for (const [id, invalid] of [["zero", 0], ["negative", -1], ["precision", 0.0001], ["excessive", 1_000_001]]) {
    await assert.rejects(() => createOrder(db, sale(`sale-${id}`, [{ productId: "metered", quantity: invalid, priceType: "retail" }])), (error) => error.code === "INVALID_QUANTITY");
  }
  db.close();
});

test("insufficient and competing checkout attempts never clamp stock", async () => {
  const db = await database();
  addProduct(db, { id: "last-one", price: 50, stock: 1 });

  await assert.rejects(() => createOrder(db, sale("too-many", [{ productId: "last-one", quantity: 2, priceType: "retail" }])), (error) => error.code === "INSUFFICIENT_STOCK");
  await createOrder(db, sale("winner", [{ productId: "last-one", quantity: 1, priceType: "retail" }]));
  await assert.rejects(() => createOrder(db, sale("loser", [{ productId: "last-one", quantity: 1, priceType: "retail" }])), (error) => error.code === "INSUFFICIENT_STOCK");

  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='last-one'").get().stock, 0);
  assert.equal(db.raw.prepare("SELECT COUNT(*) count FROM orders").get().count, 1);
  db.close();
});

test("duplicate checkout request is idempotent across order, stock, ledger, audit, and outbox", async () => {
  const db = await database();
  addProduct(db, { id: "idem", price: 75, stock: 4 });
  const request = sale("idem-order", [{ productId: "idem", quantity: 2, priceType: "retail" }]);

  const first = await createOrder(db, request);
  const replay = await createOrder(db, request);

  assert.equal(first.id, replay.id);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='idem'").get().stock, 2);
  assert.equal(db.raw.prepare("SELECT COUNT(*) count FROM orders").get().count, 1);
  assert.equal(db.raw.prepare("SELECT COUNT(*) count FROM inventory_logs").get().count, 1);
  assert.equal(db.raw.prepare("SELECT COUNT(*) count FROM audit_logs").get().count, 1);
  assert.equal(db.raw.prepare("SELECT COUNT(*) count FROM sync_queue").get().count, 2);
  db.close();
});

test("a failure after financial writes rolls back order, stock, ledger, audit, and outbox", async () => {
  const db = await database();
  addProduct(db, { id: "rollback", price: 30, stock: 3 });
  db.raw.exec("CREATE TRIGGER fail_checkout_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'simulated audit failure'); END");

  await assert.rejects(() => createOrder(db, sale("rollback-order", [{ productId: "rollback", quantity: 1, priceType: "retail" }])), /simulated audit failure/);
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='rollback'").get().stock, 3);
  for (const table of ["orders", "order_items", "inventory_logs", "audit_logs", "sync_queue", "transaction_requests"]) {
    assert.equal(db.raw.prepare(`SELECT COUNT(*) count FROM ${table}`).get().count, 0, table);
  }
  db.close();
});

test("discount, product tax, and minor-unit rounding are calculated in the worker", async () => {
  const db = await database();
  addProduct(db, { id: "taxed", price: 10.05, stock: 5, taxRate: 8 });
  db.raw.prepare("UPDATE settings SET value='true' WHERE key='tax_enabled'").run();

  const result = await createOrder(db, sale("tax-sale", [{ productId: "taxed", quantity: 1, priceType: "retail" }], {
    discountType: "percent", discountValue: 10, taxEnabled: true,
  }));

  assert.deepEqual({ subtotal: result.subtotal, discount: result.discount, tax: result.tax, total: result.total }, { subtotal: 10.05, discount: 1.01, tax: 0.72, total: 9.76 });
  const row = db.raw.prepare("SELECT subtotal_minor,discount_minor,tax_minor,total_minor FROM orders WHERE id='tax-sale'").get();
  assert.deepEqual(row, { subtotal_minor: 1005, discount_minor: 101, tax_minor: 72, total_minor: 976 });
  db.close();
});

test("partial and full returns use original item values and prevent duplicate excess", async () => {
  const db = await database();
  addProduct(db, { id: "returned", price: 100, stock: 5 });
  const order = await createOrder(db, sale("return-origin", [{ productId: "returned", quantity: 2, priceType: "retail" }]));
  db.raw.prepare("UPDATE products SET price=999,price_minor=99900 WHERE id='returned'").run();

  const partial = await recordReturn(db, { id: "return-part", orderId: order.id, storeId: "default", items: [{ orderItemId: order.items[0].id, productId: "returned", quantity: 1, price: 9999 }] });
  assert.equal(partial.value, 100);
  assert.equal(partial.status, "partially_returned");
  const full = await recordReturn(db, { id: "return-rest", orderId: order.id, storeId: "default", items: [{ orderItemId: order.items[0].id, productId: "returned", quantity: 1 }] });
  assert.equal(full.status, "returned");
  await assert.rejects(() => recordReturn(db, { id: "return-excess", orderId: order.id, storeId: "default", items: [{ orderItemId: order.items[0].id, productId: "returned", quantity: 1 }] }), (error) => error.code === "RETURN_EXCEEDS_PURCHASE");
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='returned'").get().stock, 5);
  db.close();
});

test("cash and customer-credit returns persist the selected authoritative outcome", async () => {
  const db = await database();
  db.raw.prepare("INSERT INTO customers (id,store_id,name) VALUES ('customer','default','Customer')").run();
  addProduct(db, { id: "credit-product", price: 40, stock: 4 });
  const cashOrder = await createOrder(db, sale("cash-origin", [{ productId: "credit-product", quantity: 1, priceType: "retail" }]));
  const creditOrder = await createOrder(db, sale("credit-origin", [{ productId: "credit-product", quantity: 1, priceType: "retail" }], { customerId: "customer", customerName: "Customer" }));

  const cash = await recordReturn(db, { id: "cash-return", orderId: cashOrder.id, storeId: "default", balanceOutcome: "cash_refund", items: [{ orderItemId: cashOrder.items[0].id, quantity: 1 }] });
  const credit = await recordReturn(db, { id: "credit-return", orderId: creditOrder.id, storeId: "default", balanceOutcome: "store_credit", items: [{ orderItemId: creditOrder.items[0].id, quantity: 1 }] });

  assert.equal(cash.balanceOutcome, "cash_refund");
  assert.equal(credit.balanceOutcome, "store_credit");
  assert.equal(db.raw.prepare("SELECT store_credit_balance_minor FROM customers WHERE id='customer'").get().store_credit_balance_minor, 4000);
  assert.equal(db.raw.prepare("SELECT COUNT(*) count FROM customer_credit_logs").get().count, 1);
  db.close();
});

test("higher and lower exchanges use original credit and authoritative replacement prices", async () => {
  const db = await database();
  addProduct(db, { id: "original", price: 100, stock: 4 });
  addProduct(db, { id: "higher", price: 150, stock: 4 });
  addProduct(db, { id: "lower", price: 60, stock: 4 });
  const highOrigin = await createOrder(db, sale("high-origin", [{ productId: "original", quantity: 1, priceType: "retail" }]));
  const lowOrigin = await createOrder(db, sale("low-origin", [{ productId: "original", quantity: 1, priceType: "retail" }]));

  const higher = await finalizeExchange(db, { id: "high-return", replacementOrderId: "high-exchange", originalOrderId: highOrigin.id, storeId: "default", returnedItems: [{ orderItemId: highOrigin.items[0].id, quantity: 1, price: 9999 }], replacementItems: [{ productId: "higher", quantity: 1, price: 1 }], paymentMethod: "card", balanceOutcome: "extra_paid" });
  const lower = await finalizeExchange(db, { id: "low-return", replacementOrderId: "low-exchange", originalOrderId: lowOrigin.id, storeId: "default", returnedItems: [{ orderItemId: lowOrigin.items[0].id, quantity: 1 }], replacementItems: [{ productId: "lower", quantity: 1 }], paymentMethod: "exchange", balanceOutcome: "cash_refund" });

  assert.deepEqual({ credit: higher.returnCredit, due: higher.amountDue }, { credit: 100, due: 50 });
  assert.deepEqual({ credit: lower.returnCredit, remaining: lower.remainingBalance, outcome: lower.balanceOutcome }, { credit: 100, remaining: 40, outcome: "cash_refund" });
  db.close();
});
