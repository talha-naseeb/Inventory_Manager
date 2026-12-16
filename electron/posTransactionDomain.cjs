const crypto = require("node:crypto");

const PAYMENT_METHODS = new Set(["cash", "card", "bank", "credit", "mixed", "upi"]);
const PRICE_TYPES = new Set(["retail", "wholesale"]);
const BALANCE_OUTCOMES = new Set(["none", "cash_refund", "store_credit", "extra_paid"]);

class PosDomainError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = "PosDomainError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const toMinor = (value) => Math.round(Number(value || 0) * 100);
const fromMinor = (value) => Number(value || 0) / 100;

function quantity(value, label = "Quantity") {
  const normalized = Number(value);
  if (!Number.isFinite(normalized) || normalized <= 0 || normalized > 1_000_000) {
    throw new PosDomainError("INVALID_QUANTITY", `${label} must be greater than zero and no more than 1,000,000`);
  }
  if (Math.abs(normalized * 1_000 - Math.round(normalized * 1_000)) > 1e-7) {
    throw new PosDomainError("INVALID_QUANTITY", `${label} can use at most three decimal places`);
  }
  return normalized;
}

function requiredId(value, label) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > 128) throw new PosDomainError("INVALID_REQUEST", `${label} is required`);
  return normalized;
}

function authoritativeMinor(row, minorColumn, decimalColumn) {
  const minor = Number(row?.[minorColumn]);
  const decimalMinor = toMinor(row?.[decimalColumn]);
  return Number.isSafeInteger(minor) && minor >= 0 && (minor !== 0 || decimalMinor === 0) ? minor : decimalMinor;
}

function getSavedResult(db, storeId, requestId, operation) {
  const row = db.prepare("SELECT result_json FROM transaction_requests WHERE store_id=? AND request_id=? AND operation=?").get(storeId, requestId, operation);
  return row ? { ...JSON.parse(row.result_json), idempotentReplay: true } : null;
}

function saveResult(db, { storeId, requestId, operation, entityId, result }) {
  db.prepare("INSERT INTO transaction_requests (id,store_id,request_id,operation,entity_id,result_json) VALUES (?,?,?,?,?,?)")
    .run(crypto.randomUUID(), storeId, requestId, operation, entityId, JSON.stringify(result));
}

function queue(db, storeId, actionType, entityId, payload) {
  db.prepare("INSERT INTO sync_queue (id,store_id,action_type,entity_id,payload_json,status,conflict_status) VALUES (?,?,?,?,?,'PENDING','none')")
    .run(crypto.randomUUID(), storeId, actionType, entityId, JSON.stringify({ ...payload, store_id: storeId }));
}

function audit(db, storeId, staffId, action, entityType, entityId, details) {
  db.prepare("INSERT INTO audit_logs (id,store_id,staff_id,action,entity_type,entity_id,details_json) VALUES (?,?,?,?,?,?,?)")
    .run(crypto.randomUUID(), storeId, staffId || null, action, entityType, entityId, JSON.stringify(details || {}));
}

function setting(db, key, fallback) {
  const row = db.prepare("SELECT value FROM settings WHERE key=?").get(key);
  return row?.value ?? fallback;
}

function getActiveShiftId(db, storeId) {
  try {
    const row = db.prepare("SELECT id FROM shifts WHERE store_id=? AND status='open' ORDER BY opened_at DESC LIMIT 1").get(storeId);
    return row ? row.id : null;
  } catch {
    return null;
  }
}

function normalizePayments(payments, fallbackMethod, totalMinor, customerId) {
  if (!Array.isArray(payments) || payments.length === 0) {
    if (!PAYMENT_METHODS.has(fallbackMethod)) throw new PosDomainError("INVALID_PAYMENT_METHOD", "Unsupported payment method");
    return {
      paymentMethod: fallbackMethod,
      rows: totalMinor > 0 ? [{ id: crypto.randomUUID(), method: fallbackMethod, amountMinor: totalMinor, reference: null }] : [],
      paidMinor: totalMinor,
      changeDueMinor: 0,
      creditBalanceDueMinor: 0,
    };
  }
  if (payments.length > 10) throw new PosDomainError("INVALID_PAYMENTS", "Too many split payment rows");
  const rows = payments.map((p, index) => {
    const method = String(p?.method || "").trim();
    if (!PAYMENT_METHODS.has(method) || method === "mixed" || method === "credit") {
      throw new PosDomainError("INVALID_PAYMENT_METHOD", `Unsupported payment method on split row ${index + 1}`);
    }
    const amountMinor = toMinor(p?.amount);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new PosDomainError("INVALID_PAYMENT_AMOUNT", `Payment row ${index + 1} must be greater than zero`);
    }
    const reference = typeof p?.reference === "string" && p.reference.trim() ? p.reference.trim().slice(0, 120) : null;
    return { id: crypto.randomUUID(), method, amountMinor, reference };
  });
  const paidMinor = rows.reduce((sum, r) => sum + r.amountMinor, 0);
  if (paidMinor < totalMinor && !customerId) {
    throw new PosDomainError("INSUFFICIENT_PAYMENT", "Walk-in cash customer must pay the full order total");
  }
  const creditBalanceDueMinor = Math.max(0, totalMinor - paidMinor);
  const changeDueMinor = Math.max(0, paidMinor - totalMinor);
  // Deduct change given back from cash rows (or last row) so order_payments stores net cash kept
  if (changeDueMinor > 0) {
    let remainingChange = changeDueMinor;
    for (let i = rows.length - 1; i >= 0 && remainingChange > 0; i -= 1) {
      if (rows[i].method !== "cash") continue;
      const deduct = Math.min(rows[i].amountMinor, remainingChange);
      rows[i].amountMinor -= deduct;
      remainingChange -= deduct;
    }
    for (let i = rows.length - 1; i >= 0 && remainingChange > 0; i -= 1) {
      const deduct = Math.min(rows[i].amountMinor, remainingChange);
      rows[i].amountMinor -= deduct;
      remainingChange -= deduct;
    }
  }
  const netRows = rows.filter((r) => r.amountMinor > 0);
  const distinctMethods = new Set(netRows.map((r) => r.method));
  const paymentMethod = distinctMethods.size > 1 || (creditBalanceDueMinor > 0 && paidMinor > 0)
    ? "mixed"
    : (netRows[0]?.method || rows[0].method);
  return { paymentMethod, rows: netRows, paidMinor, changeDueMinor, creditBalanceDueMinor };
}

