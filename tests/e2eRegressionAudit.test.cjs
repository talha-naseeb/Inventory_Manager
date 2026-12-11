const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const Database = require("better-sqlite3");
const { runMigrations } = require("../electron/migrations.cjs");
const { SessionManager } = require("../electron/ipcSecurity.cjs");
const { createIpcRouter } = require("../electron/ipcRouter.cjs");
const { registerApplicationIpc } = require("../electron/applicationIpc.cjs");
const { createOrder } = require("../electron/orderService.cjs");
const { recordReturn } = require("../electron/returnService.cjs");
const { finalizeExchange } = require("../electron/exchangeService.cjs");
const { searchProducts } = require("../electron/productSearchService.cjs");
const { hashPin, verifyPin } = require("../electron/pinService.cjs");

async function createAppHarness() {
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

  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  const sessionManager = new SessionManager(db);
  const log = { info: () => {}, warn: () => {}, error: () => {} };
  const router = createIpcRouter({ ipcMain, sessionManager, isTrustedSender: () => true, log });

  registerApplicationIpc({
    router,
    sessionManager,
    db,
    app: { getVersion: () => "0.0.0", getPath: () => "/tmp", isPackaged: false, relaunch: () => {}, exit: () => {} },
    dialog: {},
    shell: {},
    log,
    getLogFilePath: () => "/tmp/app.log",
    toAssetUrl: (p) => p,
    searchProducts,
    createOrder,
    recordReturn,
    finalizeExchange,
    clearData: async () => ({ success: true }),
    hashPin,
    verifyPin,
    getLicenseStatus: async () => ({ valid: true }),
    activateLicense: async () => ({ success: true }),
    getSyncManager: () => null,
  });

  const invoke = (senderId, channel, payload) => {
    const fn = handlers.get(channel);
    if (!fn) throw new Error(`Missing IPC channel: ${channel}`);
    return fn({ sender: { id: senderId, getURL: () => "file:///app/index.html" } }, payload);
  };

  return { raw, db, invoke };
}

