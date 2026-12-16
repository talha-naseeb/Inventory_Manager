const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.resolve(__dirname, "..");
const {
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  DEFAULT_SUPABASE_URL,
  isServiceRoleKey,
  normalizeStoreActivation,
  normalizeSyncSettings,
  resolveDefaultSyncConfig,
} = require("../electron/supabaseSyncConfig.cjs");
const { prepareSyncOperation } = require("../electron/syncPayloads.cjs");

function unsignedJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

test("Supabase sync config rejects service-role keys and preserves existing keys on URL updates", () => {
  const serviceRoleKey = unsignedJwt({ role: "service_role" });
  const anonKey = unsignedJwt({ role: "anon" });

  assert.equal(isServiceRoleKey(serviceRoleKey), true);
  assert.equal(isServiceRoleKey(anonKey), false);

  assert.deepEqual(normalizeSyncSettings({
    url: "https://example.supabase.co",
    key: "",
    currentKey: anonKey,
  }), {
    url: "https://example.supabase.co",
    key: anonKey,
  });

  assert.throws(
    () => normalizeSyncSettings({ url: "https://example.supabase.co", key: serviceRoleKey, currentKey: null }),
    /Service-role keys must not be saved/,
  );
});

test("store activation requires a real pilot store and normalized user metadata", () => {
  assert.deepEqual(normalizeStoreActivation({
    storeId: " Store_A-01 ",
    storeName: "  Downtown Branch  ",
    userEmail: " OWNER@EXAMPLE.COM ",
  }), {
    storeId: "Store_A-01",
    storeName: "Downtown Branch",
    userEmail: "owner@example.com",
  });

  assert.throws(
    () => normalizeStoreActivation({ storeId: "default", storeName: "Default", userEmail: "owner@example.com" }),
    /Store activation requires a non-default store ID/,
  );
});

test("Cloud sync setup SQL includes RLS guidance and every remotely synced table", () => {
  const source = fs.readFileSync(path.join(repoRoot, "src/components/settings/CloudSyncSettings.tsx"), "utf8");
  const syncedTables = [
    "products",
    "brands",
    "customers",
    "orders",
    "order_items",
    "returns",
    "rolls",
    "inventory_logs",
    "customer_credit_logs",
  ];

  for (const table of syncedTables) {
    assert.match(source, new RegExp(`create table if not exists ${table}`), `${table} missing from setup SQL`);
    assert.match(source, new RegExp(`alter table ${table} enable row level security`), `${table} missing RLS enablement`);
  }

  assert.match(source, /service-role keys must never be used/i);
  assert.match(source, /store_id/i);
  assert.match(source, /create table if not exists stores/i);
  assert.match(source, /create table if not exists store_members/i);
  assert.match(source, /auth\.uid\(\)/i);
  assert.doesNotMatch(source, /x-store-id/i);
  assert.doesNotMatch(source, /to anon/i);
});

test("sync payloads are normalized to store-scoped Supabase columns", () => {
  const product = prepareSyncOperation({
    actionType: "PRODUCT_UPSERT",
    entityId: "prod-1",
    payload: {
      id: "prod-1",
      store_id: "store-a",
      name: "Cotton",
      wholesalePrice: 80,
      costPrice: 50,
      price: 100,
      unknownClientField: "drop-me",
    },
  });

  assert.equal(product.storeId, "store-a");
  assert.deepEqual(product.payload, {
    id: "prod-1",
    store_id: "store-a",
    name: "Cotton",
    price: 100,
    wholesale_price: 80,
    cost_price: 50,
  });

  const order = prepareSyncOperation({
    actionType: "ORDER_CREATE",
    entityId: "order-1",
    payload: {
      id: "order-1",
      store_id: "store-a",
      customerId: "cust-1",
      customerName: "Aisha",
      paymentMethod: "cash",
      storeCreditUsed: 10,
      total: 90,
      items: [
        { productId: "prod-1", name: "Cotton", price: 100, quantity: 1, total: 100, priceType: "retail" },
      ],
    },
  });

  assert.equal(order.storeId, "store-a");
  assert.equal(order.payload.customer_id, "cust-1");
  assert.equal(order.payload.customer_name, "Aisha");
  assert.equal(order.payload.payment_method, "cash");
  assert.equal(order.payload.store_credit_used, 10);
  assert.equal(order.payload.items, undefined);
  assert.deepEqual(order.related[0].payload, [{
    id: "order-1-prod-1",
    store_id: "store-a",
    order_id: "order-1",
    product_id: "prod-1",
    name: "Cotton",
    price: 100,
    quantity: 1,
    total: 100,
    price_type: "retail",
    unit: null,
    tax_rate: 0,
    tax_amount: 0,
  }]);

  const deletion = prepareSyncOperation({
    actionType: "PRODUCT_DELETE",
    entityId: "prod-1",
    payload: { id: "prod-1", store_id: "store-a" },
  });

  assert.equal(deletion.storeId, "store-a");
});

