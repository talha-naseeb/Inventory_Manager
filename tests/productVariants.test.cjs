const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { runMigrations } = require("../electron/migrations.cjs");
const { createOrder } = require("../electron/orderService.cjs");
const { recordReturn } = require("../electron/returnService.cjs");
const { searchProducts } = require("../electron/productSearchService.cjs");
const { registerApplicationIpc } = require("../electron/applicationIpc.cjs");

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

function addVariantProduct(db) {
  db.raw.prepare(
    "INSERT INTO products (id,store_id,name,sku,price,wholesale_price,cost_price,stock,unit,price_minor,wholesale_price_minor,cost_price_minor) VALUES (?,'default',?,?,?,?,?,?,?,?,?,?)",
  ).run("shirt-1", "Classic Polo", "POLO-BASE", 1200, 950, 600, 8, "item", 120000, 95000, 60000);

  db.raw.prepare(
    "INSERT INTO product_variants (id,store_id,product_id,size,color,sku,price,price_minor,wholesale_price,wholesale_price_minor,cost_price,cost_price_minor,stock) VALUES (?,'default',?,?,?,?,?,?,?,?,?,?,?)",
  ).run("var-s-blk", "shirt-1", "S", "Black", "POLO-S-BLK", 1250, 125000, 980, 98000, 610, 61000, 3);

  db.raw.prepare(
    "INSERT INTO product_variants (id,store_id,product_id,size,color,sku,price,price_minor,wholesale_price,wholesale_price_minor,cost_price,cost_price_minor,stock) VALUES (?,'default',?,?,?,?,?,?,?,?,?,?,?)",
  ).run("var-m-wht", "shirt-1", "M", "White", "POLO-M-WHT", 1300, 130000, 1000, 100000, 620, 62000, 5);
}

test("migration 021_product_variants creates table, indexes, and order_items columns", async () => {
  const db = await database();
  const tables = db.raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='product_variants'").all();
  assert.equal(tables.length, 1);

  const indexes = db.raw.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='product_variants'").all().map((r) => r.name);
  assert.ok(indexes.includes("idx_product_variants_product"));
  assert.ok(indexes.includes("idx_product_variants_sku"));

  const orderItemCols = db.raw.prepare("PRAGMA table_info(order_items)").all().map((c) => c.name);
  assert.ok(orderItemCols.includes("variant_id"));
  assert.ok(orderItemCols.includes("variant_label"));
  db.close();
});

test("variant checkout uses authoritative retail/wholesale prices, decrements variant & parent stock, and persists variant metadata", async () => {
  const db = await database();
  addVariantProduct(db);

  const result = await createOrder(db, {
    id: "order-var-1",
    requestId: "order-var-1",
    orderId: "order-var-1",
    storeId: "default",
    staffId: "owner-1",
    customerName: "Walk-in",
    paymentMethod: "cash",
    discountType: "fixed",
    discountValue: 0,
    taxEnabled: false,
    items: [
      { productId: "shirt-1", variantId: "var-s-blk", quantity: 2, priceType: "retail", price: 1, total: 2 },
      { productId: "shirt-1", variantId: "var-m-wht", quantity: 1, priceType: "wholesale", price: 1, total: 1 },
    ],
  });

  // 2 * 1250 + 1 * 1000 = 3500
  assert.equal(result.total, 3500);
  assert.equal(result.items[0].variantId, "var-s-blk");
  assert.equal(result.items[0].variantLabel, "S / Black");
  assert.equal(result.items[0].name, "Classic Polo (S / Black)");
  assert.equal(result.items[1].price, 1000);

  assert.equal(db.raw.prepare("SELECT stock FROM product_variants WHERE id='var-s-blk'").get().stock, 1);
  assert.equal(db.raw.prepare("SELECT stock FROM product_variants WHERE id='var-m-wht'").get().stock, 4);
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='shirt-1'").get().stock, 5);

  const savedItems = db.raw.prepare("SELECT variant_id, variant_label, price_minor FROM order_items WHERE order_id='order-var-1' ORDER BY price_minor DESC").all();
  assert.deepEqual(savedItems, [
    { variant_id: "var-s-blk", variant_label: "S / Black", price_minor: 125000 },
    { variant_id: "var-m-wht", variant_label: "M / White", price_minor: 100000 },
  ]);
  db.close();
});