test("E2E Regression & Audit Logs: full customer lifecycle via IPC boundary", async () => {
  const { invoke } = await createAppHarness();
  const ownerSender = 101;
  const cashierSender = 202;

  // 1. First-run bootstrap & owner enrollment
  const bootstrap = await invoke(ownerSender, "auth:getBootstrapState");
  assert.equal(bootstrap.requiresOwnerEnrollment, true);
  const ownerSession = await invoke(ownerSender, "auth:enrollOwner", { name: "Store Owner", pin: "2580", confirmPin: "2580" });
  assert.equal(ownerSession.role, "owner");

  // 2. Create cashier & verify RBAC enforcement
  const cashierRes = await invoke(ownerSender, "staff:create", { name: "Counter Cashier", pin: "4691", role: "cashier" });
  assert.equal(cashierRes.success, true);
  const cashierLogin = await invoke(cashierSender, "auth:login", { pin: "4691" });
  assert.equal(cashierLogin.success, true);

  await assert.rejects(
    () => invoke(cashierSender, "settings:setTaxConfig", { taxEnabled: true, defaultTaxRate: 10 }),
    /permission|forbidden|not authorized/i,
  );

  // 3. Owner configures tax, brand, products, customer, and receives a Purchase Order
  await invoke(ownerSender, "settings:setTaxConfig", { taxEnabled: true, defaultTaxRate: 10 });
  const taxCfg = await invoke(cashierSender, "settings:getTaxConfig");
  assert.deepEqual(taxCfg, { taxEnabled: true, defaultTaxRate: 10 });

  const brandId = await invoke(ownerSender, "brands:create", { name: "Acme", description: null });
  const productId = await invoke(ownerSender, "products:upsert", {
    product: { name: "Cotton Shirt", sku: "SHIRT-01", brand_id: brandId, price: 100, wholesale_price: 80, cost_price: 50, stock: 5, unit: "item", meters_per_unit: 1, tax_rate: 0, track_stock: true },
    rolls: [],
  });
  const customerId = await invoke(ownerSender, "customers:create", {
    customer: { name: "Real Customer", phone: "03001234567", email: "cust@example.com", address: "Main St" },
  });

  const supplier = await invoke(ownerSender, "procurement:upsertSupplier", { name: "Textile Mills", contactPerson: "Zain", phone: "03110000000", email: null, address: null });
  const po = await invoke(ownerSender, "procurement:saveOrder", {
    supplierId: supplier.id,
    referenceNumber: "PO-1001",
    notes: "Initial stock",
    items: [{ productId, name: "Cotton Shirt", sku: "SHIRT-01", costPrice: 50, quantity: 5, totalCost: 250 }],
  });
  await invoke(ownerSender, "procurement:receiveOrder", { id: po.id });

  // Stock should now be 5 + 5 = 10
  const prod = await invoke(cashierSender, "products:getBySku", { sku: "SHIRT-01" });
  assert.equal(prod.stock, 10);

  // 4. Cashier opens shift (float 200) and records Cash In (50) + Paid Out (20)
  const shift = await invoke(cashierSender, "shifts:open", { openingCash: 200, notes: "Morning counter" });
  assert.equal(shift.status, "open");
  await invoke(cashierSender, "shifts:addDrawerEvent", { shiftId: shift.id, type: "cash_in", amount: 50, reason: "Small change", overridePin: "2580" }); // S1: cashier drawer needs owner override
  await invoke(cashierSender, "shifts:addDrawerEvent", { shiftId: shift.id, type: "paid_out", amount: 20, reason: "Tea", overridePin: "2580" }); // S1: cashier drawer needs owner override

  // 5. Real-time Customer Order #1: 2x Cotton Shirt (200) with 20 item discount -> 180 + 18 tax = 198,
  //    plus 1x Custom Tailoring (50, taxExempt) -> total = 248.
  //    Split tender: Cash 150 + Card 80 = 230 paid, 18 on Customer Credit.
  const order1Id = crypto.randomUUID();
  const order1 = await invoke(cashierSender, "orders:create", {
    requestId: crypto.randomUUID(),
    orderId: order1Id,
    customerId,
    customerName: "Real Customer",
    paymentMethod: "mixed",
    discountType: "fixed",
    discountValue: 0,
    taxEnabled: true,
    storeCreditUsed: 0,
    items: [
      { productId, quantity: 2, priceType: "retail", discountAmount: 20 },
      { isCustom: true, name: "Express Tailoring", price: 50, quantity: 1, priceType: "retail", taxExempt: true },
    ],
    payments: [
      { method: "cash", amount: 150 },
      { method: "bank", amount: 80, reference: "HBL-TXN-9988" },
    ],
  });
  assert.equal(order1.total, 248);
  assert.equal(order1.creditBalanceDue, 18);
  assert.equal(order1.shiftId, shift.id);

  // Verify order details returns salesman, split payments (with bank ref), credit logs, and shift payouts
  const details = await invoke(ownerSender, "orders:getDetails", { orderId: order1Id });
  assert.equal(details.staffName, "Counter Cashier");
  assert.equal(details.payments.length, 2);
  assert.equal(details.payments[1].reference, "HBL-TXN-9988");
  assert.equal(details.creditBalanceDue, 18);
  assert.equal(details.creditLogs.length, 1);
  assert.equal(details.shiftPayouts.length, 2);
  assert.equal(details.items.length, 2);

  // 6. Real-time Customer Order #2: Walk-in partial payment rejected, full cash succeeds (100 + 10 tax = 110)
  await assert.rejects(
    () =>
      invoke(cashierSender, "orders:create", {
        requestId: crypto.randomUUID(),
        orderId: crypto.randomUUID(),
        customerId: null,
        customerName: "Cash Customer",
        paymentMethod: "cash",
        discountType: "fixed",
        discountValue: 0,
        taxEnabled: true,
        storeCreditUsed: 0,
        items: [{ productId, quantity: 1, priceType: "retail" }],
        payments: [{ method: "cash", amount: 50 }],
      }),
    /full order total/i,
  );

  const order2Id = crypto.randomUUID();
  await invoke(cashierSender, "orders:create", {
    requestId: crypto.randomUUID(),
    orderId: order2Id,
    customerId: null,
    customerName: "Cash Customer",
    paymentMethod: "cash",
    discountType: "fixed",
    discountValue: 0,
    taxEnabled: true,
    storeCreditUsed: 0,
    items: [{ productId, quantity: 1, priceType: "retail" }],
  });

  // 7. Return 1x Cotton Shirt from Order #2 as cash refund (100)
  const ret = await invoke(ownerSender, "returns:create", {
    requestId: crypto.randomUUID(),
    returnId: crypto.randomUUID(),
    orderId: order2Id,
    balanceOutcome: "cash_refund",
    items: [{ productId, quantity: 1, priceType: "return" }],
  });
  assert.equal(ret.success, true);

  // Stock check: started 10, sold 2 + 1 = 3, returned 1 -> 8
  const prodAfter = await invoke(ownerSender, "products:getBySku", { sku: "SHIRT-01" });
  assert.equal(prodAfter.stock, 8);

  // 8. Close Shift & verify Z-Report math:
  //    Opening 200 + Cash Sales (150 + 110 = 260) - Cash Refund (100) + Cash In (50) - Paid Out (20) = 390
  const closed = await invoke(cashierSender, "shifts:close", { shiftId: shift.id, countedCash: 388, notes: "End of shift" });
  assert.equal(closed.expectedCash, 390);
  assert.equal(closed.shift.countedCash, 388);
  assert.equal(closed.shift.variance, -2);

  // 9. Verify Dashboard, Brand Performance, Top Products, Sales Summary, and Staff Sales deduct returns/refunds!
  // Gross orders: Order1 = 248 (198 Shirt + 50 Custom; 150 Cash + 80 Bank + 18 Credit), Order2 = 110 (110 Shirt; 110 Cash).
  // Return on Order2: 1x Shirt refunded = 100 cash_refund.
  const dash = await invoke(ownerSender, "reports:getDashboardStats", {});
  assert.equal(dash.totalRevenue, 258); // 248 + 110 - 100
  assert.equal(dash.totalCost, 100); // 2 net shirts * 50 cost (custom item cost 0)
  assert.equal(dash.netProfit, 130); // 258 net rev - 28 tax - 100 cost

  const brands = await invoke(ownerSender, "reports:getSalesByBrand", {});
  const acme = brands.find((b) => b.brandName === "Acme");
  assert.ok(acme, "Acme brand should appear in brand performance");
  assert.equal(acme.revenue, 208); // 198 + 110 - 100

  const topProds = await invoke(ownerSender, "reports:getTopProducts", { limit: 10 });
  const shirtStat = topProds.find((p) => p.productName === "Cotton Shirt");
  assert.equal(shirtStat.totalSold, 2); // 3 sold - 1 returned
  assert.equal(shirtStat.revenue, 208);

  const summary = await invoke(ownerSender, "reports:getSalesSummary", {});
  assert.equal(summary.totalOrders, 2);
  assert.equal(summary.totalRevenue, 258);
  assert.equal(summary.cashSales, 160); // 150 + 110 - 100 cash refund
  assert.equal(summary.bankSales, 80);  // 80 from split order1

  const staffSales = await invoke(ownerSender, "reports:getStaffSales", {});
  assert.equal(staffSales[0].revenue, 258);

  // 10. Verify System Audit Logs surface login, orders, stock, AND audit_logs (shifts, drawer events, returns)
  const activityCount = await invoke(ownerSender, "activity:count");
  const activityLogs = await invoke(ownerSender, "activity:list", { limit: 100, offset: 0 });
  assert.equal(activityLogs.length, activityCount);
  const actions = new Set(activityLogs.map((a) => a.action));
  assert.ok(actions.has("shift.opened"), "Audit logs must include shift.opened");
  assert.ok(actions.has("shift.cash_in"), "Audit logs must include shift.cash_in");
  assert.ok(actions.has("shift.paid_out"), "Audit logs must include shift.paid_out");
  assert.ok(actions.has("shift.closed"), "Audit logs must include shift.closed");
  assert.ok(actions.has("checkout.completed"), "Audit logs must include checkout.completed");
  assert.ok(actions.has("return.completed"), "Audit logs must include return.completed");
});
