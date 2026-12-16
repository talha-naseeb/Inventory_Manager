const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  SecurityError,
  assertExactKeys,
  assertPlainObject,
  readArray,
  readBoolean,
  readEnum,
  readNumber,
  readString,
  validatePin,
} = require("./ipcSecurity.cjs");
const { emptyPayload } = require("./ipcRouter.cjs");
const { BackupError, encryptBackup, decryptBackup, validateRestoredDb } = require("./backupService.cjs");
const shiftService = require("./shiftService.cjs");
const permissionService = require("./permissionService.cjs");
const phoneScannerService = require("./phoneScannerService.cjs");
const { isModeAllowedByLicense } = require("./licenseCrypto.cjs");

const BUSINESS_TYPES = ["textile", "grocery", "icecream", "electronics", "pharmacy", "bakery", "restaurant", "general"];
// Canonical capability/mode ids live in src/config/businessModes.ts (the UI's single source of
// truth). These mirrors exist only for main-process payload validation — keep them in sync.
const BUSINESS_MODE_IDS = ["fashion", "textile", "grocery", "restaurant", "bakery", "pharmacy", "electronics", "jewelry", "salon", "hardware", "books", "general", "custom"];
const CAPABILITY_IDS = ["variants", "fabric_measurement", "expiry_tracking", "batch_tracking", "weight_pricing", "serial_tracking", "warranty_tracking", "prescription_records", "gold_rate_pricing", "making_charges", "tables", "kitchen_display", "modifiers", "split_bills", "qr_ordering", "appointments", "staff_commission", "service_packages", "bulk_units", "quotations", "recipes_bom", "barcode_labels", "season_collections", "brands"];
const STAFF_ROLES = ["cashier", "manager", "admin", "owner"];
const STAFF_STATUSES = ["active", "inactive"];
const ORDER_STATUSES = ["all", "completed", "pending", "cancelled", "partially_returned", "returned"];
const CLEAR_TYPES = ["inventory", "sales", "customers", "full"];

function id(value, label = "id") {
  return readString(value, label, { min: 1, max: 128, pattern: /^[A-Za-z0-9:_-]+$/ });
}

function optionalString(value, label, max = 1_000) {
  if (value === undefined || value === null || value === "") return null;
  return readString(value, label, { max });
}

function optionalDate(value, label) {
  if (value === undefined || value === null || value === "") return null;
  const normalized = readString(value, label, { max: 64 });
  if (!Number.isFinite(Date.parse(normalized))) throw new SecurityError("INVALID_PAYLOAD", `${label} must be a valid date`);
  return normalized;
}

function validateDateRange(payload, extraKeys = []) {
  assertExactKeys(payload || {}, ["startDate", "endDate", ...extraKeys]);
  const startDate = optionalDate(payload?.startDate, "startDate");
  const endDate = optionalDate(payload?.endDate, "endDate");
  if (Boolean(startDate) !== Boolean(endDate)) throw new SecurityError("INVALID_PAYLOAD", "startDate and endDate must be provided together");
  return { startDate, endDate };
}

function validateProduct(input) {
  assertExactKeys(input, ["id", "name", "description", "sku", "brand_id", "category", "price", "wholesale_price", "cost_price", "image", "stock", "unit", "meters_per_unit", "hsn_code", "tax_rate", "track_stock"], "product");
  return {
    id: input.id ? id(input.id, "product.id") : crypto.randomUUID(),
    name: readString(input.name, "product.name", { min: 1, max: 160 }),
    description: optionalString(input.description, "product.description", 2_000),
    sku: optionalString(input.sku, "product.sku", 80),
    brand_id: input.brand_id ? id(input.brand_id, "product.brand_id") : null,
    category: optionalString(input.category, "product.category", 120),
    price: readNumber(input.price, "product.price", { min: 0, max: 1_000_000_000 }),
    wholesale_price: readNumber(input.wholesale_price ?? 0, "product.wholesale_price", { min: 0, max: 1_000_000_000 }),
    cost_price: readNumber(input.cost_price ?? 0, "product.cost_price", { min: 0, max: 1_000_000_000 }),
    image: optionalString(input.image, "product.image", 2_048),
    stock: readNumber(input.stock ?? 0, "product.stock", { min: 0, max: 1_000_000_000 }),
    unit: readString(input.unit || "item", "product.unit", { min: 1, max: 64 }),
    meters_per_unit: readNumber(input.meters_per_unit ?? 1, "product.meters_per_unit", { min: 0.000001, max: 1_000_000 }),
    hsn_code: optionalString(input.hsn_code, "product.hsn_code", 64),
    tax_rate: readNumber(input.tax_rate ?? 0, "product.tax_rate", { min: 0, max: 100 }),
    track_stock: readBoolean(input.track_stock ?? true, "product.track_stock") ? 1 : 0,
  };
}

function validateRoll(input, index) {
  assertExactKeys(input, ["id", "roll_number", "initial_length", "current_length", "unit"], `rolls[${index}]`);
  return {
    id: input.id ? id(input.id, `rolls[${index}].id`) : crypto.randomUUID(),
    roll_number: optionalString(input.roll_number, `rolls[${index}].roll_number`, 80),
    initial_length: readNumber(Number(input.initial_length), `rolls[${index}].initial_length`, { min: 0, max: 1_000_000 }),
    current_length: readNumber(Number(input.current_length), `rolls[${index}].current_length`, { min: 0, max: 1_000_000 }),
    unit: readString(input.unit || "meter", `rolls[${index}].unit`, { min: 1, max: 64 }),
  };
}

function validateVariant(input, index) {
  assertExactKeys(input, ["id", "size", "color", "sku", "price", "wholesale_price", "cost_price", "stock"], `variants[${index}]`);
  const size = optionalString(input.size, `variants[${index}].size`, 48);
  const color = optionalString(input.color, `variants[${index}].color`, 48);
  const sku = optionalString(input.sku, `variants[${index}].sku`, 80);
  if (!size && !color && !sku) {
    throw new SecurityError("INVALID_PAYLOAD", `variants[${index}] must specify at least a size, color, or SKU`);
  }
  return {
    id: input.id ? id(input.id, `variants[${index}].id`) : crypto.randomUUID(),
    size,
    color,
    sku,
    price: readNumber(Number(input.price ?? 0), `variants[${index}].price`, { min: 0, max: 1_000_000_000 }),
    wholesale_price: readNumber(Number(input.wholesale_price ?? 0), `variants[${index}].wholesale_price`, { min: 0, max: 1_000_000_000 }),
    cost_price: readNumber(Number(input.cost_price ?? 0), `variants[${index}].cost_price`, { min: 0, max: 1_000_000_000 }),
    stock: readNumber(Number(input.stock ?? 0), `variants[${index}].stock`, { min: 0, max: 1_000_000_000 }),
  };
}

function validateCustomer(input) {
  assertExactKeys(input, ["id", "name", "phone", "email", "address"], "customer");
  return {
    id: input.id ? id(input.id, "customer.id") : crypto.randomUUID(),
    name: readString(input.name, "customer.name", { min: 1, max: 160 }),
    phone: optionalString(input.phone, "customer.phone", 64),
    email: optionalString(input.email, "customer.email", 254),
    address: optionalString(input.address, "customer.address", 1_000),
  };
}

function validateOrderItem(input, index) {
  assertExactKeys(input, ["id", "orderItemId", "product_id", "productId", "variant_id", "variantId", "variant_label", "variantLabel", "isCustom", "is_custom", "name", "price", "quantity", "total", "price_type", "priceType", "unit", "stock", "sku", "brand", "brand_id", "image", "description", "wholesalePrice", "wholesale_price", "costPrice", "cost_price", "metersPerUnit", "meters_per_unit", "lowStockAlert", "tax_rate", "hsn_code", "discountAmount", "discount_amount", "taxExempt"], `items[${index}]`);
  const isCustom = Boolean(input.isCustom || input.is_custom);
  const productId = input.product_id || input.productId;
  const variantId = input.variant_id || input.variantId;
  const discountAmount = input.discountAmount ?? input.discount_amount;
  return {
    ...(input.orderItemId ? { orderItemId: id(input.orderItemId, `items[${index}].orderItemId`) } : {}),
    isCustom,
    productId: isCustom ? null : (productId ? id(productId, `items[${index}].productId`) : null),
    ...(!isCustom && variantId ? { variantId: id(variantId, `items[${index}].variantId`) } : {}),
    ...(isCustom ? {
      name: readString(input.name, `items[${index}].name`, { min: 1, max: 160 }),
      price: readNumber(Number(input.price), `items[${index}].price`, { min: 0, max: 1_000_000_000 }),
    } : {}),
    quantity: readNumber(Number(input.quantity), `items[${index}].quantity`, { min: 0.000001, max: 1_000_000 }),
    priceType: readEnum(input.price_type || input.priceType || "retail", `items[${index}].priceType`, ["retail", "wholesale", "return"]),
    ...(discountAmount !== undefined ? { discountAmount: readNumber(Number(discountAmount), `items[${index}].discountAmount`, { min: 0, max: 1_000_000_000 }) } : {}),
    ...(input.taxExempt !== undefined ? { taxExempt: readBoolean(input.taxExempt, `items[${index}].taxExempt`) } : {}),
  };
}

function validateOrderPayment(input, index) {
  assertExactKeys(input, ["method", "amount", "reference"], `payments[${index}]`);
  return {
    method: readEnum(input.method, `payments[${index}].method`, ["cash", "card", "bank", "upi"]),
    amount: readNumber(Number(input.amount), `payments[${index}].amount`, { min: 0.01, max: 1_000_000_000 }),
    reference: optionalString(input.reference, `payments[${index}].reference`, 120),
  };
}

function queueOperation(db, storeId, actionType, entityId, payload, baseVersion = null) {
  return db.run(
    "INSERT INTO sync_queue (id, store_id, action_type, entity_id, payload_json, status, base_version_json, conflict_status) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, 'none')",
    [crypto.randomUUID(), storeId, actionType, entityId, JSON.stringify({ ...payload, store_id: storeId }), baseVersion ? JSON.stringify(baseVersion) : null],
  );
}