test("runtime sync and auth wiring require activation and store-scoped deletes", () => {
  const syncManagerSource = fs.readFileSync(path.join(repoRoot, "electron/syncManager.cjs"), "utf8");
  const applicationIpcSource = fs.readFileSync(path.join(repoRoot, "electron/applicationIpc.cjs"), "utf8");
  const authStoreSource = fs.readFileSync(path.join(repoRoot, "src/store/useAuthStore.ts"), "utf8");
  const preloadSource = fs.readFileSync(path.join(repoRoot, "electron/preload.cjs"), "utf8");

  assert.doesNotMatch(syncManagerSource, /ipcMain\.handle/);
  assert.match(applicationIpcSource, /router\.secure\("cloud:signIn", "sync:manage"/);
  assert.match(applicationIpcSource, /router\.secure\("cloud:signOut", "sync:manage"/);
  assert.match(applicationIpcSource, /router\.secure\("cloud:getSession", "sync:manage"/);
  assert.match(preloadSource, /cloud:\s*\{/);
  assert.doesNotMatch(authStoreSource, /Mock JWT|api\.inventoriman\.com|store_abc_123/);
  assert.doesNotMatch(syncManagerSource, /"x-store-id"/);
  assert.match(syncManagerSource, /isSyncReady\(\)/);
  assert.match(syncManagerSource, /\.delete\(\)\.eq\("id", operation\.entityId\)\.eq\("store_id", operation\.storeId\)/);
});

test("cloud sync settings UI exposes store activation controls", () => {
  const source = fs.readFileSync(path.join(repoRoot, "src/components/settings/CloudSyncSettings.tsx"), "utf8");

  assert.match(source, /cloudEmail/);
  assert.match(source, /cloudPassword/);
  assert.match(source, /activationStoreId/);
  assert.match(source, /window\.electronAPI\.cloud\.signIn/);
  assert.match(source, /window\.electronAPI\.cloud\.signUp/);
  assert.match(source, /Activate Store/);
});

test("main process sync queue derives the active store from the authenticated session", () => {
  const databaseSource = fs.readFileSync(path.join(repoRoot, "src/services/database.ts"), "utf8");
  const applicationIpcSource = fs.readFileSync(path.join(repoRoot, "electron/applicationIpc.cjs"), "utf8");

  assert.doesNotMatch(databaseSource, /INSERT INTO sync_queue|enqueueSync/);
  assert.match(applicationIpcSource, /function queueOperation\(db, storeId/);
  assert.match(applicationIpcSource, /queueOperation\(db, session\.storeId/);
  assert.match(applicationIpcSource, /base_version_json, conflict_status/);
});

test("Supabase multi-tenant RLS migration enforces forced RLS and security-definer store membership", () => {
  const migrationPath = path.join(repoRoot, "supabase/migrations/20261216000000_multi_tenant_rls.sql");
  assert.ok(fs.existsSync(migrationPath), "Multi-tenant RLS migration file must exist");
  const sql = fs.readFileSync(migrationPath, "utf8");

  const requiredTables = [
    "stores",
    "store_members",
    "brands",
    "products",
    "product_variants",
    "customers",
    "shifts",
    "cash_drawer_events",
    "orders",
    "order_items",
    "order_payments",
    "returns",
    "rolls",
    "inventory_logs",
    "customer_credit_logs",
    "suppliers",
    "purchase_orders",
    "purchase_order_items",
    "audit_logs",
  ];

  for (const table of requiredTables) {
    assert.match(sql, new RegExp(`alter table ${table} enable row level security;`), `${table} missing enable RLS`);
    assert.match(sql, new RegExp(`alter table ${table} force row level security;`), `${table} missing force RLS`);
  }

  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = public/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.doesNotMatch(sql, /to anon/i);
  assert.doesNotMatch(sql, /x-store-id/i);
});

test("default Supabase config uses public publishable key only and rejects secret keys", () => {
  assert.match(DEFAULT_SUPABASE_URL, /^https:\/\/[a-z0-9-]+\.supabase\.co$/);
  assert.equal(isServiceRoleKey(DEFAULT_SUPABASE_PUBLISHABLE_KEY), false);
  assert.equal(isServiceRoleKey("sb_secret_example_123"), true);

  const resolved = resolveDefaultSyncConfig();
  assert.equal(resolved.url, DEFAULT_SUPABASE_URL);
  assert.equal(resolved.key, DEFAULT_SUPABASE_PUBLISHABLE_KEY);
});

test("cloud:signUp IPC route validates payload and rejects weak passwords or unknown keys", () => {
  const { registerApplicationIpc } = require("../electron/applicationIpc.cjs");
  const routes = new Map();
  const collect = (channel, ...args) => routes.set(channel, { permission: args[0], validate: args.at(-2) });
  registerApplicationIpc({ router: { public: collect, authenticated: collect, secure: collect } });

  const signUpRoute = routes.get("cloud:signUp");
  assert.ok(signUpRoute, "cloud:signUp route must be registered");
  assert.equal(signUpRoute.permission, "sync:manage");

  const valid = signUpRoute.validate({ email: "owner@shop.com", password: "password123", storeName: "Shop" });
  assert.equal(valid.email, "owner@shop.com");
  assert.equal(valid.storeName, "Shop");

  assert.throws(() => signUpRoute.validate({ email: "owner@shop.com", password: "123" }), /at least 6/);
  assert.throws(() => signUpRoute.validate({ email: "owner@shop.com", password: "password123", extra: true }), /unsupported field/);
});

test("self-service onboarding migration removes legacy dev policies and secures bootstrap_tenant_store", () => {
  const migrationPath = path.join(repoRoot, "supabase/migrations/20261216000100_self_service_cloud_onboarding.sql");
  assert.ok(fs.existsSync(migrationPath), "Self-service onboarding migration must exist");
  const sql = fs.readFileSync(migrationPath, "utf8");

  assert.match(sql, /drop policy if exists "dev anon sync access products" on products;/i);
  assert.match(sql, /create or replace function public\.bootstrap_tenant_store/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = public/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.doesNotMatch(sql, /to anon/i);
});

test("tenant isolation prevents Store A sessions from reading Store B products, variants, prices, or orders", async () => {
  const Database = require("better-sqlite3");
  const { runMigrations } = require("../electron/migrations.cjs");
  const { registerApplicationIpc } = require("../electron/applicationIpc.cjs");
  const { searchProducts } = require("../electron/productSearchService.cjs");

  const raw = new Database(":memory:");
  raw.pragma("foreign_keys = ON");
  const db = {
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => raw.prepare(sql).run(...params),
    transaction: async (queries) => raw.transaction((ops) => ops.forEach((op) => raw.prepare(op.sql).run(...(op.params || []))))(queries),
  };
  await runMigrations(db);

  raw.prepare("INSERT INTO products (id,store_id,name,sku,price,wholesale_price,stock) VALUES (?,?,?,?,?,?,?)")
    .run("prod-a", "store-a", "Store A Tee", "SKU-A", 500, 400, 10);
  raw.prepare("INSERT INTO products (id,store_id,name,sku,price,wholesale_price,stock) VALUES (?,?,?,?,?,?,?)")
    .run("prod-b", "store-b", "Store B Secret", "SKU-B", 9999, 8888, 5);
  raw.prepare("INSERT INTO product_variants (id,store_id,product_id,size,color,sku,price,wholesale_price,stock) VALUES (?,?,?,?,?,?,?,?,?)")
    .run("var-b", "store-b", "prod-b", "XL", "Gold", "SKU-B-XL", 9999, 8888, 5);
  raw.prepare("INSERT INTO orders (id,store_id,customer_name,total,payment_method,status) VALUES (?,?,?,?,?,?)")
    .run("ord-a", "store-a", "Alice", 500, "cash", "completed");
  raw.prepare("INSERT INTO orders (id,store_id,customer_name,total,payment_method,status) VALUES (?,?,?,?,?,?)")
    .run("ord-b", "store-b", "Bob Secret", 9999, "cash", "completed");

  const routes = new Map();
  const collect = (channel, ...args) => routes.set(channel, { validate: args.at(-2), handler: args.at(-1) });
  registerApplicationIpc({ router: { public: collect, authenticated: collect, secure: collect }, db, searchProducts });

  const sessionA = { id: "owner-a", role: "owner", storeId: "store-a" };

  const listedProducts = await routes.get("products:list").handler({ payload: routes.get("products:list").validate({}), session: sessionA });
  assert.deepEqual(listedProducts.map((p) => p.id), ["prod-a"]);

  const searchedProducts = await routes.get("products:search").handler({ payload: routes.get("products:search").validate({ search: "Secret", category: "All" }), session: sessionA });
  assert.equal(searchedProducts.length, 0);

  const skuLookup = await routes.get("products:getBySku").handler({ payload: routes.get("products:getBySku").validate({ sku: "SKU-B-XL" }), session: sessionA });
  assert.equal(skuLookup, null);

  const variantsLookup = await routes.get("products:getVariants").handler({ payload: routes.get("products:getVariants").validate({ productId: "prod-b" }), session: sessionA });
  assert.equal(variantsLookup.length, 0);

  const listedOrders = await routes.get("orders:list").handler({ payload: routes.get("orders:list").validate({}), session: sessionA });
  assert.deepEqual(listedOrders.map((o) => o.id), ["ord-a"]);

  raw.close();
});