function calculateSaleLines(db, { storeId, items, discountType = "fixed", discountValue = 0, taxEnabled = false }) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
    throw new PosDomainError("INVALID_ITEMS", "Sale must include between 1 and 500 items");
  }

  const requestedStock = new Map();
  const requestedVariantStock = new Map();
  const lines = items.map((input, index) => {
    const isCustom = Boolean(input.isCustom || input.is_custom);
    const itemQuantity = quantity(input.quantity, `Quantity for item ${index + 1}`);
    const rawLineDiscount = Number(input.discountAmount ?? input.discount_amount ?? 0);
    if (!Number.isFinite(rawLineDiscount) || rawLineDiscount < 0) {
      throw new PosDomainError("INVALID_DISCOUNT", `Item ${index + 1} discount must be non-negative`);
    }

    if (isCustom) {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name || name.length > 160) throw new PosDomainError("INVALID_ITEMS", `Custom item ${index + 1} requires a name`);
      const priceMinor = toMinor(input.price);
      if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) {
        throw new PosDomainError("INVALID_PRICE", `Custom item ${index + 1} price must be valid`);
      }
      const lineSubtotalMinor = Math.round(priceMinor * itemQuantity);
      const itemDiscountMinor = Math.min(lineSubtotalMinor, toMinor(rawLineDiscount));
      return {
        id: crypto.randomUUID(), productId: null, variantId: null, variantLabel: null, isCustom: true, name, quantity: itemQuantity,
        priceType: "retail", unit: "item", priceMinor, costMinor: 0,
        trackStock: false,
        lineSubtotalMinor,
        itemDiscountMinor,
        taxExempt: Boolean(input.taxExempt),
        taxRate: 0,
        availableStock: 0,
      };
    }

    const productId = requiredId(input.productId || input.product_id, `items[${index}].productId`);
    const priceType = input.priceType || input.price_type || "retail";
    if (!PRICE_TYPES.has(priceType)) throw new PosDomainError("INVALID_PRICE_TYPE", `Invalid price type for item ${index + 1}`);
    const product = db.prepare("SELECT id,name,stock,unit,price,wholesale_price,cost_price,price_minor,wholesale_price_minor,cost_price_minor,tax_rate,track_stock FROM products WHERE id=? AND store_id=?").get(productId, storeId);
    if (!product) throw new PosDomainError("PRODUCT_NOT_FOUND", `Product ${productId} was not found`);

    const rawVariantId = input.variantId || input.variant_id || null;
    let variant = null;
    let variantLabel = null;
    if (rawVariantId) {
      const variantId = requiredId(rawVariantId, `items[${index}].variantId`);
      variant = db.prepare("SELECT id,product_id,size,color,sku,price,wholesale_price,cost_price,price_minor,wholesale_price_minor,cost_price_minor,stock FROM product_variants WHERE id=? AND product_id=? AND store_id=?").get(variantId, productId, storeId);
      if (!variant) throw new PosDomainError("VARIANT_NOT_FOUND", `Variant ${variantId} was not found for ${product.name}`);
      variantLabel = [variant.size, variant.color].filter(Boolean).join(" / ") || variant.sku || "Variant";
      requestedVariantStock.set(variant.id, (requestedVariantStock.get(variant.id) || 0) + itemQuantity);
    } else {
      requestedStock.set(productId, (requestedStock.get(productId) || 0) + itemQuantity);
    }

    const parentPriceMinor = priceType === "wholesale"
      ? authoritativeMinor(product, "wholesale_price_minor", "wholesale_price")
      : authoritativeMinor(product, "price_minor", "price");
    const variantPriceMinor = variant
      ? (priceType === "wholesale"
          ? authoritativeMinor(variant, "wholesale_price_minor", "wholesale_price")
          : authoritativeMinor(variant, "price_minor", "price"))
      : 0;
    const priceMinor = variant && variantPriceMinor > 0 ? variantPriceMinor : parentPriceMinor;

    const parentCostMinor = authoritativeMinor(product, "cost_price_minor", "cost_price");
    const variantCostMinor = variant ? authoritativeMinor(variant, "cost_price_minor", "cost_price") : 0;
    const costMinor = variant && variantCostMinor > 0 ? variantCostMinor : parentCostMinor;

    const lineSubtotalMinor = Math.round(priceMinor * itemQuantity);
    const itemDiscountMinor = Math.min(lineSubtotalMinor, toMinor(rawLineDiscount));
    const displayName = variantLabel ? `${product.name} (${variantLabel})` : product.name;
    return {
      id: crypto.randomUUID(), productId, variantId: variant ? variant.id : null, variantLabel, isCustom: false, name: displayName, quantity: itemQuantity,
      priceType, unit: product.unit || null, priceMinor, costMinor,
      trackStock: product.track_stock !== 0,
      lineSubtotalMinor,
      itemDiscountMinor,
      taxExempt: Boolean(input.taxExempt),
      taxRate: Number(product.tax_rate || 0),
      availableStock: variant ? Number(variant.stock || 0) : Number(product.stock || 0),
    };
  });

  for (const [productId, requested] of requestedStock) {
    const line = lines.find((item) => item.productId === productId && !item.variantId);
    if (line.trackStock && requested > line.availableStock + 1e-9) {
      throw new PosDomainError("INSUFFICIENT_STOCK", `Insufficient stock for ${line.name}`, { productId, available: line.availableStock, requested });
    }
  }
  for (const [variantId, requested] of requestedVariantStock) {
    const line = lines.find((item) => item.variantId === variantId);
    if (line.trackStock && requested > line.availableStock + 1e-9) {
      throw new PosDomainError("INSUFFICIENT_STOCK", `Insufficient stock for ${line.name}`, { productId: line.productId, variantId, available: line.availableStock, requested });
    }
  }

  const subtotalMinor = lines.reduce((sum, line) => sum + line.lineSubtotalMinor, 0);
  const totalItemDiscountMinor = lines.reduce((sum, line) => sum + line.itemDiscountMinor, 0);
  const netAfterItemDiscountMinor = Math.max(0, subtotalMinor - totalItemDiscountMinor);

  if (!["fixed", "percent"].includes(discountType)) throw new PosDomainError("INVALID_DISCOUNT", "Discount type must be fixed or percent");
  const normalizedDiscount = Number(discountValue || 0);
  if (!Number.isFinite(normalizedDiscount) || normalizedDiscount < 0 || (discountType === "percent" && normalizedDiscount > 100)) {
    throw new PosDomainError("INVALID_DISCOUNT", "Discount must be a valid non-negative amount; percentage cannot exceed 100");
  }
  const cartDiscountMinor = Math.min(
    netAfterItemDiscountMinor,
    discountType === "percent" ? Math.round(netAfterItemDiscountMinor * normalizedDiscount / 100) : toMinor(normalizedDiscount),
  );
  const discountMinor = totalItemDiscountMinor + cartDiscountMinor;
  const configuredTaxEnabled = setting(db, "tax_enabled", "false") === "true";
  const applyTax = Boolean(taxEnabled) && configuredTaxEnabled;
  const defaultTaxRate = Number(setting(db, "tax_rate_default", "0")) || 0;
  let allocatedCartDiscount = 0;
  let taxMinor = 0;
  lines.forEach((line, index) => {
    const lineNet = Math.max(0, line.lineSubtotalMinor - line.itemDiscountMinor);
    const cartShare = index === lines.length - 1
      ? cartDiscountMinor - allocatedCartDiscount
      : Math.round(cartDiscountMinor * lineNet / Math.max(1, netAfterItemDiscountMinor));
    allocatedCartDiscount += cartShare;
    line.discountMinor = line.itemDiscountMinor + cartShare;
    line.taxRate = applyTax && !line.taxExempt ? (line.taxRate || defaultTaxRate) : 0;
    line.taxMinor = Math.round(Math.max(0, line.lineSubtotalMinor - line.discountMinor) * line.taxRate / 100);
    line.totalMinor = line.lineSubtotalMinor - line.discountMinor + line.taxMinor;
    taxMinor += line.taxMinor;
  });
  return { lines, subtotalMinor, discountMinor, taxMinor, totalBeforeCreditMinor: subtotalMinor - discountMinor + taxMinor };
}