function registerApplicationIpc({
  router,
  sessionManager,
  db,
  app,
  dialog,
  shell,
  log,
  getLogFilePath,
  toAssetUrl,
  searchProducts,
  createOrder,
  recordReturn,
  finalizeExchange,
  clearData,
  hashPin,
  verifyPin,
  getLicenseStatus,
  activateLicense,
  getSyncManager,
}) {
  // --- S1 permission sets with limits (main-process enforcement) ---
  async function staffRules(staffId, storeId) {
    const staff = await db.get("SELECT id,name,role,status,permission_set_id FROM staff WHERE id=? AND (store_id=? OR store_id='default')", [staffId, storeId]);
    if (!staff) return { staff: null, rules: permissionService.defaultRulesForRole("cashier") };
    let setRow = null;
    if (staff.permission_set_id) {
      setRow = await db.get("SELECT * FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default')", [staff.permission_set_id, storeId]);
    }
    return { staff, rules: permissionService.resolveRules(staff, setRow) };
  }

  // Returns approver staff row if overridePin belongs to a different active
  // staff member whose own rules pass `check`; otherwise null.
  async function findOverrideApprover(overridePin, session, check) {
    if (!overridePin) return null;
    const rows = await db.all("SELECT id,name,role,status,pin,pin_hash,permission_set_id FROM staff WHERE id!=? AND status='active' AND (store_id=? OR store_id='default')", [session.id, session.storeId]);
    for (const row of rows) {
      if (!(verifyPin(overridePin, row.pin_hash) || (!row.pin_hash && row.pin === overridePin))) continue;
      const { rules } = await staffRules(row.id, session.storeId);
      if (check(rules).allowed) return row;
      return null; // PIN matched a person, but their limit does not cover it
    }
    return null;
  }

  // Throws SecurityError PERMISSION_LIMIT when denied and no valid override.
  // Returns { approver } (null when the actor was within their own limit).
  async function authorizeWithOverride({ session, overridePin, check }) {
    const { rules } = await staffRules(session.id, session.storeId);
    const result = check(rules);
    if (result.allowed) return { approver: null };
    const approver = await findOverrideApprover(overridePin, session, check);
    if (approver) return { approver, denial: result };
    throw new SecurityError("PERMISSION_LIMIT", `[PERMISSION_LIMIT] ${result.message}`, { action: result.action, denial: result });
  }

  async function auditOverride(session, approver, action, entityType, entityId, details) {
    if (!approver) return;
    await db.run(
      "INSERT INTO audit_logs (id,store_id,staff_id,action,entity_type,entity_id,details_json) VALUES (?,?,?,?,?,?,?)",
      [crypto.randomUUID(), session.storeId, session.id, "permission.override", entityType, entityId,
       JSON.stringify({ action, approvedByStaffId: approver.id, approvedByName: approver.name, ...details })],
    );
  }

  const toMinorUnits = (value) => Math.round((Number(value) || 0) * 100);

  // Estimate cart subtotal/discount in minor units mirroring
  // posTransactionDomain.calculateSaleLines. Product prices come from the DB
  // (payload prices are stripped for non-custom items by validateOrderItem);
  // custom items use their payload price. Unknown products contribute 0 here
  // and are rejected later by the domain with PRODUCT_NOT_FOUND.
  async function estimateOrderDiscount(storeId, payload) {
    let subtotalMinor = 0;
    let lineDiscountMinor = 0;
    for (const item of payload.items) {
      let priceMinor = 0;
      if (item.isCustom) {
        priceMinor = toMinorUnits(item.price);
      } else if (item.productId) {
        const product = await db.get("SELECT price,wholesale_price,price_minor,wholesale_price_minor FROM products WHERE id=? AND store_id=?", [item.productId, storeId]);
        if (product) {
          priceMinor = item.priceType === "wholesale"
            ? (product.wholesale_price_minor || toMinorUnits(product.wholesale_price))
            : (product.price_minor || toMinorUnits(product.price));
        }
      }
      const lineSubtotal = Math.round(priceMinor * item.quantity);
      subtotalMinor += lineSubtotal;
      lineDiscountMinor += Math.min(lineSubtotal, toMinorUnits(item.discountAmount || 0));
    }
    const netMinor = Math.max(0, subtotalMinor - lineDiscountMinor);
    const cartDiscountMinor = Math.min(netMinor, payload.discountType === "percent"
      ? Math.round(netMinor * (payload.discountValue || 0) / 100)
      : toMinorUnits(payload.discountValue || 0));
    return { subtotalMinor, discountMinor: lineDiscountMinor + cartDiscountMinor };
  }

  // Estimate return value from the original order's item prices
  // (price_minor snapshot). Approximation: ignores original line/cart
  // discount allocation, so it can slightly overstate refund value — the
  // safe direction for a limit check. Documented in the S1 report.
  async function estimateReturnValueMinor(storeId, orderId, items) {
    const rows = await db.all("SELECT product_id,price,price_minor,is_custom,name FROM order_items WHERE order_id=? AND store_id=?", [orderId, storeId]);
    let totalMinor = 0;
    for (const item of items) {
      let priceMinor = 0;
      if (item.isCustom) {
        priceMinor = toMinorUnits(item.price);
      } else {
        const row = rows.find((r) => r.product_id && r.product_id === item.productId);
        if (row) priceMinor = row.price_minor || toMinorUnits(row.price);
      }
      totalMinor += Math.round(priceMinor * item.quantity);
    }
    return totalMinor;
  }

  router.public("auth:getBootstrapState", emptyPayload, () => sessionManager.getBootstrapState());
  router.public("auth:login", (payload) => {
    assertExactKeys(payload, ["pin"]);
    return { pin: validatePin(payload.pin) };
  }, async ({ event, payload }) => {
    try {
      const session = await sessionManager.login(event.sender.id, payload);
      const licenseStatus = typeof getLicenseStatus === "function" ? await getLicenseStatus() : null;
      if (licenseStatus?.status === "expired" && licenseStatus?.ownerOnly && session.role !== "owner") {
        await sessionManager.logout(event.sender.id);
        return {
          success: false,
          error: {
            code: "LICENSE_EXPIRED_OWNER_ONLY",
            message: "License expired past grace period. Only the Store Owner can sign in to renew the license.",
          },
        };
      }
      return { success: true, session };
    } catch (error) {
      if (error instanceof SecurityError && ["INVALID_PIN", "PIN_LOCKED"].includes(error.code)) {
        return {
          success: false,
          error: {
            code: error.code,
            message: error.message,
            ...(Number.isFinite(error.retryAfterMs) ? { retryAfterMs: error.retryAfterMs } : {}),
            ...(Number.isInteger(error.attemptsRemaining) ? { attemptsRemaining: error.attemptsRemaining } : {}),
          },
        };
      }
      throw error;
    }
  });
  router.public("auth:enrollOwner", (payload) => {
    assertExactKeys(payload, ["name", "pin", "confirmPin"]);
    return {
      name: readString(payload.name, "Owner name", { min: 2, max: 80 }),
      pin: validatePin(payload.pin),
      confirmPin: validatePin(payload.confirmPin, "PIN confirmation"),
    };
  }, ({ event, payload }) => sessionManager.enrollOwner(event.sender.id, payload));
  router.authenticated("auth:getSession", emptyPayload, ({ session }) => session);
  router.authenticated("auth:logout", emptyPayload, ({ event }) => sessionManager.logout(event.sender.id));

  router.secure("settings:getBusinessProfile", "session:use", emptyPayload, async () => {
    const rows = await db.all("SELECT key, value FROM settings WHERE key IN (?, ?, ?, ?)", ["business_type", "custom_stock_unit", "business_mode", "business_mode_custom"]);
    const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    let customCapabilities = [];
    try {
      const parsed = JSON.parse(values.business_mode_custom || "[]");
      if (Array.isArray(parsed)) customCapabilities = parsed.filter((flag) => CAPABILITY_IDS.includes(flag));
    } catch {
      customCapabilities = [];
    }
    return {
      businessType: BUSINESS_TYPES.includes(values.business_type) ? values.business_type : "general",
      customStockUnit: values.custom_stock_unit || "",
      businessMode: BUSINESS_MODE_IDS.includes(values.business_mode) ? values.business_mode : null,
      customCapabilities,
    };
  });
  router.secure("settings:setBusinessProfile", "settings:edit", (payload) => {
    assertExactKeys(payload, ["businessType", "customStockUnit", "businessMode", "customCapabilities"]);
    const customCapabilities = readArray(payload.customCapabilities ?? [], "customCapabilities", { max: CAPABILITY_IDS.length });
    for (const flag of customCapabilities) {
      if (!CAPABILITY_IDS.includes(flag)) throw new SecurityError("INVALID_PAYLOAD", `Unknown capability: ${flag}`);
    }
    return {
      businessType: readEnum(payload.businessType, "businessType", BUSINESS_TYPES),
      customStockUnit: readString(payload.customStockUnit || "", "customStockUnit", { max: 64 }),
      businessMode: readEnum(payload.businessMode, "businessMode", BUSINESS_MODE_IDS),
      customCapabilities,
    };
  }, async ({ payload }) => {
    const licenseStatus = typeof getLicenseStatus === "function" ? await getLicenseStatus() : null;
    if (licenseStatus && Array.isArray(licenseStatus.modes) && !isModeAllowedByLicense(payload.businessMode, licenseStatus)) {
      return {
        success: false,
        error: `Your current ${licenseStatus.plan || "active"} plan does not include this business mode. Upgrade your license in Settings → License.`,
      };
    }
    const sql = "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP";
    await db.transaction([
      { sql, params: ["business_type", payload.businessType] },
      { sql, params: ["custom_stock_unit", payload.customStockUnit] },
      { sql, params: ["business_mode", payload.businessMode] },
      { sql, params: ["business_mode_custom", JSON.stringify(payload.customCapabilities)] },
    ]);
    return { success: true };
  });
  router.secure("settings:getTaxConfig", "pos:use", emptyPayload, async () => {
    const rows = await db.all("SELECT key, value FROM settings WHERE key IN (?, ?)", ["tax_enabled", "tax_rate_default"]);
    const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    return {
      taxEnabled: values.tax_enabled === "true",
      defaultTaxRate: Number(values.tax_rate_default || 0) || 0,
    };
  });
  router.secure("settings:setTaxConfig", "settings:edit", (payload) => {
    assertExactKeys(payload, ["taxEnabled", "defaultTaxRate"]);
    return {
      taxEnabled: readBoolean(payload.taxEnabled, "taxEnabled"),
      defaultTaxRate: readNumber(payload.defaultTaxRate ?? 0, "defaultTaxRate", { min: 0, max: 100 }),
    };
  }, async ({ payload }) => {
    const licenseStatus = typeof getLicenseStatus === "function" ? await getLicenseStatus() : null;
    if (licenseStatus && Array.isArray(licenseStatus.modes) && !isModeAllowedByLicense(payload.businessMode, licenseStatus)) {
      return {
        success: false,
        error: `Your current ${licenseStatus.plan || "active"} plan does not include this business mode. Upgrade your license in Settings → License.`,
      };
    }
    const sql = "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP";
    await db.transaction([
      { sql, params: ["tax_enabled", payload.taxEnabled ? "true" : "false"] },
      { sql, params: ["tax_rate_default", String(payload.defaultTaxRate)] },
    ]);
    return { success: true };
  });

  router.secure("files:selectProductImage", "inventory:manage", emptyPayload, async () => {
    const result = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "gif", "webp"] }] });
    if (result.canceled || result.filePaths.length !== 1) return null;
    const sourcePath = result.filePaths[0];
    const assetsDir = path.join(app.getPath("userData"), "product-images");
    fs.mkdirSync(assetsDir, { recursive: true });
    const parsed = path.parse(sourcePath);
    const destination = path.join(assetsDir, `${parsed.name}_${Date.now()}${parsed.ext.toLowerCase()}`);
    fs.copyFileSync(sourcePath, destination);
    return toAssetUrl(destination);
  });

  router.secure("products:search", "pos:use", (payload) => {
    assertExactKeys(payload, ["search", "category", "brand", "limit", "offset"]);
    return {
      search: readString(payload.search || "", "search", { max: 160 }),
      category: readString(payload.category || "", "category", { max: 160 }),
      brand: readString(payload.brand || "", "brand", { max: 160 }),
      limit: payload.limit !== undefined ? readNumber(Number(payload.limit), "limit", { integer: true, min: 1, max: 500 }) : 200,
      offset: payload.offset !== undefined ? readNumber(Number(payload.offset), "offset", { integer: true, min: 0, max: 1_000_000 }) : 0,
    };
  }, ({ payload, session }) => searchProducts(db, { ...payload, store_id: session.storeId }));
  router.secure("products:getFilterChips", "pos:use", emptyPayload, async ({ session }) => {
    const categories = await db.all(
      "SELECT DISTINCT TRIM(category) AS name FROM products WHERE store_id=? AND category IS NOT NULL AND TRIM(category)<>'' ORDER BY name COLLATE NOCASE",
      [session.storeId],
    );
    const brands = await db.all(
      "SELECT DISTINCT TRIM(name) AS name FROM brands WHERE store_id=? AND name IS NOT NULL AND TRIM(name)<>'' ORDER BY name COLLATE NOCASE",
      [session.storeId],
    );
    return { categories: categories.map((r) => r.name), brands: brands.map((r) => r.name) };
  });
  router.secure("products:getBySku", "pos:use", (payload) => {
    assertExactKeys(payload, ["sku"]);
    return { sku: readString(payload.sku, "sku", { min: 1, max: 80 }) };
  }, async ({ payload, session }) => {
    const product = await db.get("SELECT p.*, b.name AS brand FROM products p LEFT JOIN brands b ON p.brand_id=b.id WHERE p.sku=? COLLATE NOCASE AND p.store_id=?", [payload.sku, session.storeId]);
    if (product) return product;
    const variantRow = await db.get(
      `SELECT pv.id AS variant_id, pv.product_id AS variant_product_id, pv.size AS variant_size, pv.color AS variant_color,
              pv.sku AS variant_sku, pv.price AS variant_price, pv.wholesale_price AS variant_wholesale_price,
              pv.cost_price AS variant_cost_price, pv.stock AS variant_stock,
              p.*, b.name AS brand
       FROM product_variants pv
       INNER JOIN products p ON p.id=pv.product_id AND p.store_id=pv.store_id
       LEFT JOIN brands b ON p.brand_id=b.id
       WHERE pv.sku=? COLLATE NOCASE AND pv.store_id=?
       LIMIT 1`,
      [payload.sku, session.storeId],
    );
    if (!variantRow) return null;
    const {
      variant_id,
      variant_product_id,
      variant_size,
      variant_color,
      variant_sku,
      variant_price,
      variant_wholesale_price,
      variant_cost_price,
      variant_stock,
      ...parentProduct
    } = variantRow;
    return {
      ...parentProduct,
      matchedVariant: {
        id: variant_id,
        product_id: variant_product_id,
        size: variant_size,
        color: variant_color,
        sku: variant_sku,
        price: variant_price,
        wholesale_price: variant_wholesale_price,
        cost_price: variant_cost_price,
        stock: variant_stock,
      },
    };
  });
  router.secure("products:getVariants", "pos:use", (payload) => {
    assertExactKeys(payload, ["productId"]);
    return { productId: id(payload.productId, "productId") };
  }, ({ payload, session }) => db.all("SELECT id,product_id,size,color,sku,price,wholesale_price,cost_price,stock FROM product_variants WHERE product_id=? AND store_id=? ORDER BY size COLLATE NOCASE, color COLLATE NOCASE", [payload.productId, session.storeId]));
  router.secure("scanner:startPhone", "pos:use", emptyPayload, async ({ event }) => {
    return phoneScannerService.startPhoneScanner((scan) => {
      if (event?.sender && !event.sender.isDestroyed?.()) {
        event.sender.send("scanner:phoneScan", scan);
      }
    });
  });
  router.secure("scanner:stopPhone", "pos:use", emptyPayload, async () => phoneScannerService.stopPhoneScanner());
  router.secure("products:getRolls", "inventory:manage", (payload) => {
    assertExactKeys(payload, ["productId"]);
    return { productId: id(payload.productId, "productId") };
  }, ({ payload, session }) => db.all("SELECT id,roll_number,current_length,initial_length,unit FROM rolls WHERE product_id=? AND store_id=? AND status='active' ORDER BY created_at", [payload.productId, session.storeId]));
  router.secure("products:list", "inventory:manage", (payload) => {
    assertExactKeys(payload || {}, ["search", "brandId"]);
    return { search: readString(payload?.search || "", "search", { max: 160 }), brandId: payload?.brandId ? id(payload.brandId, "brandId") : null };
  }, async ({ payload, session }) => {
    let sql = "SELECT p.*, b.name AS brand, (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id AND pv.store_id = p.store_id) AS variant_count FROM products p LEFT JOIN brands b ON p.brand_id=b.id WHERE p.store_id=?";
    const params = [session.storeId];
    if (payload.brandId) { sql += " AND p.brand_id=?"; params.push(payload.brandId); }
    if (payload.search) { sql += " AND (p.name LIKE ? OR p.sku LIKE ?)"; params.push(`%${payload.search}%`, `%${payload.search}%`); }
    return db.all(`${sql} ORDER BY p.created_at DESC`, params);
  });
  router.secure("products:upsert", "inventory:manage", (payload) => {
    assertExactKeys(payload, ["product", "rolls", "variants"]);
    const product = validateProduct(payload.product);
    const rolls = readArray(payload.rolls || [], "rolls", { max: 500 }).map(validateRoll);
    const variants = payload.variants !== undefined ? readArray(payload.variants, "variants", { max: 100 }).map(validateVariant) : undefined;
    return { product, rolls, variants };
  }, async ({ payload, session }) => {
    const { product, rolls, variants } = payload;
    const effectiveStock = Array.isArray(variants) && variants.length > 0
      ? variants.reduce((sum, v) => sum + v.stock, 0)
      : product.stock;
    const productToSave = { ...product, stock: effectiveStock };
    const prior = await db.get("SELECT * FROM products WHERE id=? AND store_id=?", [product.id, session.storeId]);
    const ops = [{
      sql: `INSERT INTO products (id, store_id, name, description, sku, brand_id, category, price, wholesale_price, cost_price, image, stock, unit, meters_per_unit, hsn_code, tax_rate, track_stock, price_minor, wholesale_price_minor, cost_price_minor)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, sku=excluded.sku, brand_id=excluded.brand_id, category=excluded.category,
            price=excluded.price, wholesale_price=excluded.wholesale_price, cost_price=excluded.cost_price, image=excluded.image,
            stock=excluded.stock, unit=excluded.unit, meters_per_unit=excluded.meters_per_unit, hsn_code=excluded.hsn_code, tax_rate=excluded.tax_rate, track_stock=excluded.track_stock,
            price_minor=excluded.price_minor, wholesale_price_minor=excluded.wholesale_price_minor, cost_price_minor=excluded.cost_price_minor`,
      params: [productToSave.id, session.storeId, productToSave.name, productToSave.description, productToSave.sku, productToSave.brand_id, productToSave.category, productToSave.price, productToSave.wholesale_price, productToSave.cost_price, productToSave.image, productToSave.stock, productToSave.unit, productToSave.meters_per_unit, productToSave.hsn_code, productToSave.tax_rate, productToSave.track_stock, Math.round(productToSave.price * 100), Math.round(productToSave.wholesale_price * 100), Math.round(productToSave.cost_price * 100)],
    }, { sql: "DELETE FROM rolls WHERE product_id=? AND store_id=?", params: [productToSave.id, session.storeId] }];
    for (const roll of rolls) ops.push({ sql: "INSERT INTO rolls (id, store_id, product_id, roll_number, initial_length, current_length, unit) VALUES (?, ?, ?, ?, ?, ?, ?)", params: [roll.id, session.storeId, productToSave.id, roll.roll_number, roll.initial_length, roll.current_length, roll.unit] });
    if (variants !== undefined) {
      ops.push({ sql: "DELETE FROM product_variants WHERE product_id=? AND store_id=?", params: [productToSave.id, session.storeId] });
      for (const variant of variants) {
        ops.push({
          sql: "INSERT INTO product_variants (id, store_id, product_id, size, color, sku, price, price_minor, wholesale_price, wholesale_price_minor, cost_price, cost_price_minor, stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          params: [
            variant.id,
            session.storeId,
            productToSave.id,
            variant.size,
            variant.color,
            variant.sku,
            variant.price,
            Math.round(variant.price * 100),
            variant.wholesale_price,
            Math.round(variant.wholesale_price * 100),
            variant.cost_price,
            Math.round(variant.cost_price * 100),
            variant.stock,
          ],
        });
      }
    }
    await db.transaction(ops);
    await queueOperation(db, session.storeId, "PRODUCT_UPSERT", productToSave.id, productToSave, prior);
    return productToSave.id;
  });
  router.secure("products:delete", "product:delete", (payload) => { assertExactKeys(payload, ["id"]); return { id: id(payload.id) }; }, async ({ payload, session }) => {
    const prior = await db.get("SELECT * FROM products WHERE id=? AND store_id=?", [payload.id, session.storeId]);
    await db.transaction([
      { sql: "DELETE FROM inventory_logs WHERE product_id=? AND store_id=?", params: [payload.id, session.storeId] },
      { sql: "DELETE FROM products WHERE id=? AND store_id=?", params: [payload.id, session.storeId] },
    ]);
    await queueOperation(db, session.storeId, "PRODUCT_DELETE", payload.id, { id: payload.id }, prior);
    return { success: true };
  });
  router.secure("products:bulkImport", "inventory:manage", (payload) => {
    assertExactKeys(payload, ["products"]);
    return { products: readArray(payload.products, "products", { min: 1, max: 2_000 }).map((product) => {
      assertExactKeys(product, ["name", "sku", "brand", "category", "price", "wholesalePrice", "costPrice", "stock", "unit", "metersPerUnit", "description", "image", "trackStock"], "import product");
      return {
        name: readString(product.name, "product.name", { min: 1, max: 160 }), sku: optionalString(product.sku, "product.sku", 80), brand: optionalString(product.brand, "product.brand", 160),
        price: readNumber(product.price, "product.price", { min: 0 }), wholesalePrice: readNumber(product.wholesalePrice, "product.wholesalePrice", { min: 0 }), costPrice: readNumber(product.costPrice, "product.costPrice", { min: 0 }),
        stock: readNumber(product.stock, "product.stock", { min: 0 }), unit: readString(product.unit || "item", "product.unit", { min: 1, max: 64 }), metersPerUnit: readNumber(product.metersPerUnit || 1, "product.metersPerUnit", { min: 0.000001 }), description: optionalString(product.description, "product.description", 2_000), image: optionalString(product.image, "product.image", 2_000), category: optionalString(product.category, "product.category", 120),
        trackStock: readBoolean(product.trackStock ?? true, "product.trackStock"),
      };
    }) };
  }, async ({ payload, session }) => {
    for (const input of payload.products) {
      let brandId = null;
      if (input.brand) {
        let brand = await db.get("SELECT id FROM brands WHERE name=? AND store_id=?", [input.brand, session.storeId]);
        if (!brand) { brand = { id: crypto.randomUUID() }; await db.run("INSERT INTO brands (id, store_id, name) VALUES (?, ?, ?)", [brand.id, session.storeId, input.brand]); }
        brandId = brand.id;
      }
      const productId = crypto.randomUUID();
      await db.transaction([
        { sql: "INSERT INTO products (id, store_id, name, sku, brand_id, category, price, wholesale_price, cost_price, stock, unit, meters_per_unit, description, image, track_stock, price_minor,wholesale_price_minor,cost_price_minor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", params: [productId, session.storeId, input.name, input.sku || `SKU-${productId.slice(0, 8).toUpperCase()}`, brandId, input.category, input.price, input.wholesalePrice, input.costPrice, input.stock, input.unit, input.metersPerUnit, input.description, input.image, input.trackStock ? 1 : 0, Math.round(input.price * 100), Math.round(input.wholesalePrice * 100), Math.round(input.costPrice * 100)] },
        ...(input.stock > 0 ? [{ sql: "INSERT INTO inventory_logs (id, store_id, product_id, action_type, quantity, previous_stock, current_stock, reason, staff_id) VALUES (?, ?, ?, 'adjustment', ?, 0, ?, 'Bulk Import', ?)", params: [crypto.randomUUID(), session.storeId, productId, input.stock, input.stock, session.id] }] : []),
      ]);
      await queueOperation(db, session.storeId, "PRODUCT_UPSERT", productId, { ...input, id: productId, brand_id: brandId });
    }
    return { success: true, imported: payload.products.length };
  });

  router.secure("customers:search", "customers:manage", (payload) => { assertExactKeys(payload, ["search"]); return { search: readString(payload.search || "", "search", { max: 160 }) }; }, ({ payload, session }) => db.all(`SELECT c.*, COUNT(o.id) AS orderCount, COALESCE(SUM(o.total),0) AS totalSpent FROM customers c LEFT JOIN orders o ON o.customer_id=c.id WHERE (c.name LIKE ? OR c.phone LIKE ?) AND c.store_id=? GROUP BY c.id ORDER BY c.name`, [`%${payload.search}%`, `%${payload.search}%`, session.storeId]));
  router.secure("customers:getOrders", "customers:manage", (payload) => { assertExactKeys(payload, ["customerId"]); return { customerId: id(payload.customerId, "customerId") }; }, ({ payload, session }) => db.all(`SELECT o.id,o.total,o.status,o.payment_method,o.created_at,GROUP_CONCAT(oi.name || ' x' || oi.quantity, ', ') AS items_summary FROM orders o LEFT JOIN order_items oi ON oi.order_id=o.id WHERE o.customer_id=? AND o.store_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 20`, [payload.customerId, session.storeId]));
  router.secure("customers:create", "customers:manage", (payload) => { assertExactKeys(payload, ["customer"]); return validateCustomer(payload.customer); }, async ({ payload, session }) => {
    await db.run("INSERT INTO customers (id, store_id, name, phone, email, address) VALUES (?, ?, ?, ?, ?, ?)", [payload.id, session.storeId, payload.name, payload.phone, payload.email, payload.address]);
    await queueOperation(db, session.storeId, "CUSTOMER_CREATE", payload.id, payload); return payload.id;
  });
  router.secure("customers:update", "customers:manage", (payload) => { assertExactKeys(payload, ["id", "customer"]); return { id: id(payload.id), customer: validateCustomer({ ...payload.customer, id: payload.id }) }; }, async ({ payload, session }) => {
    const prior = await db.get("SELECT * FROM customers WHERE id=? AND store_id=?", [payload.id, session.storeId]);
    await db.run("UPDATE customers SET name=?,phone=?,email=?,address=? WHERE id=? AND store_id=?", [payload.customer.name, payload.customer.phone, payload.customer.email, payload.customer.address, payload.id, session.storeId]);
    await queueOperation(db, session.storeId, "CUSTOMER_UPDATE", payload.id, payload.customer, prior); return { success: true };
  });
  router.secure("customers:delete", "customers:manage", (payload) => { assertExactKeys(payload, ["id"]); return { id: id(payload.id) }; }, async ({ payload, session }) => {
    const prior = await db.get("SELECT * FROM customers WHERE id=? AND store_id=?", [payload.id, session.storeId]);
    await db.run("DELETE FROM customers WHERE id=? AND store_id=?", [payload.id, session.storeId]); await queueOperation(db, session.storeId, "CUSTOMER_DELETE", payload.id, { id: payload.id }, prior); return { success: true };
  });

  router.secure("brands:list", "inventory:manage", emptyPayload, ({ session }) => db.all("SELECT * FROM brands WHERE store_id=? ORDER BY name", [session.storeId]));
  router.secure("brands:listWithCounts", "inventory:manage", emptyPayload, ({ session }) => db.all("SELECT b.id,b.name,COUNT(p.id) AS productCount FROM brands b LEFT JOIN products p ON b.id=p.brand_id AND p.store_id=b.store_id WHERE b.store_id=? GROUP BY b.id,b.name ORDER BY b.name", [session.storeId]));
  router.secure("brands:create", "inventory:manage", (payload) => { assertExactKeys(payload, ["name", "description"]); return { name: readString(payload.name, "name", { min: 1, max: 160 }), description: optionalString(payload.description, "description") }; }, async ({ payload, session }) => {
    const brandId = crypto.randomUUID(); await db.run("INSERT INTO brands (id,store_id,name,description) VALUES (?,?,?,?)", [brandId, session.storeId, payload.name, payload.description]); await queueOperation(db, session.storeId, "BRAND_UPSERT", brandId, { id: brandId, ...payload }); return brandId;
  });
  router.secure("brands:update", "inventory:manage", (payload) => { assertExactKeys(payload, ["id", "name", "description"]); return { id: id(payload.id), name: readString(payload.name, "name", { min: 1, max: 160 }), description: optionalString(payload.description, "description") }; }, async ({ payload, session }) => {
    const prior = await db.get("SELECT * FROM brands WHERE id=? AND store_id=?", [payload.id, session.storeId]); await db.run("UPDATE brands SET name=?,description=? WHERE id=? AND store_id=?", [payload.name, payload.description, payload.id, session.storeId]); await queueOperation(db, session.storeId, "BRAND_UPSERT", payload.id, payload, prior); return { success: true };
  });
  router.secure("brands:delete", "product:delete", (payload) => { assertExactKeys(payload, ["id"]); return { id: id(payload.id) }; }, async ({ payload, session }) => {
    const prior = await db.get("SELECT * FROM brands WHERE id=? AND store_id=?", [payload.id, session.storeId]); await db.run("DELETE FROM brands WHERE id=? AND store_id=?", [payload.id, session.storeId]); await queueOperation(db, session.storeId, "BRAND_DELETE", payload.id, { id: payload.id }, prior); return { success: true };
  });

  router.secure("orders:list", "sales:view", (payload) => {
    assertExactKeys(payload || {}, ["search", "status", "startDate", "endDate", "limit", "offset"]);
    const dates = validateDateRange({ startDate: payload?.startDate, endDate: payload?.endDate });
    return { search: readString(payload?.search || "", "search", { max: 160 }), status: readEnum(payload?.status || "all", "status", ORDER_STATUSES), ...dates, limit: readNumber(payload?.limit ?? 50, "limit", { integer: true, min: 1, max: 200 }), offset: readNumber(payload?.offset ?? 0, "offset", { integer: true, min: 0, max: 1_000_000 }) };
  }, async ({ payload, session }) => {
    let sql = "SELECT o.*, s.name AS staffName, COUNT(oi.id) AS itemCount FROM orders o LEFT JOIN staff s ON o.staff_id=s.id LEFT JOIN order_items oi ON o.id=oi.order_id WHERE o.store_id=?"; const params = [session.storeId];
    if (payload.search) { sql += " AND (o.id LIKE ? OR o.customer_name LIKE ? OR s.name LIKE ? OR o.payment_method LIKE ?)"; params.push(`%${payload.search}%`, `%${payload.search}%`, `%${payload.search}%`, `%${payload.search}%`); }
    if (payload.status !== "all") { sql += " AND o.status=?"; params.push(payload.status); }
    if (payload.startDate) { sql += " AND o.created_at BETWEEN ? AND ?"; params.push(payload.startDate, payload.endDate); }
    params.push(payload.limit, payload.offset); return db.all(`${sql} GROUP BY o.id ORDER BY o.created_at DESC LIMIT ? OFFSET ?`, params);
  });
  router.secure("orders:getDetails", "sales:view", (payload) => { assertExactKeys(payload, ["orderId"]); return { orderId: id(payload.orderId, "orderId") }; }, async ({ payload, session }) => {
    const order = await db.get(
      `SELECT o.id, o.customer_id AS customerId, o.customer_name AS customerName, o.staff_id AS staffId,
              COALESCE(s.name, 'Unassigned') AS staffName, s.role AS staffRole,
              o.total, o.status, o.created_at AS createdAt, o.subtotal, o.discount, o.tax,
              o.payment_method AS paymentMethod, o.store_credit_used AS storeCreditUsed,
              o.credit_balance_due AS creditBalanceDue, o.shift_id AS shiftId,
              sh.status AS shiftStatus, sh.opened_at AS shiftOpenedAt,
              o.original_order_id AS originalOrderId, o.returned_items_json AS returnedItemsJson
       FROM orders o
       LEFT JOIN staff s ON o.staff_id=s.id
       LEFT JOIN shifts sh ON o.shift_id=sh.id
       WHERE o.id=? AND o.store_id=?`,
      [payload.orderId, session.storeId],
    );
    if (!order) return null;
    const items = await db.all("SELECT oi.id,oi.product_id AS productId,oi.variant_id AS variantId,oi.variant_label AS variantLabel,oi.is_custom AS isCustom,COALESCE(oi.name,p.name,'Unknown Item') AS name,oi.price,COALESCE(NULLIF(oi.cost_price,0),p.cost_price,0) AS costPrice,oi.quantity,oi.discount_amount AS discountAmount,oi.tax_rate AS taxRate,oi.tax_amount AS taxAmount,oi.total,oi.unit,oi.price_type AS priceType,p.sku FROM order_items oi LEFT JOIN products p ON oi.product_id=p.id WHERE oi.order_id=? AND oi.store_id=?", [payload.orderId, session.storeId]);
    const payments = await db.all("SELECT id,method,amount,reference,created_at AS createdAt FROM order_payments WHERE order_id=? AND store_id=? ORDER BY created_at ASC", [payload.orderId, session.storeId]);
    const creditLogs = await db.all("SELECT id,source_type AS sourceType,amount,balance_after AS balanceAfter,note,created_at AS createdAt FROM customer_credit_logs WHERE order_id=? AND store_id=? ORDER BY created_at ASC", [payload.orderId, session.storeId]);
    const shiftPayouts = order.shiftId
      ? await db.all("SELECT e.id,e.type,e.amount,e.reason,e.created_at AS createdAt,COALESCE(s.name,'Staff') AS staffName FROM cash_drawer_events e LEFT JOIN staff s ON e.staff_id=s.id WHERE e.shift_id=? AND e.store_id=? ORDER BY e.created_at ASC", [order.shiftId, session.storeId])
      : [];
    let returnedItems; try { returnedItems = order.returnedItemsJson ? JSON.parse(order.returnedItemsJson) : undefined; } catch { returnedItems = undefined; }
    return { ...order, items, payments, creditLogs, shiftPayouts, returnedItems };
  });
  router.secure("orders:getReturns", "sales:view", (payload) => { assertExactKeys(payload, ["orderId"]); return { orderId: id(payload.orderId, "orderId") }; }, ({ payload, session }) => db.all("SELECT * FROM returns WHERE order_id=? AND store_id=? ORDER BY created_at DESC", [payload.orderId, session.storeId]));
  router.secure("orders:create", "pos:use", (payload) => {
    assertExactKeys(payload, ["requestId", "orderId", "customerId", "customerName", "paymentMethod", "payments", "discountType", "discountValue", "taxEnabled", "storeCreditUsed", "items", "overridePin"]);
    return {
      requestId: id(payload.requestId, "requestId"), orderId: id(payload.orderId, "orderId"), customerId: payload.customerId ? id(payload.customerId, "customerId") : null, customerName: optionalString(payload.customerName, "customerName", 160),
      paymentMethod: readEnum(payload.paymentMethod || "cash", "paymentMethod", ["cash", "card", "bank", "credit", "mixed", "upi"]),
      ...(payload.payments !== undefined ? { payments: readArray(payload.payments, "payments", { min: 1, max: 10 }).map(validateOrderPayment) } : {}),
      discountType: readEnum(payload.discountType || "fixed", "discountType", ["fixed", "percent"]), discountValue: readNumber(payload.discountValue ?? 0, "discountValue", { min: 0, max: 1_000_000_000 }),
      taxEnabled: readBoolean(payload.taxEnabled ?? false, "taxEnabled"), storeCreditUsed: readNumber(payload.storeCreditUsed ?? 0, "storeCreditUsed", { min: 0 }), items: readArray(payload.items, "items", { min: 1, max: 500 }).map(validateOrderItem),
      overridePin: payload.overridePin ? validatePin(payload.overridePin, "overridePin") : null,
    };
  }, async ({ payload, session }) => {
    const { overridePin, ...orderPayload } = payload;
    const estimate = await estimateOrderDiscount(session.storeId, orderPayload);
    const { approver } = await authorizeWithOverride({ session, overridePin, check: (rules) => permissionService.checkDiscount(rules, estimate) });
    const result = await createOrder(db, { ...orderPayload, storeId: session.storeId, staffId: session.id });
    await auditOverride(session, approver, "discount", "order", orderPayload.orderId, estimate);
    return result;
  });

  router.secure("shifts:getActive", "pos:use", emptyPayload, ({ session }) => shiftService.getActiveShift(db, session.storeId));
  router.secure("shifts:open", "pos:use", (payload) => {
    assertExactKeys(payload, ["openingCash", "notes"]);
    return { openingCash: readNumber(Number(payload.openingCash ?? 0), "openingCash", { min: 0, max: 1_000_000_000 }), notes: optionalString(payload.notes, "notes", 500) };
  }, ({ payload, session }) => shiftService.openShift(db, { storeId: session.storeId, staffId: session.id, ...payload }));
  router.secure("shifts:addDrawerEvent", "pos:use", (payload) => {
    assertExactKeys(payload, ["shiftId", "type", "amount", "reason", "overridePin"]);
    return {
      shiftId: id(payload.shiftId, "shiftId"),
      type: readEnum(payload.type, "type", ["cash_in", "paid_out"]),
      amount: readNumber(Number(payload.amount), "amount", { min: 0.01, max: 1_000_000_000 }),
      reason: optionalString(payload.reason, "reason", 300),
      overridePin: payload.overridePin ? validatePin(payload.overridePin, "overridePin") : null,
    };
  }, async ({ payload, session }) => {
    const { overridePin, ...eventPayload } = payload;
    const { approver } = await authorizeWithOverride({ session, overridePin, check: (rules) => permissionService.checkDrawer(rules) });
    const result = await shiftService.addDrawerEvent(db, { storeId: session.storeId, staffId: session.id, ...eventPayload });
    await auditOverride(session, approver, "drawer", "shift", eventPayload.shiftId, { type: eventPayload.type, amount: eventPayload.amount });
    return result;
  });
  router.secure("shifts:getSummary", "pos:use", (payload) => {
    assertExactKeys(payload, ["shiftId"]);
    return { shiftId: id(payload.shiftId, "shiftId") };
  }, ({ payload, session }) => shiftService.getShiftSummary(db, { storeId: session.storeId, shiftId: payload.shiftId }));
  router.secure("shifts:close", "pos:use", (payload) => {
    assertExactKeys(payload, ["shiftId", "countedCash", "notes"]);
    return {
      shiftId: id(payload.shiftId, "shiftId"),
      countedCash: readNumber(Number(payload.countedCash ?? 0), "countedCash", { min: 0, max: 1_000_000_000 }),
      notes: optionalString(payload.notes, "notes", 500),
    };
  }, ({ payload, session }) => shiftService.closeShift(db, { storeId: session.storeId, staffId: session.id, ...payload }));
  router.secure("shifts:list", "reports:view", (payload) => {
    const dates = validateDateRange(payload || {}, ["limit"]);
    return { ...dates, limit: readNumber(payload?.limit ?? 50, "limit", { integer: true, min: 1, max: 200 }) };
  }, ({ payload, session }) => shiftService.listShifts(db, { storeId: session.storeId, ...payload }));
  router.secure("returns:create", "returns:process", (payload) => {
    assertExactKeys(payload, ["requestId", "returnId", "orderId", "balanceOutcome", "items", "overridePin"]);
    return { requestId: id(payload.requestId, "requestId"), returnId: id(payload.returnId, "returnId"), orderId: id(payload.orderId, "orderId"), balanceOutcome: readEnum(payload.balanceOutcome || "cash_refund", "balanceOutcome", ["cash_refund", "store_credit"]), items: readArray(payload.items, "items", { min: 1, max: 500 }).map(validateOrderItem), overridePin: payload.overridePin ? validatePin(payload.overridePin, "overridePin") : null };
  }, async ({ payload, session }) => {
    const { overridePin, ...returnPayload } = payload;
    const amountMinor = await estimateReturnValueMinor(session.storeId, returnPayload.orderId, returnPayload.items);
    const { approver } = await authorizeWithOverride({ session, overridePin, check: (rules) => permissionService.checkRefund(rules, { amountMinor }) });
    const result = await recordReturn(db, { ...returnPayload, storeId: session.storeId, staffId: session.id });
    await auditOverride(session, approver, "refund", "return", returnPayload.returnId, { amountMinor, orderId: returnPayload.orderId });
    return result;
  });
  router.secure("exchanges:finalize", "returns:process", (payload) => {
    assertExactKeys(payload, ["requestId", "returnId", "replacementOrderId", "originalOrderId", "returnedItems", "replacementItems", "paymentMethod", "balanceOutcome", "discountType", "discountValue", "taxEnabled", "overridePin"]);
    return { requestId: id(payload.requestId, "requestId"), returnId: id(payload.returnId, "returnId"), replacementOrderId: id(payload.replacementOrderId, "replacementOrderId"), originalOrderId: id(payload.originalOrderId, "originalOrderId"), returnedItems: readArray(payload.returnedItems, "returnedItems", { min: 1, max: 500 }).map(validateOrderItem), replacementItems: readArray(payload.replacementItems, "replacementItems", { min: 1, max: 500 }).map(validateOrderItem), paymentMethod: readEnum(payload.paymentMethod || "cash", "paymentMethod", ["cash", "card", "bank", "credit", "mixed", "upi", "exchange"]), balanceOutcome: readEnum(payload.balanceOutcome || "none", "balanceOutcome", ["none", "cash_refund", "store_credit", "extra_paid"]), discountType: readEnum(payload.discountType || "fixed", "discountType", ["fixed", "percent"]), discountValue: readNumber(payload.discountValue ?? 0, "discountValue", { min: 0, max: 1_000_000_000 }), taxEnabled: readBoolean(payload.taxEnabled ?? false, "taxEnabled"), overridePin: payload.overridePin ? validatePin(payload.overridePin, "overridePin") : null };
  }, async ({ payload, session }) => {
    const { overridePin, ...exchangePayload } = payload;
    const amountMinor = await estimateReturnValueMinor(session.storeId, exchangePayload.originalOrderId, exchangePayload.returnedItems);
    const { approver } = await authorizeWithOverride({ session, overridePin, check: (rules) => permissionService.checkRefund(rules, { amountMinor }) });
    const result = await finalizeExchange(db, { ...exchangePayload, storeId: session.storeId, staffId: session.id });
    await auditOverride(session, approver, "refund", "return", exchangePayload.returnId, { amountMinor, orderId: exchangePayload.originalOrderId });
    return result;
  });

  router.secure("inventory:adjustStock", "inventory:manage", (payload) => { assertExactKeys(payload, ["productId", "adjustment", "reason", "overridePin"]); return { productId: id(payload.productId, "productId"), adjustment: readNumber(payload.adjustment, "adjustment", { min: -1_000_000, max: 1_000_000 }), reason: optionalString(payload.reason, "reason", 500), overridePin: payload.overridePin ? validatePin(payload.overridePin, "overridePin") : null }; }, async ({ payload, session }) => {
    const { approver } = await authorizeWithOverride({ session, overridePin: payload.overridePin, check: (rules) => permissionService.checkBoolean(rules, "canAdjustStock", "stock_adjust") });
    const product = await db.get("SELECT stock FROM products WHERE id=? AND store_id=?", [payload.productId, session.storeId]); if (!product) throw new Error("Product not found");
    const previousStock = Number(product.stock || 0); const newStock = Math.max(0, previousStock + payload.adjustment); const logId = crypto.randomUUID();
    await db.transaction([{ sql: "UPDATE products SET stock=? WHERE id=? AND store_id=?", params: [newStock, payload.productId, session.storeId] }, { sql: "INSERT INTO inventory_logs (id,store_id,product_id,action_type,quantity,previous_stock,current_stock,reason,staff_id) VALUES (?,?,?,?,?,?,?,?,?)", params: [logId, session.storeId, payload.productId, payload.adjustment >= 0 ? "STOCK_IN" : "STOCK_OUT", Math.abs(payload.adjustment), previousStock, newStock, payload.reason, session.id] }]);
    await auditOverride(session, approver, "stock_adjust", "product", payload.productId, { adjustment: payload.adjustment });
    await queueOperation(db, session.storeId, "INVENTORY_ADJUST", logId, { id: logId, product_id: payload.productId, action_type: payload.adjustment >= 0 ? "STOCK_IN" : "STOCK_OUT", quantity: Math.abs(payload.adjustment), previous_stock: previousStock, current_stock: newStock, reason: payload.reason, staff_id: session.id }); return { success: true, previousStock, newStock, logId };
  });

  router.secure("reports:getDashboardStats", "reports:view", validateDateRange, async ({ payload, session }) => {
    const filter = payload.startDate ? "AND created_at BETWEEN ? AND ?" : "";
    const oFilter = payload.startDate ? "AND o.created_at BETWEEN ? AND ?" : "";
    const params = payload.startDate ? [payload.startDate, payload.endDate] : [];
    const [revenue, cogsRow, returnRows, orders, products, customers, prodCosts] = await Promise.all([
      db.get(`SELECT COALESCE(SUM(total),0) total, COALESCE(SUM(tax),0) totalTax FROM orders WHERE store_id=? ${filter}`, [session.storeId, ...params]),
      db.get(`SELECT COALESCE(SUM(oi.quantity * COALESCE(NULLIF(oi.cost_price,0), p.cost_price, 0)),0) grossCost FROM order_items oi JOIN orders o ON oi.order_id=o.id LEFT JOIN products p ON oi.product_id=p.id WHERE o.store_id=? ${oFilter}`, [session.storeId, ...params]),
      db.all(`SELECT items_json, return_value, remaining_balance, replacement_order_id FROM returns WHERE store_id=? AND status='completed' ${filter}`, [session.storeId, ...params]),
      db.get(`SELECT COUNT(*) count FROM orders WHERE store_id=? ${filter}`, [session.storeId, ...params]),
      db.get("SELECT COUNT(*) count FROM products WHERE store_id=?", [session.storeId]),
      db.get("SELECT COUNT(*) count FROM customers WHERE store_id=?", [session.storeId]),
      db.all("SELECT id, COALESCE(cost_price,0) costPrice FROM products WHERE store_id=?", [session.storeId]),
    ]);
    const costByProd = new Map(prodCosts.map((p) => [p.id, Number(p.costPrice || 0)]));
    let totalRefunded = 0;
    let returnedCost = 0;
    for (const r of returnRows) {
      totalRefunded += Number(r.replacement_order_id ? r.remaining_balance || 0 : r.return_value || 0);
      try {
        for (const item of JSON.parse(r.items_json || "[]")) {
          const unitCost = costByProd.get(item.productId || item.product_id) || 0;
          returnedCost += unitCost * Number(item.quantity || 0);
        }
      } catch { /* ignore malformed return JSON */ }
    }
    const netRevenue = Math.max(0, Number(revenue?.total || 0) - totalRefunded);
    const totalCost = Math.max(0, Math.round((Number(cogsRow?.grossCost || 0) - returnedCost) * 100) / 100);
    const netProfit = Math.round((netRevenue - Number(revenue?.totalTax || 0) - totalCost) * 100) / 100;
    const profitMargin = netRevenue > 0 ? Math.round((netProfit / netRevenue) * 1000) / 10 : 0;
    return {
      totalRevenue: netRevenue,
      totalCost,
      netProfit,
      profitMargin,
      totalOrders: orders?.count || 0,
      activeProducts: products?.count || 0,
      totalCustomers: customers?.count || 0,
    };
  });
  router.secure("reports:getSalesTrend", "reports:view", validateDateRange, async ({ payload, session }) => {
    const filter = payload.startDate ? "AND created_at BETWEEN ? AND ?" : "";
    const params = payload.startDate ? [payload.startDate, payload.endDate] : [];
    const [salesRows, refundRows] = await Promise.all([
      db.all(`SELECT strftime('%Y-%m-%d',created_at) date, COALESCE(SUM(total),0) sales, COUNT(id) orders FROM orders WHERE store_id=? ${filter} GROUP BY date ORDER BY date`, [session.storeId, ...params]),
      db.all(`SELECT strftime('%Y-%m-%d',created_at) date, COALESCE(SUM(CASE WHEN replacement_order_id IS NULL THEN return_value ELSE remaining_balance END),0) refunded FROM returns WHERE store_id=? AND status='completed' ${filter} GROUP BY date`, [session.storeId, ...params]),
    ]);
    const refundsByDate = new Map(refundRows.map((r) => [r.date, Number(r.refunded || 0)]));
    return salesRows.map((r) => ({
      date: r.date,
      sales: Math.max(0, Number(r.sales || 0) - (refundsByDate.get(r.date) || 0)),
      orders: r.orders,
    }));
  });
  router.secure("reports:getSalesByBrand", "reports:view", validateDateRange, async ({ payload, session }) => {
    const filter = payload.startDate ? "AND o.created_at BETWEEN ? AND ?" : "";
    const rFilter = payload.startDate ? "AND created_at BETWEEN ? AND ?" : "";
    const params = payload.startDate ? [payload.startDate, payload.endDate] : [];
    const [brandRows, returnRows, productBrands] = await Promise.all([
      db.all(`SELECT COALESCE(b.name,'Unbranded') brandName, COUNT(DISTINCT o.id) orderCount, COALESCE(SUM(oi.total),0) revenue, COALESCE(SUM(oi.quantity * COALESCE(NULLIF(oi.cost_price,0), p.cost_price, 0)),0) cost FROM order_items oi JOIN orders o ON oi.order_id=o.id LEFT JOIN products p ON oi.product_id=p.id LEFT JOIN brands b ON p.brand_id=b.id WHERE o.store_id=? ${filter} GROUP BY b.id,b.name ORDER BY revenue DESC`, [session.storeId, ...params]),
      db.all(`SELECT items_json FROM returns WHERE store_id=? AND status='completed' ${rFilter}`, [session.storeId, ...params]),
      db.all(`SELECT p.id, COALESCE(b.name,'Unbranded') brandName, COALESCE(p.cost_price,0) costPrice FROM products p LEFT JOIN brands b ON p.brand_id=b.id WHERE p.store_id=?`, [session.storeId]),
    ]);
    const infoByProductId = new Map(productBrands.map((p) => [p.id, { brandName: p.brandName, costPrice: Number(p.costPrice || 0) }]));
    const returnedByBrand = new Map();
    for (const row of returnRows) {
      try {
        for (const item of JSON.parse(row.items_json || "[]")) {
          const info = infoByProductId.get(item.productId || item.product_id) || { brandName: "Unbranded", costPrice: 0 };
          const qty = Number(item.quantity || 0);
          const val = Number(item.total ?? (Number(item.price || 0) * qty));
          const prev = returnedByBrand.get(info.brandName) || { rev: 0, cost: 0 };
          returnedByBrand.set(info.brandName, { rev: prev.rev + val, cost: prev.cost + info.costPrice * qty });
        }
      } catch { /* ignore malformed return JSON */ }
    }
    return brandRows
      .map((r) => {
        const ret = returnedByBrand.get(r.brandName) || { rev: 0, cost: 0 };
        const revenue = Math.max(0, Math.round((Number(r.revenue || 0) - ret.rev) * 100) / 100);
        const cost = Math.max(0, Math.round((Number(r.cost || 0) - ret.cost) * 100) / 100);
        return { ...r, revenue, cost, profit: Math.round((revenue - cost) * 100) / 100 };
      })
      .sort((a, b) => b.revenue - a.revenue);
  });
  router.secure("reports:getTopProducts", "reports:view", (payload) => { const dates = validateDateRange(payload || {}, ["limit"]); return { ...dates, limit: readNumber(payload?.limit ?? 10, "limit", { integer: true, min: 1, max: 100 }) }; }, async ({ payload, session }) => {
    const filter = payload.startDate ? "AND o.created_at BETWEEN ? AND ?" : "";
    const rFilter = payload.startDate ? "AND created_at BETWEEN ? AND ?" : "";
    const params = payload.startDate ? [payload.startDate, payload.endDate] : [];
    const [rows, returnRows, prodCosts] = await Promise.all([
      db.all(`SELECT oi.product_id productId, oi.name productName, SUM(oi.quantity) totalSold, SUM(oi.total) revenue, COALESCE(SUM(oi.quantity * COALESCE(NULLIF(oi.cost_price,0), p.cost_price, 0)),0) cost FROM order_items oi JOIN orders o ON oi.order_id=o.id LEFT JOIN products p ON oi.product_id=p.id WHERE o.store_id=? ${filter} GROUP BY oi.product_id,oi.name`, [session.storeId, ...params]),
      db.all(`SELECT items_json FROM returns WHERE store_id=? AND status='completed' ${rFilter}`, [session.storeId, ...params]),
      db.all(`SELECT id, COALESCE(cost_price,0) costPrice FROM products WHERE store_id=?`, [session.storeId]),
    ]);
    const costByProd = new Map(prodCosts.map((p) => [p.id, Number(p.costPrice || 0)]));
    const returnedByProduct = new Map();
    for (const row of returnRows) {
      try {
        for (const item of JSON.parse(row.items_json || "[]")) {
          const pid = item.productId || item.product_id;
          const key = pid || `name:${item.name}`;
          const prev = returnedByProduct.get(key) || { qty: 0, rev: 0, cost: 0 };
          const qty = Number(item.quantity || 0);
          const rev = Number(item.total ?? (Number(item.price || 0) * qty));
          const cost = (pid ? costByProd.get(pid) || 0 : 0) * qty;
          returnedByProduct.set(key, { qty: prev.qty + qty, rev: prev.rev + rev, cost: prev.cost + cost });
        }
      } catch { /* ignore malformed return JSON */ }
    }
    return rows
      .map((r) => {
        const ret = returnedByProduct.get(r.productId || `name:${r.productName}`) || { qty: 0, rev: 0, cost: 0 };
        const revenue = Math.max(0, Math.round((Number(r.revenue || 0) - ret.rev) * 100) / 100);
        const cost = Math.max(0, Math.round((Number(r.cost || 0) - ret.cost) * 100) / 100);
        return {
          productName: r.productName,
          totalSold: Math.max(0, Number(r.totalSold || 0) - ret.qty),
          revenue,
          cost,
          profit: Math.round((revenue - cost) * 100) / 100,
        };
      })
      .sort((a, b) => b.totalSold - a.totalSold)
      .slice(0, payload.limit);
  });
  router.secure("reports:getSalesSummary", "reports:view", validateDateRange, async ({ payload, session }) => {
    const filter = payload.startDate ? "AND created_at BETWEEN ? AND ?" : "";
    const oFilter = payload.startDate ? "AND o.created_at BETWEEN ? AND ?" : "";
    const params = payload.startDate ? [payload.startDate, payload.endDate] : [];
    const [base, cogsRow, returnRows, prodCosts, split, legacy] = await Promise.all([
      db.get(`SELECT COALESCE(SUM(total),0) totalRevenue,COUNT(*) totalOrders,COALESCE(SUM(discount),0) totalDiscount,COALESCE(SUM(tax),0) totalTax FROM orders WHERE store_id=? ${filter}`, [session.storeId, ...params]),
      db.get(`SELECT COALESCE(SUM(oi.quantity * COALESCE(NULLIF(oi.cost_price,0), p.cost_price, 0)),0) grossCost FROM order_items oi JOIN orders o ON oi.order_id=o.id LEFT JOIN products p ON oi.product_id=p.id WHERE o.store_id=? ${oFilter}`, [session.storeId, ...params]),
      db.all(`SELECT items_json, return_value, remaining_balance, replacement_order_id, balance_outcome FROM returns WHERE store_id=? AND status='completed' ${filter}`, [session.storeId, ...params]),
      db.all(`SELECT id, COALESCE(cost_price,0) costPrice FROM products WHERE store_id=?`, [session.storeId]),
      db.get(
        `SELECT COALESCE(SUM(CASE WHEN op.method='cash' THEN op.amount ELSE 0 END),0) cashSales,
                COALESCE(SUM(CASE WHEN op.method='card' THEN op.amount ELSE 0 END),0) cardSales,
                COALESCE(SUM(CASE WHEN op.method='bank' THEN op.amount ELSE 0 END),0) bankSales
         FROM order_payments op JOIN orders o ON op.order_id=o.id WHERE o.store_id=? ${oFilter}`,
        [session.storeId, ...params],
      ),
      db.get(
        `SELECT COALESCE(SUM(CASE WHEN o.payment_method='cash' THEN o.total ELSE 0 END),0) cashSales,
                COALESCE(SUM(CASE WHEN o.payment_method='card' THEN o.total ELSE 0 END),0) cardSales,
                COALESCE(SUM(CASE WHEN o.payment_method='bank' THEN o.total ELSE 0 END),0) bankSales
         FROM orders o WHERE o.store_id=? ${oFilter} AND NOT EXISTS (SELECT 1 FROM order_payments op WHERE op.order_id=o.id)`,
        [session.storeId, ...params],
      ),
    ]);
    const costByProd = new Map(prodCosts.map((p) => [p.id, Number(p.costPrice || 0)]));
    let totalRefunded = 0;
    let cashRefunded = 0;
    let returnedCost = 0;
    for (const r of returnRows) {
      const refundedAmt = Number(r.replacement_order_id ? r.remaining_balance || 0 : r.return_value || 0);
      totalRefunded += refundedAmt;
      if (r.balance_outcome === "cash_refund") cashRefunded += refundedAmt;
      try {
        for (const item of JSON.parse(r.items_json || "[]")) {
          returnedCost += (costByProd.get(item.productId || item.product_id) || 0) * Number(item.quantity || 0);
        }
      } catch { /* ignore malformed return JSON */ }
    }
    const totalOrders = Number(base?.totalOrders || 0);
    const totalTax = Number(base?.totalTax || 0);
    const netRevenue = Math.max(0, Number(base?.totalRevenue || 0) - totalRefunded);
    const totalCost = Math.max(0, Math.round((Number(cogsRow?.grossCost || 0) - returnedCost) * 100) / 100);
    const netProfit = Math.round((netRevenue - totalTax - totalCost) * 100) / 100;
    const profitMargin = netRevenue > 0 ? Math.round((netProfit / netRevenue) * 1000) / 10 : 0;
    return {
      totalRevenue: netRevenue,
      totalCost,
      netProfit,
      profitMargin,
      totalOrders,
      totalDiscount: Number(base?.totalDiscount || 0),
      totalTax,
      totalRefunded,
      avgOrderValue: totalOrders > 0 ? netRevenue / totalOrders : 0,
      cashSales: Math.max(0, Number(split?.cashSales || 0) + Number(legacy?.cashSales || 0) - cashRefunded),
      cardSales: Number(split?.cardSales || 0) + Number(legacy?.cardSales || 0),
      bankSales: Number(split?.bankSales || 0) + Number(legacy?.bankSales || 0),
    };
  });
  router.secure("reports:getStaffSales", "reports:view", validateDateRange, async ({ payload, session }) => {
    const filter = payload.startDate ? "AND o.created_at BETWEEN ? AND ?" : "";
    const params = payload.startDate ? [payload.startDate, payload.endDate] : [];
    const rows = await db.all(
      `SELECT COALESCE(o.staff_id,'unknown') staffId,
              COALESCE(s.name,'Unknown') staffName,
              COUNT(o.id) orderCount,
              COALESCE(SUM(o.total),0) - COALESCE(SUM((SELECT SUM(CASE WHEN r.replacement_order_id IS NULL THEN r.return_value ELSE r.remaining_balance END) FROM returns r WHERE r.order_id=o.id AND r.store_id=o.store_id AND r.status='completed')),0) revenue
       FROM orders o
       LEFT JOIN staff s ON o.staff_id=s.id
       WHERE o.store_id=? ${filter}
       GROUP BY o.staff_id,s.name
       ORDER BY revenue DESC`,
      [session.storeId, ...params],
    );
    return rows.map((r) => ({ ...r, revenue: Math.max(0, Number(r.revenue || 0)) }));
  });
  router.secure("activity:list", "reports:view", (payload) => { assertExactKeys(payload || {}, ["limit", "offset"]); return { limit: readNumber(payload?.limit ?? 100, "limit", { integer: true, min: 1, max: 500 }), offset: readNumber(payload?.offset ?? 0, "offset", { integer: true, min: 0 }) }; }, ({ payload, session }) => db.all(`SELECT * FROM (SELECT l.id,COALESCE(s.name,'System') user,l.action,'System' target,l.created_at timestamp,'auth' type FROM login_logs l LEFT JOIN staff s ON l.staff_id=s.id WHERE s.store_id=? OR s.store_id='default' UNION ALL SELECT o.id,COALESCE(s.name,'Unknown') user,'Order #'||SUBSTR(o.id,1,8) action,COALESCE(o.customer_name,'Cash Customer') target,o.created_at timestamp,'order' type FROM orders o LEFT JOIN staff s ON o.staff_id=s.id WHERE o.store_id=? UNION ALL SELECT il.id,COALESCE(s.name,'System') user,il.action_type||' ('||il.quantity||')' action,COALESCE(p.name,'Product') target,il.created_at timestamp,'stock' type FROM inventory_logs il LEFT JOIN staff s ON il.staff_id=s.id LEFT JOIN products p ON il.product_id=p.id WHERE il.store_id=? UNION ALL SELECT al.id,COALESCE(s.name,'System') user,al.action,al.entity_type||' #'||SUBSTR(al.entity_id,1,8) target,al.created_at timestamp,'system' type FROM audit_logs al LEFT JOIN staff s ON al.staff_id=s.id WHERE al.store_id=?) ORDER BY timestamp DESC LIMIT ? OFFSET ?`, [session.storeId, session.storeId, session.storeId, session.storeId, payload.limit, payload.offset]));
  router.secure("activity:count", "reports:view", emptyPayload, async ({ session }) => { const row = await db.get("SELECT (SELECT COUNT(*) FROM login_logs l LEFT JOIN staff s ON l.staff_id=s.id WHERE s.store_id=? OR s.store_id='default')+(SELECT COUNT(*) FROM orders WHERE store_id=?)+(SELECT COUNT(*) FROM inventory_logs WHERE store_id=?)+(SELECT COUNT(*) FROM audit_logs WHERE store_id=?) count", [session.storeId, session.storeId, session.storeId, session.storeId]); return row?.count || 0; });

  router.secure("procurement:listSuppliers", "procurement:manage", emptyPayload, ({ session }) => db.all("SELECT * FROM suppliers WHERE store_id=? ORDER BY name", [session.storeId]));
  router.secure("procurement:upsertSupplier", "procurement:manage", (payload) => { assertExactKeys(payload, ["id", "name", "contactPerson", "phone", "email", "address"]); return { id: payload.id ? id(payload.id) : crypto.randomUUID(), name: readString(payload.name, "name", { min: 1, max: 160 }), contactPerson: optionalString(payload.contactPerson, "contactPerson", 160), phone: optionalString(payload.phone, "phone", 64), email: optionalString(payload.email, "email", 254), address: optionalString(payload.address, "address", 1_000) }; }, async ({ payload, session }) => { const prior = await db.get("SELECT * FROM suppliers WHERE id=? AND store_id=?", [payload.id, session.storeId]); await db.run("INSERT INTO suppliers (id,store_id,name,contact_person,phone,email,address) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,contact_person=excluded.contact_person,phone=excluded.phone,email=excluded.email,address=excluded.address,version=version+1", [payload.id, session.storeId, payload.name, payload.contactPerson, payload.phone, payload.email, payload.address]); await queueOperation(db, session.storeId, "SUPPLIER_UPSERT", payload.id, payload, prior); return { success: true, id: payload.id }; });
  router.secure("procurement:listOrders", "procurement:manage", emptyPayload, ({ session }) => db.all("SELECT po.*,s.name supplier_name FROM purchase_orders po LEFT JOIN suppliers s ON po.supplier_id=s.id WHERE po.store_id=? ORDER BY po.created_at DESC", [session.storeId]));
  router.secure("procurement:getItems", "procurement:manage", (payload) => { assertExactKeys(payload, ["purchaseOrderId"]); return { purchaseOrderId: id(payload.purchaseOrderId, "purchaseOrderId") }; }, ({ payload, session }) => db.all("SELECT * FROM purchase_order_items WHERE purchase_order_id=? AND store_id=?", [payload.purchaseOrderId, session.storeId]));
  router.secure("procurement:saveOrder", "procurement:manage", (payload) => {
    assertExactKeys(payload, ["id", "supplierId", "referenceNumber", "notes", "items"]); const poId = payload.id ? id(payload.id) : crypto.randomUUID(); const items = readArray(payload.items, "items", { min: 1, max: 500 }).map((item, index) => { assertExactKeys(item, ["productId", "name", "sku", "costPrice", "quantity", "totalCost"], `items[${index}]`); return { productId: item.productId ? id(item.productId, `items[${index}].productId`) : null, name: readString(item.name, `items[${index}].name`, { min: 1, max: 160 }), sku: optionalString(item.sku, `items[${index}].sku`, 80), costPrice: readNumber(item.costPrice, `items[${index}].costPrice`, { min: 0 }), quantity: readNumber(item.quantity, `items[${index}].quantity`, { min: 0.000001 }), totalCost: readNumber(item.totalCost, `items[${index}].totalCost`, { min: 0 }) }; }); return { id: poId, supplierId: id(payload.supplierId, "supplierId"), referenceNumber: optionalString(payload.referenceNumber, "referenceNumber", 160), notes: optionalString(payload.notes, "notes", 2_000), items };
  }, async ({ payload, session }) => { const totalAmount = payload.items.reduce((sum, item) => sum + item.totalCost, 0); const prior = await db.get("SELECT * FROM purchase_orders WHERE id=? AND store_id=?", [payload.id, session.storeId]); const ops = [{ sql: "INSERT INTO purchase_orders (id,store_id,supplier_id,reference_number,notes,total_amount) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET supplier_id=excluded.supplier_id,reference_number=excluded.reference_number,notes=excluded.notes,total_amount=excluded.total_amount,version=version+1", params: [payload.id, session.storeId, payload.supplierId, payload.referenceNumber, payload.notes, totalAmount] }, { sql: "DELETE FROM purchase_order_items WHERE purchase_order_id=? AND store_id=?", params: [payload.id, session.storeId] }, ...payload.items.map((item) => ({ sql: "INSERT INTO purchase_order_items (id,store_id,purchase_order_id,product_id,name,sku,cost_price,quantity,total_cost) VALUES (?,?,?,?,?,?,?,?,?)", params: [crypto.randomUUID(), session.storeId, payload.id, item.productId, item.name, item.sku, item.costPrice, item.quantity, item.totalCost] }))]; await db.transaction(ops); await queueOperation(db, session.storeId, prior ? "PO_UPDATE" : "PO_CREATE", payload.id, { ...payload, total_amount: totalAmount }, prior); return { success: true, id: payload.id }; });
  router.secure("procurement:receiveOrder", "procurement:manage", (payload) => { assertExactKeys(payload, ["id"]); return { id: id(payload.id) }; }, async ({ payload, session }) => { const po = await db.get("SELECT id,reference_number,status FROM purchase_orders WHERE id=? AND store_id=?", [payload.id, session.storeId]); if (!po) throw new Error("Purchase order not found"); if (po.status !== "pending") throw new Error("Only pending purchase orders can be received"); const items = await db.all("SELECT * FROM purchase_order_items WHERE purchase_order_id=? AND store_id=?", [payload.id, session.storeId]); const now = new Date().toISOString(); const ops = []; for (const item of items) { if (!item.product_id) continue; const product = await db.get("SELECT stock FROM products WHERE id=? AND store_id=?", [item.product_id, session.storeId]); if (!product) continue; const newStock = Number(product.stock || 0) + Number(item.quantity || 0); ops.push({ sql: "UPDATE products SET stock=? WHERE id=? AND store_id=?", params: [newStock, item.product_id, session.storeId] }, { sql: "INSERT INTO inventory_logs (id,store_id,product_id,action_type,quantity,previous_stock,current_stock,reason,staff_id) VALUES (?,?,?,?,?,?,?,?,?)", params: [crypto.randomUUID(), session.storeId, item.product_id, "STOCK_IN", item.quantity, product.stock, newStock, `Received from PO #${po.reference_number || po.id.slice(0, 8)}`, session.id] }); } ops.push({ sql: "UPDATE purchase_orders SET status='received',received_at=? WHERE id=? AND store_id=?", params: [now, payload.id, session.storeId] }); await db.transaction(ops); await queueOperation(db, session.storeId, "PO_UPDATE", payload.id, { id: payload.id, status: "received", received_at: now }); return { success: true }; });

  router.secure("staff:list", "staff:manage", emptyPayload, ({ session }) => db.all("SELECT id,name,role,status,permission_set_id,permission_set_id AS permissionSetId,created_at FROM staff WHERE store_id=? OR store_id='default' ORDER BY name", [session.storeId]));
  router.secure("permissions:listSets", "staff:manage", emptyPayload, async ({ session }) => {
    const rows = await db.all("SELECT id,store_id,name,rules_json,is_system,created_at,updated_at FROM permission_sets WHERE store_id=? OR store_id='default' ORDER BY is_system DESC, name", [session.storeId]);
    return rows.map((row) => {
      let rules;
      try { rules = permissionService.normalizeRules(JSON.parse(row.rules_json)); } catch { rules = permissionService.defaultRulesForRole("cashier"); }
      return { id: row.id, storeId: row.store_id, name: row.name, rules, isSystem: row.is_system === 1, createdAt: row.created_at, updatedAt: row.updated_at };
    });
  });
  router.secure("permissions:updateSet", "staff:manage", (payload) => {
    assertExactKeys(payload, ["id", "rules"]);
    assertPlainObject(payload.rules, "rules");
    return { id: id(payload.id, "id"), rules: payload.rules };
  }, async ({ payload, session }) => {
    const set = await db.get("SELECT * FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default')", [payload.id, session.storeId]);
    if (!set) return { success: false, error: "Permission set not found." };
    let rules;
    try {
      rules = permissionService.normalizeRules(payload.rules, permissionService.defaultRulesForRole("cashier"));
    } catch (error) {
      return { success: false, error: error.message, code: error.code || "INVALID_PERMISSION_RULES" };
    }
    if (set.is_system === 1 && set.name === "Owner") {
      const weakened = permissionService.ALL_RULES.some((key) => rules[key] !== permissionService.UNLIMITED_RULES[key]);
      if (weakened) return { success: false, error: "The Owner permission set cannot be weakened." };
    }
    await db.run("UPDATE permission_sets SET rules_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", [JSON.stringify(rules), payload.id]);
    await db.run(
      "INSERT INTO audit_logs (id,store_id,staff_id,action,entity_type,entity_id,details_json) VALUES (?,?,?,?,?,?,?)",
      [crypto.randomUUID(), session.storeId, session.id, "permission.set_updated", "permission_set", payload.id, JSON.stringify({ name: set.name, rules })],
    );
    return { success: true, id: payload.id, rules };
  });
  router.authenticated("permissions:getMyRules", emptyPayload, async ({ session }) => {
    const { staff, rules } = await staffRules(session.id, session.storeId);
    let permissionSetName = null;
    if (staff?.permission_set_id) {
      const setRow = await db.get("SELECT name FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default')", [staff.permission_set_id, session.storeId]);
      permissionSetName = setRow?.name || null;
    }
    return {
      staffId: session.id,
      role: session.role,
      permissionSetId: staff?.permission_set_id || null,
      permissionSetName,
      rules,
    };
  });
  router.secure("permissions:createSet", "staff:manage", (payload) => {
    assertExactKeys(payload, ["name", "rules"]);
    assertPlainObject(payload.rules, "rules");
    return { name: readString(payload.name, "name", { min: 2, max: 60 }), rules: payload.rules };
  }, async ({ payload, session }) => {
    let rules;
    try {
      rules = permissionService.normalizeRules(payload.rules, permissionService.defaultRulesForRole("cashier"));
    } catch (error) {
      return { success: false, error: error.message, code: error.code || "INVALID_PERMISSION_RULES" };
    }
    const existing = await db.get("SELECT id FROM permission_sets WHERE lower(name)=lower(?) AND (store_id=? OR store_id='default')", [payload.name, session.storeId]);
    if (existing) return { success: false, error: "A permission set with this name already exists." };
    const setId = crypto.randomUUID();
    await db.run(
      "INSERT INTO permission_sets (id, store_id, name, rules_json, is_system) VALUES (?, ?, ?, ?, 0)",
      [setId, session.storeId, payload.name, JSON.stringify(rules)],
    );
    await db.run(
      "INSERT INTO audit_logs (id,store_id,staff_id,action,entity_type,entity_id,details_json) VALUES (?,?,?,?,?,?,?)",
      [crypto.randomUUID(), session.storeId, session.id, "permission.set_created", "permission_set", setId, JSON.stringify({ name: payload.name, rules })],
    );
    return { success: true, set: { id: setId, storeId: session.storeId, name: payload.name, rules, isSystem: false } };
  });
  router.secure("permissions:deleteSet", "staff:manage", (payload) => {
    assertExactKeys(payload, ["id"]);
    return { id: id(payload.id, "id") };
  }, async ({ payload, session }) => {
    const set = await db.get("SELECT * FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default')", [payload.id, session.storeId]);
    if (!set) return { success: false, error: "Permission set not found." };
    if (set.is_system === 1) return { success: false, error: "System permission sets cannot be deleted." };
    await db.transaction([
      { sql: "UPDATE staff SET permission_set_id = NULL WHERE permission_set_id = ? AND (store_id=? OR store_id='default')", params: [payload.id, session.storeId] },
      { sql: "DELETE FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default') AND is_system = 0", params: [payload.id, session.storeId] },
      { sql: "INSERT INTO audit_logs (id,store_id,staff_id,action,entity_type,entity_id,details_json) VALUES (?,?,?,?,?,?,?)", params: [crypto.randomUUID(), session.storeId, session.id, "permission.set_deleted", "permission_set", payload.id, JSON.stringify({ name: set.name })] },
    ]);
    return { success: true };
  });
  router.secure("staff:create", "staff:manage", (payload) => { assertExactKeys(payload, ["name", "pin", "role", "permissionSetId"]); return { name: readString(payload.name, "name", { min: 2, max: 80 }), pin: validatePin(payload.pin), role: readEnum(payload.role, "role", STAFF_ROLES), permissionSetId: payload.permissionSetId ? id(payload.permissionSetId, "permissionSetId") : null }; }, async ({ payload, session }) => {
    const licenseStatus = typeof getLicenseStatus === "function" ? await getLicenseStatus() : null;
    if (Number.isSafeInteger(licenseStatus?.maxStaff)) {
      const countRow = await db.get("SELECT COUNT(*) AS count FROM staff WHERE status='active' AND (store_id=? OR store_id='default')", [session.storeId]);
      if (Number(countRow?.count || 0) >= licenseStatus.maxStaff) {
        return { success: false, error: `Your ${licenseStatus.plan || "current"} plan allows up to ${licenseStatus.maxStaff} active staff members. Upgrade your license to add more.` };
      }
    }
    if (payload.permissionSetId) {
      const set = await db.get("SELECT id FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default')", [payload.permissionSetId, session.storeId]);
      if (!set) return { success: false, error: "Permission set not found." };
    }
    const rows = await db.all("SELECT pin,pin_hash FROM staff WHERE store_id=? OR store_id='default'", [session.storeId]);
    if (rows.some((row) => verifyPin(payload.pin, row.pin_hash) || (!row.pin_hash && row.pin === payload.pin))) return { success: false, error: "A staff member with this PIN already exists." };
    const staffId = crypto.randomUUID();
    await db.run("INSERT INTO staff (id,store_id,name,pin,pin_hash,role,status,requires_pin_setup,permission_set_id) VALUES (?,?,?,'',?,?,'active',0,?)", [staffId, session.storeId, payload.name, hashPin(payload.pin), payload.role, payload.permissionSetId]);
    return { success: true, id: staffId };
  });
  router.secure("staff:update", "staff:manage", (payload) => { assertExactKeys(payload, ["id", "name", "pin", "role", "status", "permissionSetId"]); return { id: id(payload.id), name: readString(payload.name, "name", { min: 2, max: 80 }), pin: payload.pin ? validatePin(payload.pin) : null, role: readEnum(payload.role, "role", STAFF_ROLES), status: readEnum(payload.status, "status", STAFF_STATUSES), permissionSetId: payload.permissionSetId === undefined ? undefined : (payload.permissionSetId ? id(payload.permissionSetId, "permissionSetId") : null) }; }, async ({ payload, session }) => {
    if (payload.id === session.id && (payload.status !== "active" || !["owner", "admin"].includes(payload.role))) return { success: false, error: "You cannot remove your own administrative access." };
    const existing = await db.get("SELECT id,status,permission_set_id FROM staff WHERE id=? AND (store_id=? OR store_id='default')", [payload.id, session.storeId]);
    if (!existing) return { success: false, error: "Staff member not found." };
    if (existing.status !== "active" && payload.status === "active") {
      const licenseStatus = typeof getLicenseStatus === "function" ? await getLicenseStatus() : null;
      if (Number.isSafeInteger(licenseStatus?.maxStaff)) {
        const countRow = await db.get("SELECT COUNT(*) AS count FROM staff WHERE status='active' AND (store_id=? OR store_id='default')", [session.storeId]);
        if (Number(countRow?.count || 0) >= licenseStatus.maxStaff) {
          return { success: false, error: `Your ${licenseStatus.plan || "current"} plan allows up to ${licenseStatus.maxStaff} active staff members.` };
        }
      }
    }
    const permissionSetId = payload.permissionSetId === undefined ? existing.permission_set_id : payload.permissionSetId;
    if (permissionSetId) {
      const set = await db.get("SELECT id FROM permission_sets WHERE id=? AND (store_id=? OR store_id='default')", [permissionSetId, session.storeId]);
      if (!set) return { success: false, error: "Permission set not found." };
    }
    if (payload.pin) {
      const rows = await db.all("SELECT id,pin,pin_hash FROM staff WHERE id!=? AND (store_id=? OR store_id='default')", [payload.id, session.storeId]);
      if (rows.some((row) => verifyPin(payload.pin, row.pin_hash) || (!row.pin_hash && row.pin === payload.pin))) return { success: false, error: "Another staff member already uses this PIN." };
      await db.run("UPDATE staff SET name=?,role=?,status=?,permission_set_id=?,pin='',pin_hash=? WHERE id=? AND (store_id=? OR store_id='default')", [payload.name, payload.role, payload.status, permissionSetId, hashPin(payload.pin), payload.id, session.storeId]);
    } else {
      await db.run("UPDATE staff SET name=?,role=?,status=?,permission_set_id=? WHERE id=? AND (store_id=? OR store_id='default')", [payload.name, payload.role, payload.status, permissionSetId, payload.id, session.storeId]);
    }
    return { success: true };
  });
  router.secure("staff:delete", "staff:manage", (payload) => { assertExactKeys(payload, ["id"]); return { id: id(payload.id) }; }, async ({ payload, session }) => { if (payload.id === session.id) return { success: false, error: "You cannot delete your own account." }; await db.run("DELETE FROM staff WHERE id=? AND (store_id=? OR store_id='default')", [payload.id, session.storeId]); return { success: true }; });

  router.secure("database:clear", "database:manage", (payload) => { assertExactKeys(payload, ["type"]); return { type: readEnum(payload.type, "type", CLEAR_TYPES) }; }, ({ payload, session }) => clearData(db, payload.type, session.storeId));
  router.secure("database:backup", "database:manage", (payload) => { assertExactKeys(payload || {}, ["password"]); return { password: readString(payload?.password || "", "password", { min: 8, max: 256 }) }; }, async ({ payload }) => {
    const result = await dialog.showSaveDialog({ title: "Create Encrypted Backup", defaultPath: `inventoriman_backup_${new Date().toISOString().slice(0, 10)}.imbackup`, filters: [{ name: "InventoriMan Encrypted Backup", extensions: ["imbackup"] }] });
    if (result.canceled || !result.filePath) return { success: false, canceled: true };
    const tmpPath = path.join(os.tmpdir(), `inventoriman-backup-${Date.now()}.db`);
    try {
      await db.backup(tmpPath);
      encryptBackup(tmpPath, result.filePath, payload.password);
      await db.run("INSERT INTO settings (key, value) VALUES ('last_backup_at', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP", [new Date().toISOString()]);
      log.info(`Encrypted backup created at ${result.filePath}`);
      return { success: true, path: result.filePath };
    } catch (err) {
      log.error("Backup failed:", err);
      return { success: false, error: err instanceof BackupError ? err.message : "Backup failed. Please try again." };
    } finally {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore cleanup errors */ }
    }
  });
  router.secure("database:restore", "database:manage", (payload) => { assertExactKeys(payload || {}, ["password"]); return { password: readString(payload?.password || "", "password", { min: 8, max: 256 }) }; }, async ({ payload }) => {
    const picked = await dialog.showOpenDialog({ title: "Restore Encrypted Backup", filters: [{ name: "InventoriMan Encrypted Backup", extensions: ["imbackup"] }], properties: ["openFile"] });
    if (picked.canceled || picked.filePaths.length !== 1) return { success: false, canceled: true };
    const tmpPath = path.join(os.tmpdir(), `inventoriman-restore-${Date.now()}.db`);
    try {
      decryptBackup(picked.filePaths[0], tmpPath, payload.password);
    } catch (err) {
      log.warn("Restore decrypt failed:", err.code);
      return { success: false, error: err instanceof BackupError ? err.message : "Could not read the backup file." };
    }
    const validation = validateRestoredDb(tmpPath);
    if (!validation.ok) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
      log.warn("Restore validation failed:", validation.error);
      return { success: false, error: validation.error };
    }
    const choice = dialog.showMessageBoxSync({ type: "warning", buttons: ["Cancel", "Restore and Restart"], defaultId: 0, title: "Confirm Restore", message: "Backup verified successfully. Restoring will overwrite the current database and restart the application. All unsynced changes will be lost." });
    if (choice !== 1) { try { fs.unlinkSync(tmpPath); } catch { /* ignore */ } return { success: false, canceled: true }; }
    await db.close();
    fs.copyFileSync(tmpPath, path.join(app.getPath("userData"), "inventoriman.db"));
    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    app.relaunch(); app.exit(0);
    return { success: true };
  });

  router.public("license:getStatus", emptyPayload, () => getLicenseStatus());
  router.secure("license:activate", "license:manage", (payload) => { assertExactKeys(payload, ["key"]); return { key: readString(payload.key, "key", { min: 4, max: 4_096 }) }; }, async ({ payload, session }) => { const result = await activateLicense(payload.key, { activeStoreId: session.storeId, actorStaffId: session.id }); if (result.success) log.info("License activated"); else log.warn("License activation failed:", result.error); return result; });
  router.secure("system:getInfo", "settings:view", emptyPayload, () => ({ appVersion: app.getVersion(), electronVersion: process.versions.electron, nodeVersion: process.versions.node, platform: `${os.type()} ${os.release()}`, arch: os.arch(), logFilePath: getLogFilePath(), userDataPath: app.getPath("userData") }));
  router.secure("system:openLogFile", "settings:view", emptyPayload, () => shell.openPath(getLogFilePath()));
  router.secure("update:install", "system:update", emptyPayload, () => { if (app.isPackaged) require("./updater.cjs").installUpdate(); });

  const sync = () => { const manager = getSyncManager(); if (!manager) throw new Error("Sync manager is not ready"); return manager; };
  router.secure("sync:getStatus", "session:use", emptyPayload, () => sync().getPendingCount());
  router.secure("sync:trigger", "session:use", emptyPayload, () => sync().processQueue());
  router.secure("sync:getSettings", "sync:manage", emptyPayload, () => sync().getSettings());
  router.secure("sync:saveSettings", "sync:manage", (payload) => { assertExactKeys(payload, ["url", "key"]); return { url: readString(payload.url, "url", { min: 1, max: 2_048 }), key: readString(payload.key || "", "key", { max: 4_096 }) }; }, ({ payload }) => sync().saveSyncSettings(payload));
  router.secure("sync:testConnection", "sync:manage", emptyPayload, () => sync().testConnection());
  router.secure("sync:getConflicts", "sync:manage", emptyPayload, () => sync().getConflicts());
  router.secure("sync:resolveConflict", "sync:manage", (payload) => { assertExactKeys(payload, ["syncItemId", "resolution", "resolvedData"]); assertPlainObject(payload.resolvedData || {}, "resolvedData"); return { syncItemId: id(payload.syncItemId, "syncItemId"), resolution: readEnum(payload.resolution, "resolution", ["local", "remote", "manual"]), resolvedData: payload.resolvedData || {} }; }, ({ payload }) => sync().resolveConflict(payload.syncItemId, payload.resolution, payload.resolvedData));
  router.secure("sync:autoResolveAllConflicts", "sync:manage", emptyPayload, () => sync().autoResolveAllConflicts());
  router.secure("cloud:signIn", "sync:manage", (payload) => { assertExactKeys(payload, ["url", "key", "email", "password", "storeId", "storeName"]); const email = readString(payload.email, "email", { min: 3, max: 254 }); const password = typeof payload.password === "string" && payload.password.length >= 1 && payload.password.length <= 512 ? payload.password : null; if (!password) throw new SecurityError("INVALID_PAYLOAD", "password is required"); return { url: payload.url ? readString(payload.url, "url", { max: 2_048 }) : undefined, key: payload.key ? readString(payload.key, "key", { max: 4_096 }) : undefined, email, password, storeId: payload.storeId ? id(payload.storeId, "storeId") : undefined, storeName: payload.storeName ? readString(payload.storeName, "storeName", { max: 120 }) : undefined }; }, async ({ event, payload }) => { const result = await sync().signIn(payload); if (result.success && result.storeId) await sessionManager.updateStoreId(event.sender.id, result.storeId); return result; });
  router.secure("cloud:signUp", "sync:manage", (payload) => { assertExactKeys(payload, ["url", "key", "email", "password", "storeName"]); const email = readString(payload.email, "email", { min: 3, max: 254 }); const password = typeof payload.password === "string" && payload.password.length >= 6 && payload.password.length <= 512 ? payload.password : null; if (!password) throw new SecurityError("INVALID_PAYLOAD", "password must be at least 6 characters"); return { url: payload.url ? readString(payload.url, "url", { max: 2_048 }) : undefined, key: payload.key ? readString(payload.key, "key", { max: 4_096 }) : undefined, email, password, storeName: payload.storeName ? readString(payload.storeName, "storeName", { max: 120 }) : undefined }; }, async ({ event, payload }) => { const result = await sync().signUp(payload); if (result.success && result.storeId) await sessionManager.updateStoreId(event.sender.id, result.storeId); return result; });
  router.secure("cloud:signOut", "sync:manage", emptyPayload, () => sync().signOut());
  router.secure("cloud:getSession", "sync:manage", emptyPayload, () => sync().getSession());
}

module.exports = { registerApplicationIpc };