test("insufficient variant stock rejects sale and rolls back cleanly", async () => {
  const db = await database();
  addVariantProduct(db);

  await assert.rejects(
    () =>
      createOrder(db, {
        id: "order-var-oversell",
        requestId: "order-var-oversell",
        orderId: "order-var-oversell",
        storeId: "default",
        staffId: "owner-1",
        paymentMethod: "cash",
        items: [{ productId: "shirt-1", variantId: "var-s-blk", quantity: 4, priceType: "retail" }],
      }),
    (err) => err.code === "INSUFFICIENT_STOCK",
  );

  assert.equal(db.raw.prepare("SELECT stock FROM product_variants WHERE id='var-s-blk'").get().stock, 3);
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='shirt-1'").get().stock, 8);
  assert.equal(db.raw.prepare("SELECT COUNT(*) c FROM orders").get().c, 0);
  db.close();
});

test("invalid variantId throws VARIANT_NOT_FOUND", async () => {
  const db = await database();
  addVariantProduct(db);

  await assert.rejects(
    () =>
      createOrder(db, {
        id: "order-var-missing",
        requestId: "order-var-missing",
        orderId: "order-var-missing",
        storeId: "default",
        staffId: "owner-1",
        paymentMethod: "cash",
        items: [{ productId: "shirt-1", variantId: "non-existent-var", quantity: 1, priceType: "retail" }],
      }),
    (err) => err.code === "VARIANT_NOT_FOUND",
  );
  db.close();
});

test("returning a variant order item restores both variant stock and parent product stock", async () => {
  const db = await database();
  addVariantProduct(db);

  const saleResult = await createOrder(db, {
    id: "order-var-ret",
    requestId: "order-var-ret",
    orderId: "order-var-ret",
    storeId: "default",
    staffId: "owner-1",
    paymentMethod: "cash",
    items: [{ productId: "shirt-1", variantId: "var-s-blk", quantity: 2, priceType: "retail" }],
  });

  assert.equal(db.raw.prepare("SELECT stock FROM product_variants WHERE id='var-s-blk'").get().stock, 1);
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='shirt-1'").get().stock, 6);

  await recordReturn(db, {
    requestId: "ret-var-1",
    returnId: "ret-var-1",
    orderId: "order-var-ret",
    storeId: "default",
    staffId: "owner-1",
    balanceOutcome: "cash_refund",
    items: [{ orderItemId: saleResult.items[0].id, productId: "shirt-1", quantity: 1 }],
  });

  assert.equal(db.raw.prepare("SELECT stock FROM product_variants WHERE id='var-s-blk'").get().stock, 2);
  assert.equal(db.raw.prepare("SELECT stock FROM products WHERE id='shirt-1'").get().stock, 7);
  db.close();
});

test("product search and getBySku resolve variant SKUs and variant counts", async () => {
  const db = await database();
  addVariantProduct(db);

  const found = await searchProducts(db, { search: "POLO-M-WHT", store_id: "default" });
  assert.equal(found.length, 1);
  assert.equal(found[0].id, "shirt-1");
  assert.equal(found[0].variant_count, 2);

  const routes = new Map();
  const collect = (channel, ...args) => routes.set(channel, { validate: args.at(-2), handler: args.at(-1) });
  registerApplicationIpc({ router: { public: collect, authenticated: collect, secure: collect }, db });

  const session = { id: "owner-1", role: "owner", storeId: "default" };
  const skuRoute = routes.get("products:getBySku");
  const skuRes = await skuRoute.handler({ payload: skuRoute.validate({ sku: "POLO-S-BLK" }), session });
  assert.equal(skuRes.id, "shirt-1");
  assert.equal(skuRes.matchedVariant.id, "var-s-blk");
  assert.equal(skuRes.matchedVariant.size, "S");
  assert.equal(skuRes.matchedVariant.color, "Black");
  db.close();
});