function applyStockSale(db, storeId, staffId, orderId, lines, actionType = "sale") {
  const productTotals = new Map();
  const variantTotals = new Map();
  for (const line of lines) {
    if (line.isCustom || !line.productId || !line.trackStock) continue;
    if (line.variantId) {
      const existing = variantTotals.get(line.variantId) || { productId: line.productId, variantId: line.variantId, variantLabel: line.variantLabel, qty: 0 };
      existing.qty += line.quantity;
      variantTotals.set(line.variantId, existing);
    } else {
      productTotals.set(line.productId, (productTotals.get(line.productId) || 0) + line.quantity);
    }
  }
  const logs = [];
  for (const [productId, soldQuantity] of productTotals) {
    const product = db.prepare("SELECT name,stock FROM products WHERE id=? AND store_id=?").get(productId, storeId);
    const previousStock = Number(product.stock);
    const info = db.prepare("UPDATE products SET stock=stock-? WHERE id=? AND store_id=? AND stock>=?").run(soldQuantity, productId, storeId, soldQuantity);
    if (info.changes !== 1) throw new PosDomainError("INSUFFICIENT_STOCK", `Insufficient stock for ${product.name}`);
    const log = { id: crypto.randomUUID(), store_id: storeId, product_id: productId, action_type: actionType, quantity: -soldQuantity, previous_stock: previousStock, current_stock: previousStock - soldQuantity, reason: `Order #${String(orderId).slice(0, 8)}`, staff_id: staffId || null };
    db.prepare("INSERT INTO inventory_logs (id,store_id,product_id,action_type,quantity,previous_stock,current_stock,reason,staff_id) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(log.id, storeId, productId, actionType, -soldQuantity, log.previous_stock, log.current_stock, log.reason, log.staff_id);
    logs.push(log);
  }
  for (const { productId, variantId, variantLabel, qty: soldQuantity } of variantTotals.values()) {
    const product = db.prepare("SELECT name,stock FROM products WHERE id=? AND store_id=?").get(productId, storeId);
    const variant = db.prepare("SELECT stock FROM product_variants WHERE id=? AND product_id=? AND store_id=?").get(variantId, productId, storeId);
    if (!variant) throw new PosDomainError("VARIANT_NOT_FOUND", `Variant ${variantId} was not found`);
    const info = db.prepare("UPDATE product_variants SET stock=stock-? WHERE id=? AND product_id=? AND store_id=? AND stock>=?").run(soldQuantity, variantId, productId, storeId, soldQuantity);
    if (info.changes !== 1) throw new PosDomainError("INSUFFICIENT_STOCK", `Insufficient stock for ${product.name} (${variantLabel || "Variant"})`);
    const previousProductStock = Number(product.stock || 0);
    const nextProductStock = Math.max(0, previousProductStock - soldQuantity);
    db.prepare("UPDATE products SET stock=? WHERE id=? AND store_id=?").run(nextProductStock, productId, storeId);
    const log = {
      id: crypto.randomUUID(),
      store_id: storeId,
      product_id: productId,
      action_type: actionType,
      quantity: -soldQuantity,
      previous_stock: previousProductStock,
      current_stock: nextProductStock,
      reason: `Order #${String(orderId).slice(0, 8)} (${variantLabel || "Variant"})`,
      staff_id: staffId || null,
    };
    db.prepare("INSERT INTO inventory_logs (id,store_id,product_id,action_type,quantity,previous_stock,current_stock,reason,staff_id) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(log.id, storeId, productId, actionType, -soldQuantity, log.previous_stock, log.current_stock, log.reason, log.staff_id);
    logs.push(log);
  }
  return logs;
}

function insertOrder(db, input, sale, totalMinor, storeCreditMinor = 0, originalOrderId = null, returnedItems = null, paymentInfo = null) {
  const shiftId = input.shiftId ?? getActiveShiftId(db, input.storeId);
  const creditDueMinor = paymentInfo?.creditBalanceDueMinor || 0;
  db.prepare(`INSERT INTO orders (id,store_id,customer_id,customer_name,subtotal,discount,tax,total,payment_method,store_credit_used,status,staff_id,original_order_id,returned_items_json,subtotal_minor,discount_minor,tax_minor,total_minor,store_credit_used_minor,shift_id,credit_balance_due,credit_balance_due_minor)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    input.orderId, input.storeId, input.customerId || null, input.customerName || null,
    fromMinor(sale.subtotalMinor), fromMinor(sale.discountMinor), fromMinor(sale.taxMinor), fromMinor(totalMinor), input.paymentMethod,
    fromMinor(storeCreditMinor), "completed", input.staffId || null, originalOrderId, returnedItems ? JSON.stringify(returnedItems) : null,
    sale.subtotalMinor, sale.discountMinor, sale.taxMinor, totalMinor, storeCreditMinor, shiftId, fromMinor(creditDueMinor), creditDueMinor,
  );
  const insertItem = db.prepare(`INSERT INTO order_items (id,store_id,order_id,product_id,variant_id,variant_label,name,price,quantity,total,price_type,unit,tax_rate,tax_amount,price_minor,total_minor,tax_amount_minor,discount_amount,discount_amount_minor,is_custom,cost_price,cost_price_minor)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const line of sale.lines) insertItem.run(
    line.id, input.storeId, input.orderId, line.productId, line.variantId || null, line.variantLabel || null, line.name, fromMinor(line.priceMinor), line.quantity,
    fromMinor(line.totalMinor), line.priceType, line.unit, line.taxRate, fromMinor(line.taxMinor), line.priceMinor, line.totalMinor, line.taxMinor,
    fromMinor(line.itemDiscountMinor || 0), line.itemDiscountMinor || 0, line.isCustom ? 1 : 0,
    fromMinor(line.costMinor || 0), line.costMinor || 0,
  );
  if (paymentInfo && Array.isArray(paymentInfo.rows) && paymentInfo.rows.length > 0) {
    const insertPayment = db.prepare(`INSERT INTO order_payments (id,store_id,order_id,method,amount,amount_minor,reference) VALUES (?,?,?,?,?,?,?)`);
    for (const row of paymentInfo.rows) {
      insertPayment.run(row.id, input.storeId, input.orderId, row.method, fromMinor(row.amountMinor), row.amountMinor, row.reference || null);
    }
  }
}

function checkout(db, payload) {
  const storeId = requiredId(payload.storeId || payload.store_id || "default", "storeId");
  const requestId = requiredId(payload.requestId || payload.id, "requestId");
  const orderId = requiredId(payload.orderId || payload.id || requestId, "orderId");
  const replay = getSavedResult(db, storeId, requestId, "checkout");
  if (replay) return replay;
  const requestedPaymentMethod = payload.paymentMethod || payload.payment_method || "cash";
  const customerId = payload.customerId || payload.customer_id || null;
  const sale = calculateSaleLines(db, {
    storeId, items: payload.items, discountType: payload.discountType || "fixed",
    discountValue: payload.discountValue || 0, taxEnabled: payload.taxEnabled,
  });
  let storeCreditMinor = toMinor(payload.storeCreditUsed || payload.store_credit_used || 0);
  if (storeCreditMinor < 0 || storeCreditMinor > sale.totalBeforeCreditMinor) throw new PosDomainError("INVALID_STORE_CREDIT", "Store credit exceeds the sale total");
  if (storeCreditMinor > 0) {
    if (!customerId) throw new PosDomainError("CUSTOMER_REQUIRED", "Store credit requires a saved customer");
    const customer = db.prepare("SELECT store_credit_balance_minor,store_credit_balance FROM customers WHERE id=? AND store_id=?").get(customerId, storeId);
    const balance = authoritativeMinor(customer, "store_credit_balance_minor", "store_credit_balance");
    if (!customer || balance < storeCreditMinor) throw new PosDomainError("INSUFFICIENT_STORE_CREDIT", "Customer store credit is insufficient");
    const nextBalance = balance - storeCreditMinor;
    db.prepare("UPDATE customers SET store_credit_balance=?,store_credit_balance_minor=? WHERE id=? AND store_id=?").run(fromMinor(nextBalance), nextBalance, customerId, storeId);
  }
  const totalMinor = sale.totalBeforeCreditMinor - storeCreditMinor;
  const paymentInfo = normalizePayments(payload.payments, requestedPaymentMethod, totalMinor, customerId);
  const shiftId = getActiveShiftId(db, storeId);
  const orderInput = { orderId, storeId, staffId: payload.staffId || payload.staff_id, customerId, customerName: payload.customerName || payload.customer_name, paymentMethod: paymentInfo.paymentMethod, shiftId };
  insertOrder(db, orderInput, sale, totalMinor, storeCreditMinor, null, null, paymentInfo);
  if (paymentInfo.creditBalanceDueMinor > 0 && customerId) {
    const customer = db.prepare("SELECT store_credit_balance,store_credit_balance_minor FROM customers WHERE id=? AND store_id=?").get(customerId, storeId);
    if (!customer) throw new PosDomainError("CUSTOMER_NOT_FOUND", "Customer not found for partial credit balance");
    const nextBalanceMinor = authoritativeMinor(customer, "store_credit_balance_minor", "store_credit_balance") - paymentInfo.creditBalanceDueMinor;
    db.prepare("UPDATE customers SET store_credit_balance=?,store_credit_balance_minor=? WHERE id=? AND store_id=?").run(fromMinor(nextBalanceMinor), nextBalanceMinor, customerId, storeId);
    db.prepare("INSERT INTO customer_credit_logs (id,store_id,customer_id,source_type,source_id,order_id,amount,balance_after,note,amount_minor,balance_after_minor) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(), storeId, customerId, "partial_payment_credit", orderId, orderId, fromMinor(-paymentInfo.creditBalanceDueMinor), fromMinor(nextBalanceMinor), `Unpaid balance on Order #${String(orderId).slice(0, 8)}`, -paymentInfo.creditBalanceDueMinor, nextBalanceMinor);
  }
  const inventoryLogs = applyStockSale(db, storeId, orderInput.staffId, orderId, sale.lines);
  const items = sale.lines.map((line) => ({ id: line.id, productId: line.productId, variantId: line.variantId || null, variantLabel: line.variantLabel || null, isCustom: line.isCustom, name: line.name, price: fromMinor(line.priceMinor), quantity: line.quantity, discountAmount: fromMinor(line.itemDiscountMinor || 0), total: fromMinor(line.totalMinor), priceType: line.priceType, unit: line.unit, taxRate: line.taxRate, tax: fromMinor(line.taxMinor) }));
  const payments = paymentInfo.rows.map((row) => ({ id: row.id, method: row.method, amount: fromMinor(row.amountMinor), reference: row.reference }));
  const result = {
    id: orderId, orderId, success: true, items, payments,
    subtotal: fromMinor(sale.subtotalMinor), discount: fromMinor(sale.discountMinor), tax: fromMinor(sale.taxMinor), total: fromMinor(totalMinor),
    storeCreditUsed: fromMinor(storeCreditMinor), creditBalanceDue: fromMinor(paymentInfo.creditBalanceDueMinor), changeDue: fromMinor(paymentInfo.changeDueMinor),
    paymentMethod: paymentInfo.paymentMethod, shiftId,
  };
  queue(db, storeId, "ORDER_CREATE", orderId, { ...result, id: orderId, customer_id: orderInput.customerId, customer_name: orderInput.customerName, staff_id: orderInput.staffId, items });
  for (const log of inventoryLogs) queue(db, storeId, "INVENTORY_ADJUST", log.id, log);
  audit(db, storeId, orderInput.staffId, "checkout.completed", "order", orderId, { totalMinor, itemCount: items.length, paymentMethod: paymentInfo.paymentMethod, splitCount: payments.length, creditBalanceDueMinor: paymentInfo.creditBalanceDueMinor });
  saveResult(db, { storeId, requestId, operation: "checkout", entityId: orderId, result });
  return result;
}

function returnAllocation(db, storeId, orderId, requestedItems) {
  const order = db.prepare("SELECT id,customer_id,customer_name,status FROM orders WHERE id=? AND store_id=?").get(orderId, storeId);
  if (!order) throw new PosDomainError("ORDER_NOT_FOUND", "Original order was not found");
  const purchased = db.prepare("SELECT id,product_id,variant_id,variant_label,name,quantity,price,price_minor,total,total_minor,discount_amount_minor,unit,price_type FROM order_items WHERE order_id=? AND store_id=? ORDER BY created_at,id").all(orderId, storeId);
  if (purchased.length === 0) throw new PosDomainError("NO_RETURNABLE_ITEMS", "Original order has no returnable items");
  const already = new Map();
  for (const row of db.prepare("SELECT items_json FROM returns WHERE order_id=? AND store_id=? AND status='completed'").all(orderId, storeId)) {
    try {
      for (const item of JSON.parse(row.items_json || "[]")) {
        const key = item.orderItemId || item.order_item_id || `product:${item.productId || item.product_id}`;
        already.set(key, (already.get(key) || 0) + Number(item.quantity || 0));
      }
    } catch { /* legacy malformed rows cannot grant additional return allowance */ }
  }
  const allocations = [];
  for (const [index, input] of (requestedItems || []).entries()) {
    const requestedQuantity = quantity(input.quantity, `Return quantity for item ${index + 1}`);
    const orderItemId = input.orderItemId || input.order_item_id;
    const productId = input.productId || input.product_id;
    const candidates = orderItemId ? purchased.filter((row) => row.id === orderItemId) : purchased.filter((row) => row.product_id === productId);
    if (!candidates.length) throw new PosDomainError("ITEM_NOT_PURCHASED", `Return item ${index + 1} was not part of the original order`);
    let remainingRequest = requestedQuantity;
    for (const row of candidates) {
      const exactReturned = already.get(row.id) || 0;
      const legacyReturned = already.get(`product:${row.product_id}`) || 0;
      const available = Math.max(0, Number(row.quantity) - exactReturned - legacyReturned);
      const take = Math.min(available, remainingRequest);
      if (take > 0) {
        const grossUnitMinor = authoritativeMinor(row, "price_minor", "price");
        const netTotalMinor = authoritativeMinor(row, "total_minor", "total");
        const qty = Number(row.quantity || 1);
        const effectiveUnitMinor = qty > 0 && netTotalMinor < Math.round(grossUnitMinor * qty)
          ? Math.max(0, Math.round(netTotalMinor / qty))
          : grossUnitMinor;
        allocations.push({ orderItemId: row.id, productId: row.product_id, variantId: row.variant_id || null, variantLabel: row.variant_label || null, name: row.name, quantity: take, priceMinor: effectiveUnitMinor, unit: row.unit || null, priceType: row.price_type || "retail" });
        already.set(row.id, exactReturned + take);
        remainingRequest -= take;
      }
      if (remainingRequest <= 1e-9) break;
    }
    if (remainingRequest > 1e-9) throw new PosDomainError("RETURN_EXCEEDS_PURCHASE", `Return quantity exceeds the remaining quantity for ${candidates[0].name}`);
  }
  if (!allocations.length) throw new PosDomainError("INVALID_ITEMS", "Return must include at least one item");
  return { order, purchased, allocations };
}

function addReturnedStock(db, storeId, staffId, sourceId, allocations, actionType) {
  const grouped = new Map();
  for (const line of allocations) {
    if (!line.productId) continue; // custom non-inventory items have no stock to restock
    const key = `${line.productId}::${line.variantId || ""}`;
    const existing = grouped.get(key) || { productId: line.productId, variantId: line.variantId || null, variantLabel: line.variantLabel || null, quantity: 0 };
    existing.quantity += line.quantity;
    grouped.set(key, existing);
  }
  const logs = [];
  for (const { productId, variantId, variantLabel, quantity: returnedQuantity } of grouped.values()) {
    const product = db.prepare("SELECT stock,track_stock FROM products WHERE id=? AND store_id=?").get(productId, storeId);
    if (!product) throw new PosDomainError("PRODUCT_NOT_FOUND", `Returned product ${productId} no longer exists`);
    if (product.track_stock === 0) continue; // menu dishes: made to order, no stock movement
    const previousStock = Number(product.stock || 0);
    if (variantId) {
      db.prepare("UPDATE product_variants SET stock=stock+? WHERE id=? AND product_id=? AND store_id=?").run(returnedQuantity, variantId, productId, storeId);
    }
    db.prepare("UPDATE products SET stock=stock+? WHERE id=? AND store_id=?").run(returnedQuantity, productId, storeId);
    const baseReason = `${actionType === "return" ? "Return" : "Exchange return"} #${String(sourceId).slice(0, 8)}`;
    const log = {
      id: crypto.randomUUID(),
      store_id: storeId,
      product_id: productId,
      action_type: actionType,
      quantity: returnedQuantity,
      previous_stock: previousStock,
      current_stock: previousStock + returnedQuantity,
      reason: variantLabel ? `${baseReason} (${variantLabel})` : baseReason,
      staff_id: staffId || null,
    };
    db.prepare("INSERT INTO inventory_logs (id,store_id,product_id,action_type,quantity,previous_stock,current_stock,reason,staff_id) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(log.id, storeId, productId, actionType, returnedQuantity, log.previous_stock, log.current_stock, log.reason, log.staff_id);
    logs.push(log);
  }
  return logs;
}

function orderReturnStatus(db, storeId, orderId, purchased) {
  const totalPurchased = purchased.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  let totalReturned = 0;
  for (const row of db.prepare("SELECT items_json FROM returns WHERE order_id=? AND store_id=? AND status='completed'").all(orderId, storeId)) {
    try { totalReturned += JSON.parse(row.items_json || "[]").reduce((sum, item) => sum + Number(item.quantity || 0), 0); } catch { /* ignore malformed history */ }
  }
  return totalReturned + 1e-9 >= totalPurchased ? "returned" : "partially_returned";
}

function recordReturn(db, payload) {
  const storeId = requiredId(payload.storeId || "default", "storeId");
  const requestId = requiredId(payload.requestId || payload.id, "requestId");
  const returnId = requiredId(payload.returnId || payload.id || requestId, "returnId");
  const orderId = requiredId(payload.orderId, "orderId");
  const replay = getSavedResult(db, storeId, requestId, "return");
  if (replay) return replay;
  const balanceOutcome = payload.balanceOutcome || "cash_refund";
  if (!["cash_refund", "store_credit"].includes(balanceOutcome)) throw new PosDomainError("INVALID_BALANCE_OUTCOME", "Refund outcome must be cash refund or store credit");
  const { order, purchased, allocations } = returnAllocation(db, storeId, orderId, payload.items);
  const returnValueMinor = allocations.reduce((sum, line) => sum + Math.round(line.priceMinor * line.quantity), 0);
  const items = allocations.map((line) => ({ ...line, price: fromMinor(line.priceMinor), total: fromMinor(Math.round(line.priceMinor * line.quantity)) }));
  const inventoryLogs = addReturnedStock(db, storeId, payload.staffId, returnId, allocations, "return");
  const shiftId = getActiveShiftId(db, storeId);
  db.prepare("INSERT INTO returns (id,store_id,order_id,return_value,return_value_minor,items_json,status,balance_outcome,amount_due,amount_due_minor,remaining_balance,remaining_balance_minor,shift_id) VALUES (?,?,?,?,?,?,'completed',?,0,0,0,0,?)")
    .run(returnId, storeId, orderId, fromMinor(returnValueMinor), returnValueMinor, JSON.stringify(items), balanceOutcome, shiftId);
  const status = orderReturnStatus(db, storeId, orderId, purchased);
  db.prepare("UPDATE orders SET status=? WHERE id=? AND store_id=?").run(status, orderId, storeId);
  let customerCreditLog = null;
  if (balanceOutcome === "store_credit") {
    if (!order.customer_id) throw new PosDomainError("CUSTOMER_REQUIRED", "Store credit requires a saved customer");
    const customer = db.prepare("SELECT store_credit_balance,store_credit_balance_minor FROM customers WHERE id=? AND store_id=?").get(order.customer_id, storeId);
    if (!customer) throw new PosDomainError("CUSTOMER_NOT_FOUND", "Order customer was not found");
    const nextBalanceMinor = authoritativeMinor(customer, "store_credit_balance_minor", "store_credit_balance") + returnValueMinor;
    db.prepare("UPDATE customers SET store_credit_balance=?,store_credit_balance_minor=? WHERE id=? AND store_id=?").run(fromMinor(nextBalanceMinor), nextBalanceMinor, order.customer_id, storeId);
    customerCreditLog = { id: crypto.randomUUID(), store_id: storeId, customer_id: order.customer_id, source_type: "return_refund", source_id: returnId, order_id: orderId, amount: fromMinor(returnValueMinor), amount_minor: returnValueMinor, balance_after: fromMinor(nextBalanceMinor), balance_after_minor: nextBalanceMinor, note: `Return credit from Order #${String(orderId).slice(0, 8)}` };
    db.prepare("INSERT INTO customer_credit_logs (id,store_id,customer_id,source_type,source_id,order_id,amount,balance_after,note,amount_minor,balance_after_minor) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(customerCreditLog.id, storeId, order.customer_id, customerCreditLog.source_type, returnId, orderId, customerCreditLog.amount, customerCreditLog.balance_after, customerCreditLog.note, returnValueMinor, nextBalanceMinor);
  }
  const result = { id: returnId, returnId, success: true, orderId, value: fromMinor(returnValueMinor), items, status, balanceOutcome, inventoryLogs, customerCreditLog };
  queue(db, storeId, "ORDER_RETURN", returnId, { id: returnId, order_id: orderId, return_value: result.value, items, status: "completed", balance_outcome: balanceOutcome });
  queue(db, storeId, "ORDER_UPDATE", orderId, { id: orderId, status });
  for (const log of inventoryLogs) queue(db, storeId, "INVENTORY_ADJUST", log.id, log);
  if (customerCreditLog) queue(db, storeId, "CUSTOMER_CREDIT_LOG", customerCreditLog.id, customerCreditLog);
  audit(db, storeId, payload.staffId, "return.completed", "return", returnId, { orderId, returnValueMinor, balanceOutcome, status });
  saveResult(db, { storeId, requestId, operation: "return", entityId: returnId, result });
  return result;
}

function exchange(db, payload) {
  const storeId = requiredId(payload.storeId || "default", "storeId");
  const requestId = requiredId(payload.requestId || payload.replacementOrderId, "requestId");
  const replacementOrderId = requiredId(payload.replacementOrderId || requestId, "replacementOrderId");
  const returnId = requiredId(payload.returnId || `return-${replacementOrderId}`, "returnId");
  const originalOrderId = requiredId(payload.originalOrderId, "originalOrderId");
  const replay = getSavedResult(db, storeId, requestId, "exchange");
  if (replay) return replay;
  const paymentMethod = payload.paymentMethod || "cash";
  if (paymentMethod !== "exchange" && !PAYMENT_METHODS.has(paymentMethod)) throw new PosDomainError("INVALID_PAYMENT_METHOD", "Unsupported payment method");
  const balanceOutcome = payload.balanceOutcome || "none";
  if (!BALANCE_OUTCOMES.has(balanceOutcome)) throw new PosDomainError("INVALID_BALANCE_OUTCOME", "Unsupported exchange balance outcome");
  const { order, purchased, allocations } = returnAllocation(db, storeId, originalOrderId, payload.returnedItems);
  const returnCreditMinor = allocations.reduce((sum, line) => sum + Math.round(line.priceMinor * line.quantity), 0);
  const returnedItems = allocations.map((line) => ({ ...line, price: fromMinor(line.priceMinor), total: fromMinor(Math.round(line.priceMinor * line.quantity)) }));
  const returnLogs = addReturnedStock(db, storeId, payload.staffId, returnId, allocations, "exchange_return");
  const sale = calculateSaleLines(db, { storeId, items: payload.replacementItems, discountType: payload.discountType || "fixed", discountValue: payload.discountValue || 0, taxEnabled: payload.taxEnabled });
  const amountDueMinor = Math.max(0, sale.totalBeforeCreditMinor - returnCreditMinor);
  const remainingBalanceMinor = Math.max(0, returnCreditMinor - sale.totalBeforeCreditMinor);
  const effectiveOutcome = amountDueMinor > 0 ? "extra_paid" : remainingBalanceMinor > 0 ? balanceOutcome : "none";
  if (remainingBalanceMinor > 0 && !["cash_refund", "store_credit"].includes(effectiveOutcome)) throw new PosDomainError("BALANCE_OUTCOME_REQUIRED", "Choose cash refund or store credit for the remaining exchange balance");
  if (remainingBalanceMinor > 0 && effectiveOutcome === "store_credit" && !order.customer_id) throw new PosDomainError("CUSTOMER_REQUIRED", "Store credit requires a saved customer");
  const shiftId = getActiveShiftId(db, storeId);
  const orderInput = { orderId: replacementOrderId, storeId, staffId: payload.staffId, customerId: order.customer_id, customerName: order.customer_name, paymentMethod: amountDueMinor > 0 ? paymentMethod : "exchange", shiftId };
  const paymentInfo = amountDueMinor > 0 ? normalizePayments(null, paymentMethod, amountDueMinor, order.customer_id) : null;
  insertOrder(db, orderInput, sale, amountDueMinor, Math.min(returnCreditMinor, sale.totalBeforeCreditMinor), originalOrderId, returnedItems, paymentInfo);
  const saleLogs = applyStockSale(db, storeId, payload.staffId, replacementOrderId, sale.lines, "exchange_sale");
  db.prepare("INSERT INTO returns (id,store_id,order_id,replacement_order_id,return_value,return_value_minor,items_json,status,balance_outcome,amount_due,amount_due_minor,remaining_balance,remaining_balance_minor,shift_id) VALUES (?,?,?,?,?,?,?,'completed',?,?,?,?,?,?)")
    .run(returnId, storeId, originalOrderId, replacementOrderId, fromMinor(returnCreditMinor), returnCreditMinor, JSON.stringify(returnedItems), effectiveOutcome, fromMinor(amountDueMinor), amountDueMinor, fromMinor(remainingBalanceMinor), remainingBalanceMinor, shiftId);
  const originalStatus = orderReturnStatus(db, storeId, originalOrderId, purchased);
  db.prepare("UPDATE orders SET status=? WHERE id=? AND store_id=?").run(originalStatus, originalOrderId, storeId);
  let customerCreditLog = null;
  if (effectiveOutcome === "store_credit" && remainingBalanceMinor > 0) {
    const customer = db.prepare("SELECT store_credit_balance,store_credit_balance_minor FROM customers WHERE id=? AND store_id=?").get(order.customer_id, storeId);
    const nextBalanceMinor = authoritativeMinor(customer, "store_credit_balance_minor", "store_credit_balance") + remainingBalanceMinor;
    db.prepare("UPDATE customers SET store_credit_balance=?,store_credit_balance_minor=? WHERE id=? AND store_id=?").run(fromMinor(nextBalanceMinor), nextBalanceMinor, order.customer_id, storeId);
    customerCreditLog = { id: crypto.randomUUID(), store_id: storeId, customer_id: order.customer_id, source_type: "exchange_remaining_balance", source_id: returnId, order_id: replacementOrderId, amount: fromMinor(remainingBalanceMinor), amount_minor: remainingBalanceMinor, balance_after: fromMinor(nextBalanceMinor), balance_after_minor: nextBalanceMinor, note: `Remaining exchange balance from Order #${String(originalOrderId).slice(0, 8)}` };
    db.prepare("INSERT INTO customer_credit_logs (id,store_id,customer_id,source_type,source_id,order_id,amount,balance_after,note,amount_minor,balance_after_minor) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(customerCreditLog.id, storeId, order.customer_id, customerCreditLog.source_type, returnId, replacementOrderId, customerCreditLog.amount, customerCreditLog.balance_after, customerCreditLog.note, remainingBalanceMinor, nextBalanceMinor);
  }
  const items = sale.lines.map((line) => ({ id: line.id, productId: line.productId, variantId: line.variantId || null, variantLabel: line.variantLabel || null, name: line.name, price: fromMinor(line.priceMinor), quantity: line.quantity, total: fromMinor(line.totalMinor), priceType: line.priceType, unit: line.unit, taxRate: line.taxRate, tax: fromMinor(line.taxMinor) }));
  const inventoryLogs = [...returnLogs, ...saleLogs];
  const result = { id: replacementOrderId, success: true, returnId, replacementOrderId, originalOrderId, items, returnedItems, subtotal: fromMinor(sale.subtotalMinor), discount: fromMinor(sale.discountMinor), tax: fromMinor(sale.taxMinor), total: fromMinor(amountDueMinor), value: fromMinor(returnCreditMinor), returnCredit: fromMinor(returnCreditMinor), amountDue: fromMinor(amountDueMinor), remainingBalance: fromMinor(remainingBalanceMinor), balanceOutcome: effectiveOutcome, paymentMethod: orderInput.paymentMethod, inventoryLogs, customerCreditLog };
  queue(db, storeId, "ORDER_RETURN", returnId, { id: returnId, order_id: originalOrderId, replacement_order_id: replacementOrderId, return_value: result.value, items: returnedItems, balance_outcome: effectiveOutcome, amount_due: result.amountDue, remaining_balance: result.remainingBalance });
  queue(db, storeId, "ORDER_CREATE", replacementOrderId, { ...result, id: replacementOrderId, customer_id: order.customer_id, customer_name: order.customer_name, staff_id: payload.staffId, original_order_id: originalOrderId });
  queue(db, storeId, "ORDER_UPDATE", originalOrderId, { id: originalOrderId, status: originalStatus });
  for (const log of inventoryLogs) queue(db, storeId, "INVENTORY_ADJUST", log.id, log);
  if (customerCreditLog) queue(db, storeId, "CUSTOMER_CREDIT_LOG", customerCreditLog.id, customerCreditLog);
  audit(db, storeId, payload.staffId, "exchange.completed", "order", replacementOrderId, { originalOrderId, returnCreditMinor, amountDueMinor, remainingBalanceMinor, effectiveOutcome });
  saveResult(db, { storeId, requestId, operation: "exchange", entityId: replacementOrderId, result });
  return result;
}

function executePosCommand(db, command, payload) {
  if (command === "checkout") return checkout(db, payload);
  if (command === "return") return recordReturn(db, payload);
  if (command === "exchange") return exchange(db, payload);
  throw new PosDomainError("UNKNOWN_COMMAND", `Unknown POS domain command: ${command}`);
}

module.exports = { PosDomainError, executePosCommand, fromMinor, quantity, toMinor };
