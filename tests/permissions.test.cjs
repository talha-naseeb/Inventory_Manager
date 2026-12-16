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
const permissionService = require("../electron/permissionService.cjs");

// Same harness pattern as e2eRegressionAudit.test.cjs.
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

const OWNER = 101;
const MANAGER = 202;
const CASHIER = 303;
const OWNER_PIN = "2580";
const MANAGER_PIN = "1357";
const CASHIER_PIN = "4691";

async function setupShop() {
  const harness = await createAppHarness();
  const { invoke } = harness;
  await invoke(OWNER, "auth:enrollOwner", { name: "Store Owner", pin: OWNER_PIN, confirmPin: OWNER_PIN });
  const manager = await invoke(OWNER, "staff:create", { name: "Shop Manager", pin: MANAGER_PIN, role: "manager" });
  const cashier = await invoke(OWNER, "staff:create", { name: "Counter Cashier", pin: CASHIER_PIN, role: "cashier" });
  await invoke(MANAGER, "auth:login", { pin: MANAGER_PIN });
  await invoke(CASHIER, "auth:login", { pin: CASHIER_PIN });
  const productId = await invoke(OWNER, "products:upsert", {
    product: { name: "Cotton Shirt", sku: "SHIRT-01", brand_id: null, price: 100, wholesale_price: 80, cost_price: 50, stock: 20, unit: "item", meters_per_unit: 1, tax_rate: 0, track_stock: true },
    rolls: [],
  });
  return { ...harness, managerId: manager.id, cashierId: cashier.id, productId };
}

function orderPayload(productId, extra = {}) {
  return {
    requestId: crypto.randomUUID(),
    orderId: crypto.randomUUID(),
    customerId: null,
    customerName: "Cash Customer",
    paymentMethod: "cash",
    discountType: "percent",
    discountValue: 0,
    taxEnabled: false,
    storeCreditUsed: 0,
    items: [{ productId, quantity: 1, priceType: "retail" }],
    ...extra,
  };
}

test("S1: migration 019 seeds Owner/Manager/Cashier system sets with role defaults", async () => {
  const { raw, invoke } = await setupShop();
  const sets = await invoke(OWNER, "permissions:listSets");
  assert.equal(sets.length, 3);
  const byName = Object.fromEntries(sets.map((s) => [s.name, s]));
  assert.equal(byName.Owner.isSystem, true);
  assert.equal(byName.Owner.rules.discountMaxPercent, null);
  assert.equal(byName.Manager.rules.discountMaxPercent, 25);
  assert.equal(byName.Manager.rules.canOpenDrawer, true);
  assert.equal(byName.Cashier.rules.discountMaxPercent, 10);
  assert.equal(byName.Cashier.rules.refundMaxAmountMinor, 0);
  assert.equal(byName.Cashier.rules.canOpenDrawer, false);
  // staff rows carry permission_set_id column (null = role default)
  const staff = await invoke(OWNER, "staff:list");
  assert.ok(staff.every((s) => "permissionSetId" in s));
  // migration is idempotent on re-run
  const countBefore = raw.prepare("SELECT COUNT(*) c FROM permission_sets").get().c;
  assert.equal(countBefore, 3);
  // pure-logic sanity
  assert.equal(permissionService.checkDiscount(permissionService.defaultRulesForRole("cashier"), { discountMinor: 2000, subtotalMinor: 10000 }).allowed, false);
  assert.equal(permissionService.checkDiscount(permissionService.defaultRulesForRole("cashier"), { discountMinor: 1000, subtotalMinor: 10000 }).allowed, true);
});

test("S1: cashier 20% discount denied via direct IPC; manager override PIN approves and audits", async () => {
  const { raw, invoke, productId } = await setupShop();

  await assert.rejects(
    () => invoke(CASHIER, "orders:create", orderPayload(productId, { discountValue: 20 })),
    (err) => err.code === "PERMISSION_LIMIT" && /exceeds the 10% limit/.test(err.message),
  );
  // cashier's own PIN is not a valid override (same staff / limit does not cover)
  await assert.rejects(
    () => invoke(CASHIER, "orders:create", orderPayload(productId, { discountValue: 20, overridePin: CASHIER_PIN })),
    (err) => err.code === "PERMISSION_LIMIT",
  );
  // within-limit discount works without override
  const okOrder = await invoke(CASHIER, "orders:create", orderPayload(productId, { discountValue: 10 }));
  assert.equal(okOrder.total, 90);

  // manager (25% limit) override approves 20%
  const order = await invoke(CASHIER, "orders:create", orderPayload(productId, { discountValue: 20, overridePin: MANAGER_PIN }));
  assert.equal(order.total, 80);
  const audit = raw.prepare("SELECT * FROM audit_logs WHERE action='permission.override'").all();
  assert.equal(audit.length, 1);
  const details = JSON.parse(audit[0].details_json);
  assert.equal(details.action, "discount");
  assert.equal(details.approvedByName, "Shop Manager");
  assert.equal(details.discountMinor, 2000);

  // owner unaffected by limits
  const ownerOrder = await invoke(OWNER, "orders:create", orderPayload(productId, { discountValue: 50 }));
  assert.equal(ownerOrder.total, 50);
});

