const { log } = require("./logger.cjs");
const { hashPin, verifyPin } = require("./pinService.cjs");
const { SYSTEM_PERMISSION_SETS, defaultRulesForRole, systemSetId } = require("./permissionService.cjs");

async function ensureColumn(db, table, column, definition) {
  const columns = await db.all(`PRAGMA table_info(${table})`);
  if (!columns.some((existingColumn) => existingColumn.name === column)) {
    await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * Migration Engine for Professional SaaS
 */
async function runMigrations(db) {
  // 1. Ensure migrations table exists
  await db.run(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const migrations = [
    {
      name: "001_initial_baseline",
      up: async (db) => {
        // Initial SaaS Tables
        await db.run(`
          CREATE TABLE IF NOT EXISTS brands (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            name TEXT NOT NULL UNIQUE,
            description TEXT,
            logo TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS products (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            name TEXT NOT NULL,
            description TEXT,
            sku TEXT UNIQUE,
            brand_id TEXT,
            price REAL DEFAULT 0,
            wholesale_price REAL DEFAULT 0,
            cost_price REAL DEFAULT 0,
            image TEXT,
            stock REAL DEFAULT 0,
            unit TEXT DEFAULT 'item',
            meters_per_unit REAL DEFAULT 1.0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (brand_id) REFERENCES brands (id) ON DELETE SET NULL
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS customers (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            name TEXT NOT NULL,
            phone TEXT,
            email TEXT,
            address TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS orders (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            customer_id TEXT,
            customer_name TEXT,
            subtotal REAL DEFAULT 0,
            discount REAL DEFAULT 0,
            tax REAL DEFAULT 0,
            total REAL DEFAULT 0,
            payment_method TEXT,
            store_credit_used REAL DEFAULT 0,
            status TEXT DEFAULT 'completed',
            staff_id TEXT,
            original_order_id TEXT,
            returned_items_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
            FOREIGN KEY (original_order_id) REFERENCES orders (id) ON DELETE SET NULL
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS order_items (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            order_id TEXT NOT NULL,
            product_id TEXT,
            name TEXT NOT NULL,
            price REAL NOT NULL,
            quantity REAL NOT NULL,
            total REAL NOT NULL,
            price_type TEXT DEFAULT 'retail',
            unit TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS inventory_logs (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            product_id TEXT NOT NULL,
            action_type TEXT NOT NULL,
            quantity REAL NOT NULL,
            previous_stock REAL,
            current_stock REAL,
            reason TEXT,
            staff_id TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS sync_queue (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            action_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            payload_json TEXT,
            status TEXT DEFAULT 'PENDING',
            retry_count INTEGER DEFAULT 0,
            last_error TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            synced_at DATETIME
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS staff (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            name TEXT NOT NULL,
            pin TEXT NOT NULL,
            role TEXT DEFAULT 'cashier',
            status TEXT DEFAULT 'active',
            requires_pin_setup INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS login_logs (
            id TEXT PRIMARY KEY,
            staff_id TEXT NOT NULL,
            action TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (staff_id) REFERENCES staff (id) ON DELETE CASCADE
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
      }
    },
    {
      name: "002_enable_wal_mode",
      up: async (db) => {
        // WAL mode is handled in dbWorker.cjs initialization but we log it here
        log.info("WAL Mode baseline established via worker thread.");
      }
    },
    {
      name: "003_seed_default_owner",
      up: async (db) => {
        // Owner creation is intentionally deferred to migration 013, after the
        // first-run enrollment marker is available. No shared default PIN is seeded.
        log.info("Default owner PIN seeding disabled; first-run enrollment will be required.");
      }
    },
    {
      name: "004_add_runtime_support_tables",
      up: async (db) => {
        await db.run(`
          CREATE TABLE IF NOT EXISTS rolls (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            product_id TEXT NOT NULL,
            roll_number TEXT,
            initial_length REAL DEFAULT 0,
            current_length REAL DEFAULT 0,
            unit TEXT DEFAULT 'meter',
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS returns (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            order_id TEXT NOT NULL,
            return_value REAL DEFAULT 0,
            items_json TEXT,
            status TEXT DEFAULT 'completed',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
          )
        `);
      }
    },
    {
      name: "005_hash_staff_pins",
      up: async (db) => {
        await ensureColumn(db, "staff", "pin_hash", "TEXT");

        const staffRows = await db.all("SELECT id, pin, pin_hash FROM staff");
        for (const staff of staffRows) {
          if (!staff.pin_hash && staff.pin) {
            await db.run("UPDATE staff SET pin_hash = ?, pin = '' WHERE id = ?", [hashPin(staff.pin), staff.id]);
          }
        }
      }
    },
    {
      name: "006_ensure_upgrade_columns",
      up: async (db) => {
        await ensureColumn(db, "staff", "store_id", "TEXT DEFAULT 'default'");
        await ensureColumn(db, "staff", "status", "TEXT DEFAULT 'active'");
        await ensureColumn(db, "staff", "pin_hash", "TEXT");

        await ensureColumn(db, "sync_queue", "store_id", "TEXT DEFAULT 'default'");
        await ensureColumn(db, "sync_queue", "retry_count", "INTEGER DEFAULT 0");
        await ensureColumn(db, "sync_queue", "last_error", "TEXT");
        await ensureColumn(db, "sync_queue", "synced_at", "DATETIME");

        await ensureColumn(db, "rolls", "store_id", "TEXT DEFAULT 'default'");
        await ensureColumn(db, "rolls", "status", "TEXT DEFAULT 'active'");
        await ensureColumn(db, "rolls", "updated_at", "DATETIME");

        await ensureColumn(db, "returns", "store_id", "TEXT DEFAULT 'default'");

        await db.run("UPDATE staff SET store_id = COALESCE(store_id, 'default'), status = COALESCE(status, 'active')");
        await db.run("UPDATE sync_queue SET store_id = COALESCE(store_id, 'default'), retry_count = COALESCE(retry_count, 0)");
        await db.run("UPDATE rolls SET store_id = COALESCE(store_id, 'default'), status = COALESCE(status, 'active')");
        await db.run("UPDATE returns SET store_id = COALESCE(store_id, 'default')");
      }
    },
    {
      name: "007_exchange_balance_support",
      up: async (db) => {
        await ensureColumn(db, "returns", "replacement_order_id", "TEXT");
        await ensureColumn(db, "returns", "balance_outcome", "TEXT DEFAULT 'none'");
        await ensureColumn(db, "returns", "amount_due", "REAL DEFAULT 0");
        await ensureColumn(db, "returns", "remaining_balance", "REAL DEFAULT 0");
        await ensureColumn(db, "customers", "store_credit_balance", "REAL DEFAULT 0");

        await db.run(`
          CREATE TABLE IF NOT EXISTS customer_credit_logs (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            customer_id TEXT NOT NULL,
            source_type TEXT NOT NULL,
            source_id TEXT,
            order_id TEXT,
            amount REAL NOT NULL,
            balance_after REAL NOT NULL,
            note TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE
          )
        `);

        await db.run("UPDATE returns SET balance_outcome = COALESCE(balance_outcome, 'none'), amount_due = COALESCE(amount_due, 0), remaining_balance = COALESCE(remaining_balance, 0)");
        await db.run("UPDATE customers SET store_credit_balance = COALESCE(store_credit_balance, 0)");
      }
    },
    {
      name: "008_business_profile_settings",
      up: async (db) => {
        await db.run(`
          CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
        await ensureColumn(db, "settings", "updated_at", "DATETIME");
        await db.run("UPDATE settings SET updated_at = COALESCE(updated_at, CURRENT_TIMESTAMP)");
        await db.run("DELETE FROM settings WHERE key IS NOT NULL AND rowid NOT IN (SELECT MAX(rowid) FROM settings WHERE key IS NOT NULL GROUP BY key)");
        await db.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_key_unique ON settings(key)");
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["business_type", "general"]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["custom_stock_unit", ""]);
      }
    },
    {
      name: "009_cloud_activation_settings",
      up: async (db) => {
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["cloud_store_id", ""]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["cloud_store_name", ""]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["cloud_user_email", ""]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["cloud_auth_session", ""]);
      }
    },
    {
      name: "010_conflict_resolution_support",
      up: async (db) => {
        await ensureColumn(db, "sync_queue", "vector_clock", "TEXT");
        await ensureColumn(db, "sync_queue", "base_version_json", "TEXT");
        await ensureColumn(db, "sync_queue", "conflict_status", "TEXT DEFAULT 'none'");
        await ensureColumn(db, "sync_queue", "resolved_at", "DATETIME");
        await ensureColumn(db, "sync_queue", "resolution_strategy", "TEXT");

        // Add vector_clock column to main tables for optimistic locking
        await ensureColumn(db, "products", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "customers", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "orders", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "brands", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "inventory_logs", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "customer_credit_logs", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "rolls", "version", "INTEGER DEFAULT 1");
        await ensureColumn(db, "returns", "version", "INTEGER DEFAULT 1");

        // Create index for conflict queries
        await db.run(`CREATE INDEX IF NOT EXISTS idx_sync_queue_conflict ON sync_queue (conflict_status) WHERE conflict_status != 'none'`);
      }
    },
    {
      name: "011_purchase_orders",
      up: async (db) => {
        await db.run(`
          CREATE TABLE IF NOT EXISTS suppliers (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            name TEXT NOT NULL,
            contact_person TEXT,
            phone TEXT,
            email TEXT,
            address TEXT,
            version INTEGER DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS purchase_orders (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            supplier_id TEXT,
            status TEXT DEFAULT 'pending',
            total_amount REAL DEFAULT 0,
            reference_number TEXT,
            notes TEXT,
            received_at DATETIME,
            version INTEGER DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE SET NULL
          )
        `);

        await db.run(`
          CREATE TABLE IF NOT EXISTS purchase_order_items (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            purchase_order_id TEXT NOT NULL,
            product_id TEXT,
            name TEXT NOT NULL,
            sku TEXT,
            cost_price REAL DEFAULT 0,
            quantity REAL NOT NULL,
            total_cost REAL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE SET NULL
          )
        `);

        await db.run(`CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier ON purchase_orders (supplier_id)`);
        await db.run(`CREATE INDEX IF NOT EXISTS idx_purchase_order_items_po ON purchase_order_items (purchase_order_id)`);
      }
    },
    {
      name: "012_tax_compliance",
      up: async (db) => {
        await ensureColumn(db, "products", "hsn_code", "TEXT");
        await ensureColumn(db, "products", "tax_rate", "REAL DEFAULT 0");

        await ensureColumn(db, "order_items", "tax_rate", "REAL DEFAULT 0");
        await ensureColumn(db, "order_items", "tax_amount", "REAL DEFAULT 0");

        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["tax_enabled", "false"]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["tax_label", "GST"]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["tax_number", ""]);
        await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", ["tax_rate_default", "0"]);
      }
    },
    {
      name: "013_first_run_owner_enrollment",
      up: async (db) => {
        await ensureColumn(db, "staff", "requires_pin_setup", "INTEGER DEFAULT 0");
        const owner = await db.get("SELECT id, pin, pin_hash FROM staff WHERE role = 'owner' LIMIT 1");

        if (!owner) {
          await db.run(
            "INSERT INTO staff (id, store_id, name, pin, pin_hash, role, status, requires_pin_setup) VALUES (?, ?, ?, '', NULL, 'owner', 'active', 1)",
            ["admin-001", "default", "System Owner"],
          );
          return;
        }

        const usesLegacyDefault = owner.id === "admin-001"
          && (owner.pin === "123456" || verifyPin("123456", owner.pin_hash));
        if (usesLegacyDefault) {
          await db.run(
            "UPDATE staff SET pin = '', pin_hash = NULL, requires_pin_setup = 1 WHERE id = ?",
            [owner.id],
          );
        } else {
          await db.run("UPDATE staff SET requires_pin_setup = COALESCE(requires_pin_setup, 0) WHERE id = ?", [owner.id]);
        }
      }
    },
    {
      name: "014_pos_transaction_integrity",
      up: async (db) => {
        for (const [column, definition] of [
          ["return_value", "REAL DEFAULT 0"], ["items_json", "TEXT"], ["status", "TEXT DEFAULT 'completed'"],
          ["amount_due", "REAL DEFAULT 0"], ["remaining_balance", "REAL DEFAULT 0"],
        ]) await ensureColumn(db, "returns", column, definition);

        for (const [table, columns] of Object.entries({
          products: [
            ["price_minor", "INTEGER DEFAULT 0"],
            ["wholesale_price_minor", "INTEGER DEFAULT 0"],
            ["cost_price_minor", "INTEGER DEFAULT 0"],
          ],
          orders: [
            ["subtotal_minor", "INTEGER DEFAULT 0"],
            ["discount_minor", "INTEGER DEFAULT 0"],
            ["tax_minor", "INTEGER DEFAULT 0"],
            ["total_minor", "INTEGER DEFAULT 0"],
            ["store_credit_used_minor", "INTEGER DEFAULT 0"],
          ],
          order_items: [
            ["price_minor", "INTEGER DEFAULT 0"],
            ["total_minor", "INTEGER DEFAULT 0"],
            ["tax_amount_minor", "INTEGER DEFAULT 0"],
          ],
          returns: [
            ["return_value_minor", "INTEGER DEFAULT 0"],
            ["amount_due_minor", "INTEGER DEFAULT 0"],
            ["remaining_balance_minor", "INTEGER DEFAULT 0"],
          ],
          customers: [["store_credit_balance_minor", "INTEGER DEFAULT 0"]],
          customer_credit_logs: [
            ["amount_minor", "INTEGER DEFAULT 0"],
            ["balance_after_minor", "INTEGER DEFAULT 0"],
          ],
        })) {
          for (const [column, definition] of columns) await ensureColumn(db, table, column, definition);
        }

        await db.run("UPDATE products SET price_minor=ROUND(COALESCE(price,0)*100), wholesale_price_minor=ROUND(COALESCE(wholesale_price,0)*100), cost_price_minor=ROUND(COALESCE(cost_price,0)*100)");
        await db.run("UPDATE orders SET subtotal_minor=ROUND(COALESCE(subtotal,0)*100), discount_minor=ROUND(COALESCE(discount,0)*100), tax_minor=ROUND(COALESCE(tax,0)*100), total_minor=ROUND(COALESCE(total,0)*100), store_credit_used_minor=ROUND(COALESCE(store_credit_used,0)*100)");
        await db.run("UPDATE order_items SET price_minor=ROUND(COALESCE(price,0)*100), total_minor=ROUND(COALESCE(total,0)*100), tax_amount_minor=ROUND(COALESCE(tax_amount,0)*100)");
        await db.run("UPDATE returns SET return_value_minor=ROUND(COALESCE(return_value,0)*100), amount_due_minor=ROUND(COALESCE(amount_due,0)*100), remaining_balance_minor=ROUND(COALESCE(remaining_balance,0)*100)");
        await db.run("UPDATE customers SET store_credit_balance_minor=ROUND(COALESCE(store_credit_balance,0)*100)");
        await db.run("UPDATE customer_credit_logs SET amount_minor=ROUND(COALESCE(amount,0)*100), balance_after_minor=ROUND(COALESCE(balance_after,0)*100)");

        await db.run(`
          CREATE TABLE IF NOT EXISTS transaction_requests (
            id TEXT PRIMARY KEY,
            store_id TEXT NOT NULL,
            request_id TEXT NOT NULL,
            operation TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            result_json TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (store_id, request_id, operation)
          )
        `);
        await db.run(`
          CREATE TABLE IF NOT EXISTS audit_logs (
            id TEXT PRIMARY KEY,
            store_id TEXT NOT NULL,
            staff_id TEXT,
            action TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            details_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
        await db.run("CREATE INDEX IF NOT EXISTS idx_transaction_requests_lookup ON transaction_requests(store_id, request_id, operation)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_audit_logs_store_created ON audit_logs(store_id, created_at DESC)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_returns_order_store ON returns(order_id, store_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_order_items_order_store ON order_items(order_id, store_id)");
      }
    },
    {
      name: "015_product_category",
      up: async (db) => {
        await ensureColumn(db, "products", "category", "TEXT");
        await db.run("CREATE INDEX IF NOT EXISTS idx_products_category ON products(store_id, category)");
      }
    },
    {
      name: "016_track_stock",
      up: async (db) => {
        await ensureColumn(db, "products", "track_stock", "INTEGER NOT NULL DEFAULT 1");
        // Menu dishes (products with a menu category) are made to order and never stock-blocked.
        // Inventory ingredients/raw materials keep track_stock=1.
        await db.run("UPDATE products SET track_stock=0 WHERE category IS NOT NULL AND TRIM(category)<>''");
      }
    },
    {
      name: "017_pos_payments_and_shifts",
      up: async (db) => {
        await ensureColumn(db, "order_items", "discount_amount", "REAL DEFAULT 0");
        await ensureColumn(db, "order_items", "discount_amount_minor", "INTEGER DEFAULT 0");
        await ensureColumn(db, "order_items", "is_custom", "INTEGER NOT NULL DEFAULT 0");
        await ensureColumn(db, "orders", "shift_id", "TEXT");
        await ensureColumn(db, "orders", "credit_balance_due", "REAL DEFAULT 0");
        await ensureColumn(db, "orders", "credit_balance_due_minor", "INTEGER DEFAULT 0");
        await ensureColumn(db, "returns", "shift_id", "TEXT");

        await db.run(`
          CREATE TABLE IF NOT EXISTS order_payments (
            id TEXT PRIMARY KEY,
            store_id TEXT NOT NULL DEFAULT 'default',
            order_id TEXT NOT NULL,
            method TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            amount_minor INTEGER NOT NULL DEFAULT 0,
            reference TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
          )
        `);
        await db.run(`
          CREATE TABLE IF NOT EXISTS shifts (
            id TEXT PRIMARY KEY,
            store_id TEXT NOT NULL DEFAULT 'default',
            staff_id TEXT,
            opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            closed_at DATETIME,
            opening_cash REAL NOT NULL DEFAULT 0,
            opening_cash_minor INTEGER NOT NULL DEFAULT 0,
            expected_cash REAL DEFAULT 0,
            expected_cash_minor INTEGER DEFAULT 0,
            counted_cash REAL,
            counted_cash_minor INTEGER,
            variance REAL DEFAULT 0,
            variance_minor INTEGER DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'open',
            notes TEXT
          )
        `);
        await db.run(`
          CREATE TABLE IF NOT EXISTS cash_drawer_events (
            id TEXT PRIMARY KEY,
            store_id TEXT NOT NULL DEFAULT 'default',
            shift_id TEXT NOT NULL,
            type TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            amount_minor INTEGER NOT NULL DEFAULT 0,
            reason TEXT,
            staff_id TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE CASCADE
          )
        `);
        await db.run("CREATE INDEX IF NOT EXISTS idx_order_payments_order_store ON order_payments(order_id, store_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_orders_shift_store ON orders(shift_id, store_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_shifts_store_status ON shifts(store_id, status, opened_at DESC)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_cash_drawer_events_shift ON cash_drawer_events(shift_id, store_id)");
      }
    },
    {
      name: "018_order_item_cost_price",
      up: async (db) => {
        await ensureColumn(db, "order_items", "cost_price", "REAL DEFAULT 0");
        await ensureColumn(db, "order_items", "cost_price_minor", "INTEGER DEFAULT 0");
        await db.run(`
          UPDATE order_items
          SET cost_price = COALESCE((SELECT p.cost_price FROM products p WHERE p.id = order_items.product_id), 0),
              cost_price_minor = COALESCE((SELECT p.cost_price_minor FROM products p WHERE p.id = order_items.product_id), 0)
          WHERE product_id IS NOT NULL AND COALESCE(cost_price_minor, 0) = 0
        `);
      }
    },
    {
      name: "019_permission_sets",
      up: async (db) => {
        await db.run(`
          CREATE TABLE IF NOT EXISTS permission_sets (
            id TEXT PRIMARY KEY,
            store_id TEXT NOT NULL DEFAULT 'default',
            name TEXT NOT NULL,
            rules_json TEXT NOT NULL,
            is_system INTEGER NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (store_id, name)
          )
        `);
        await ensureColumn(db, "staff", "permission_set_id", "TEXT");
        // Seed system sets for the default store idempotently; other stores
        // fall back to role defaults in permissionService.resolveRules.
        for (const set of SYSTEM_PERMISSION_SETS) {
          await db.run(
            "INSERT OR IGNORE INTO permission_sets (id, store_id, name, rules_json, is_system) VALUES (?, 'default', ?, ?, 1)",
            [systemSetId("default", set.key), set.name, JSON.stringify(defaultRulesForRole(set.role))],
          );
        }
        await db.run("CREATE INDEX IF NOT EXISTS idx_permission_sets_store ON permission_sets(store_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_staff_permission_set ON staff(permission_set_id)");
      }
    },
    {
      name: "020_large_inventory_indexes",
      up: async (db) => {
        await db.run("CREATE INDEX IF NOT EXISTS idx_products_store_sku_nocase ON products(store_id, sku COLLATE NOCASE)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_products_store_name_nocase ON products(store_id, name COLLATE NOCASE)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_products_store_category ON products(store_id, category)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_products_store_brand ON products(store_id, brand_id)");
      }
    },
    {
      name: "021_product_variants",
      up: async (db) => {
        await db.run(`
          CREATE TABLE IF NOT EXISTS product_variants (
            id TEXT PRIMARY KEY,
            store_id TEXT DEFAULT 'default',
            product_id TEXT NOT NULL,
            size TEXT,
            color TEXT,
            sku TEXT,
            price REAL NOT NULL DEFAULT 0,
            price_minor INTEGER NOT NULL DEFAULT 0,
            wholesale_price REAL NOT NULL DEFAULT 0,
            wholesale_price_minor INTEGER NOT NULL DEFAULT 0,
            cost_price REAL NOT NULL DEFAULT 0,
            cost_price_minor INTEGER NOT NULL DEFAULT 0,
            stock REAL NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
          )
        `);
        await db.run("CREATE INDEX IF NOT EXISTS idx_product_variants_product ON product_variants(store_id, product_id)");
        await db.run("CREATE INDEX IF NOT EXISTS idx_product_variants_sku ON product_variants(store_id, sku COLLATE NOCASE)");
        await ensureColumn(db, "order_items", "variant_id", "TEXT");
        await ensureColumn(db, "order_items", "variant_label", "TEXT");
      }
    },
    {
      name: "022_license_and_pin_lockouts",
      up: async (db) => {
        await db.run(`
          CREATE TABLE IF NOT EXISTS license (
            id TEXT PRIMARY KEY,
            key TEXT UNIQUE NOT NULL,
            plan TEXT DEFAULT 'basic',
            activated_at TEXT,
            expires_at TEXT,
            grace_until TEXT,
            status TEXT DEFAULT 'active'
          )
        `);
        await ensureColumn(db, "license", "payload_json", "TEXT");
        await ensureColumn(db, "license", "modes_json", "TEXT");
        await ensureColumn(db, "license", "max_terminals", "INTEGER");
        await ensureColumn(db, "license", "max_staff", "INTEGER");
        await ensureColumn(db, "license", "store_id", "TEXT");
        await ensureColumn(db, "license", "key_id", "TEXT");
        await ensureColumn(db, "license", "terminal_fingerprint", "TEXT");

        await db.run(`
          CREATE TABLE IF NOT EXISTS pin_lockouts (
            client_key TEXT PRIMARY KEY,
            failures INTEGER NOT NULL DEFAULT 0,
            locked_until INTEGER NOT NULL DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
      }
    }
  ];

  const appliedMigrations = await db.all("SELECT name FROM migrations");
  const appliedNames = new Set(appliedMigrations.map(m => m.name));

  for (const migration of migrations) {
    if (!appliedNames.has(migration.name)) {
      log.info(`Applying migration: ${migration.name}`);
      try {
        await migration.up(db);
        await db.run("INSERT INTO migrations (name) VALUES (?)", [migration.name]);
        log.info(`✓ Migration ${migration.name} successful`);
      } catch (err) {
        log.error(`❌ Migration ${migration.name} failed:`, err);
        throw err;
      }
    }
  }
}

module.exports = { runMigrations };
