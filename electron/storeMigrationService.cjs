const crypto = require("crypto");
const { normalizeStoreId } = require("./supabaseSyncConfig.cjs");

/**
 * Business tables whose offline `'default'` rows belong to the merchant store
 * once activated for cloud sync. Explicitly excludes local auth/RBAC tables
 * (`staff`, `permission_sets`) so local PIN logins remain functional offline.
 */
const ADOPTABLE_BUSINESS_TABLES = [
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
  "transaction_requests",
];

const SYNC_SEED_SPECS = [
  { table: "brands", actionType: "BRAND_UPSERT" },
  { table: "products", actionType: "PRODUCT_UPSERT" },
  { table: "product_variants", actionType: "PRODUCT_VARIANT_UPSERT" },
  { table: "customers", actionType: "CUSTOMER_CREATE" },
  { table: "suppliers", actionType: "SUPPLIER_UPSERT" },
  { table: "shifts", actionType: "SHIFT_UPSERT" },
  { table: "orders", actionType: "ORDER_CREATE", childTable: "order_items", childForeignKey: "order_id" },
  { table: "order_payments", actionType: "ORDER_PAYMENT_UPSERT" },
  { table: "returns", actionType: "ORDER_RETURN" },
  { table: "rolls", actionType: "ROLL_UPSERT" },
  { table: "inventory_logs", actionType: "INVENTORY_ADJUST" },
  { table: "customer_credit_logs", actionType: "CUSTOMER_CREDIT_LOG" },
  { table: "purchase_orders", actionType: "PO_CREATE", childTable: "purchase_order_items", childForeignKey: "purchase_order_id" },
];

/**
 * Adopt offline `'default'` store business records into `targetStoreId` once,
 * prune stale `'default'` queue entries, and enqueue live adopted records.
 */
async function adoptDefaultStoreData(db, targetStoreId) {
  const normalizedStoreId = normalizeStoreId(targetStoreId, { allowDefault: false });
  const tableRows = await db.all("SELECT name FROM sqlite_master WHERE type = 'table'");
  const existingTables = new Set(tableRows.map((row) => row.name));

  if (existingTables.has("settings")) {
    const marker = await db.get("SELECT value FROM settings WHERE key = 'default_store_migrated_to'");
    const priorTarget = typeof marker?.value === "string" ? marker.value.trim() : "";
    if (priorTarget && priorTarget !== normalizedStoreId) {
      return {
        migrated: false,
        skippedReason: "already_migrated_to_other_store",
        totalAdopted: 0,
        queuedCount: 0,
        adoptedCounts: {},
      };
    }
  }

  const adoptedCounts = {};
  let totalAdopted = 0;

  for (const table of ADOPTABLE_BUSINESS_TABLES) {
    if (!existingTables.has(table)) continue;
    const row = await db.get(`SELECT COUNT(*) AS count FROM ${table} WHERE store_id = 'default'`);
    const count = Number(row?.count || 0);
    if (count > 0) {
      adoptedCounts[table] = count;
      totalAdopted += count;
    }
  }

  let defaultQueueCount = 0;
  if (existingTables.has("sync_queue")) {
    const qRow = await db.get("SELECT COUNT(*) AS count FROM sync_queue WHERE store_id = 'default'");
    defaultQueueCount = Number(qRow?.count || 0);
  }

  if (totalAdopted === 0 && defaultQueueCount === 0) {
    return {
      migrated: false,
      totalAdopted: 0,
      queuedCount: 0,
      adoptedCounts: {},
    };
  }

  const syncSeedItems = [];
  if (existingTables.has("sync_queue")) {
    for (const spec of SYNC_SEED_SPECS) {
      if (!existingTables.has(spec.table) || !adoptedCounts[spec.table]) continue;
      const rows = await db.all(`SELECT * FROM ${spec.table} WHERE store_id = 'default'`);

      let childrenByParent = null;
      if (spec.childTable && existingTables.has(spec.childTable)) {
        const childRows = await db.all(`SELECT * FROM ${spec.childTable} WHERE store_id = 'default'`);
        childrenByParent = new Map();
        for (const child of childRows) {
          const parentId = child[spec.childForeignKey];
          if (!parentId) continue;
          const bucket = childrenByParent.get(parentId) || [];
          bucket.push({ ...child, store_id: normalizedStoreId });
          childrenByParent.set(parentId, bucket);
        }
      }

      for (const row of rows) {
        const payload = { ...row, store_id: normalizedStoreId };
        if (childrenByParent) {
          payload.items = childrenByParent.get(row.id) || [];
        }
        syncSeedItems.push({
          id: crypto.randomUUID(),
          actionType: spec.actionType,
          entityId: row.id,
          payloadJson: JSON.stringify(payload),
        });
      }
    }
  }

  const ops = [];
  for (const table of Object.keys(adoptedCounts)) {
    if (table === "transaction_requests") {
      ops.push(
        {
          sql: "UPDATE OR IGNORE transaction_requests SET store_id = ? WHERE store_id = 'default'",
          params: [normalizedStoreId],
        },
        {
          sql: "DELETE FROM transaction_requests WHERE store_id = 'default'",
          params: [],
        },
      );
    } else {
      ops.push({
        sql: `UPDATE ${table} SET store_id = ? WHERE store_id = 'default'`,
        params: [normalizedStoreId],
      });
    }
  }

  if (existingTables.has("sync_queue")) {
    if (defaultQueueCount > 0) {
      ops.push({
        sql: "DELETE FROM sync_queue WHERE store_id = 'default'",
        params: [],
      });
    }

    for (const item of syncSeedItems) {
      ops.push({
        sql: "INSERT INTO sync_queue (id, store_id, action_type, entity_id, payload_json, status, base_version_json, conflict_status) VALUES (?, ?, ?, ?, ?, 'PENDING', NULL, 'none')",
        params: [item.id, normalizedStoreId, item.actionType, item.entityId, item.payloadJson],
      });
    }
  }

  if (existingTables.has("settings")) {
    ops.push({
      sql: "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('default_store_migrated_to', ?, CURRENT_TIMESTAMP)",
      params: [normalizedStoreId],
    });
  }

  await db.transaction(ops);

  return {
    migrated: true,
    totalAdopted,
    queuedCount: syncSeedItems.length,
    adoptedCounts,
  };
}

module.exports = {
  ADOPTABLE_BUSINESS_TABLES,
  adoptDefaultStoreData,
};