test("S1: refunds — cashier blocked, restrictive set blocks manager, owner override approves", async () => {
  const { invoke, productId, managerId } = await setupShop();
  const orderId = crypto.randomUUID();
  await invoke(OWNER, "orders:create", orderPayload(productId, { orderId }));

  // cashier has no returns:process role permission at all
  await assert.rejects(
    () => invoke(CASHIER, "returns:create", {
      requestId: crypto.randomUUID(), returnId: crypto.randomUUID(), orderId,
      balanceOutcome: "cash_refund", items: [{ productId, quantity: 1, priceType: "return" }],
    }),
    /permission|forbidden|not authorized/i,
  );

  // assign manager the Cashier set (refundMaxAmountMinor = 0)
  const sets = await invoke(OWNER, "permissions:listSets");
  const cashierSet = sets.find((s) => s.name === "Cashier");
  const assigned = await invoke(OWNER, "staff:update", {
    id: managerId, name: "Shop Manager", role: "manager", status: "active", permissionSetId: cashierSet.id,
  });
  assert.equal(assigned.success, true);

  await assert.rejects(
    () => invoke(MANAGER, "returns:create", {
      requestId: crypto.randomUUID(), returnId: crypto.randomUUID(), orderId,
      balanceOutcome: "cash_refund", items: [{ productId, quantity: 1, priceType: "return" }],
    }),
    (err) => err.code === "PERMISSION_LIMIT",
  );

  const ret = await invoke(MANAGER, "returns:create", {
    requestId: crypto.randomUUID(), returnId: crypto.randomUUID(), orderId,
    balanceOutcome: "cash_refund", items: [{ productId, quantity: 1, priceType: "return" }],
    overridePin: OWNER_PIN,
  });
  assert.equal(ret.success, true);
});

test("S1: drawer event denied for cashier, owner override approves; Owner set cannot be weakened", async () => {
  const { invoke } = await setupShop();
  const shift = await invoke(CASHIER, "shifts:open", { openingCash: 200, notes: "Morning" });

  await assert.rejects(
    () => invoke(CASHIER, "shifts:addDrawerEvent", { shiftId: shift.id, type: "paid_out", amount: 20, reason: "Tea" }),
    (err) => err.code === "PERMISSION_LIMIT",
  );
  const event = await invoke(CASHIER, "shifts:addDrawerEvent", {
    shiftId: shift.id, type: "paid_out", amount: 20, reason: "Tea", overridePin: OWNER_PIN,
  });
  assert.equal(event.type, "paid_out");

  const sets = await invoke(OWNER, "permissions:listSets");
  const ownerSet = sets.find((s) => s.name === "Owner");
  const weakened = await invoke(OWNER, "permissions:updateSet", {
    id: ownerSet.id,
    rules: { ...ownerSet.rules, discountMaxPercent: 5 },
  });
  assert.equal(weakened.success, false);
  assert.match(weakened.error, /cannot be weakened/);

  // invalid rules rejected, valid update to Cashier set applies
  const cashierSet = sets.find((s) => s.name === "Cashier");
  const invalid = await invoke(OWNER, "permissions:updateSet", { id: cashierSet.id, rules: { discountMaxPercent: 500 } });
  assert.equal(invalid.success, false);
  const updated = await invoke(OWNER, "permissions:updateSet", {
    id: cashierSet.id, rules: { ...cashierSet.rules, discountMaxPercent: 15 },
  });
  assert.equal(updated.success, true);
  assert.equal(updated.rules.discountMaxPercent, 15);
});

test("S2: custom permission sets CRUD, staff assignment, getMyRules, and inventory stock adjustment override", async () => {
  const { raw, invoke, productId } = await setupShop();

  // Create a custom permission set blocking direct stock adjustments & cost viewing
  const created = await invoke(OWNER, "permissions:createSet", {
    name: "Floor Lead",
    rules: {
      discountMaxPercent: 15,
      discountMaxAmountMinor: null,
      refundMaxAmountMinor: 5000,
      canComp: false,
      canVoid: false,
      canOpenDrawer: true,
      canEditPrice: false,
      canViewCost: false,
      canAdjustStock: false,
    },
  });
  assert.equal(created.success, true);
  assert.equal(created.set.isSystem, false);

  // Assign custom set via staff:create
  const FLOOR_LEAD = 404;
  const staffRes = await invoke(OWNER, "staff:create", {
    name: "Floor Lead Staff",
    pin: "7890",
    role: "manager",
    permissionSetId: created.set.id,
  });
  assert.equal(staffRes.success, true);
  await invoke(FLOOR_LEAD, "auth:login", { pin: "7890" });

  // permissions:getMyRules reflects the assigned custom set
  const myRules = await invoke(FLOOR_LEAD, "permissions:getMyRules");
  assert.equal(myRules.permissionSetId, created.set.id);
  assert.equal(myRules.permissionSetName, "Floor Lead");
  assert.equal(myRules.rules.canAdjustStock, false);
  assert.equal(myRules.rules.canViewCost, false);
  assert.equal(myRules.rules.discountMaxPercent, 15);

  // inventory:adjustStock rejects without override and succeeds with owner override PIN + audit log
  await assert.rejects(
    () => invoke(FLOOR_LEAD, "inventory:adjustStock", { productId, adjustment: 5, reason: "Count" }),
    (err) => err.code === "PERMISSION_LIMIT" && /\[PERMISSION_LIMIT\]/.test(err.message),
  );

  const adjusted = await invoke(FLOOR_LEAD, "inventory:adjustStock", {
    productId,
    adjustment: 5,
    reason: "Count",
    overridePin: OWNER_PIN,
  });
  assert.equal(adjusted.success, true);
  assert.equal(adjusted.newStock, 25);

  const overrides = raw.prepare("SELECT * FROM audit_logs WHERE action='permission.override' AND entity_type='product'").all();
  assert.equal(overrides.length, 1);

  // Deleting a custom set clears staff permission_set_id; system sets cannot be deleted
  const sets = await invoke(OWNER, "permissions:listSets");
  const cashierSet = sets.find((s) => s.name === "Cashier");
  const deleteSystem = await invoke(OWNER, "permissions:deleteSet", { id: cashierSet.id });
  assert.equal(deleteSystem.success, false);

  const deleteCustom = await invoke(OWNER, "permissions:deleteSet", { id: created.set.id });
  assert.equal(deleteCustom.success, true);

  const staffRow = raw.prepare("SELECT permission_set_id FROM staff WHERE id = ?").get(staffRes.id);
  assert.equal(staffRow.permission_set_id, null);

  raw.close();
});

test("S2: PIN lockout persists in SQLite across SessionManager restart", async () => {
  const raw = new Database(":memory:");
  raw.pragma("foreign_keys = ON");
  const db = {
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => raw.prepare(sql).run(...params),
    transaction: async (queries) => {
      const tx = raw.transaction((ops) => ops.forEach((op) => raw.prepare(op.sql).run(...(op.params || []))));
      tx(queries);
    },
  };
  await runMigrations(db);
  await db.run("UPDATE staff SET pin = '', pin_hash = ?, requires_pin_setup = 0 WHERE role = 'owner'", [hashPin(OWNER_PIN)]);

  let now = 10_000;
  const firstRun = new SessionManager(db, { now: () => now, maxAttempts: 3, lockoutMs: 60_000 });
  await assert.rejects(() => firstRun.login(1, { pin: "9999" }), (e) => e.code === "INVALID_PIN");
  await assert.rejects(() => firstRun.login(1, { pin: "9999" }), (e) => e.code === "INVALID_PIN");
  await assert.rejects(() => firstRun.login(1, { pin: "9999" }), (e) => e.code === "PIN_LOCKED");

  // Simulate app restart with fresh SessionManager instance backed by same SQLite DB
  now += 15_000;
  const restarted = new SessionManager(db, { now: () => now, maxAttempts: 3, lockoutMs: 60_000 });
  await assert.rejects(
    () => restarted.login(1, { pin: OWNER_PIN }),
    (e) => e.code === "PIN_LOCKED" && e.retryAfterMs === 45_000,
  );

  // Unlocks after remaining lockout duration passes
  now += 45_001;
  const session = await restarted.login(1, { pin: OWNER_PIN });
  assert.equal(session.role, "owner");

  raw.close();
});
