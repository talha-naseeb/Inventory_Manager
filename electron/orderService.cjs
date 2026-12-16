const crypto = require("node:crypto");
const { executePosCommand } = require("./posTransactionDomain.cjs");

function legacyCheckoutPayload(orderData) {
  return {
    requestId: orderData.requestId || orderData.id || crypto.randomUUID(),
    orderId: orderData.orderId || orderData.id,
    storeId: orderData.storeId || orderData.store_id || "default",
    staffId: orderData.staffId || orderData.staff_id || null,
    customerId: orderData.customerId || orderData.customer_id || null,
    customerName: orderData.customerName || orderData.customer_name || null,
    paymentMethod: orderData.paymentMethod || orderData.payment_method || "cash",
    discountType: orderData.discountType || "fixed",
    discountValue: orderData.discountValue ?? orderData.discount ?? 0,
    taxEnabled: orderData.taxEnabled ?? Number(orderData.tax || 0) > 0,
    storeCreditUsed: orderData.storeCreditUsed ?? orderData.store_credit_used ?? 0,
    ...(Array.isArray(orderData.payments) ? { payments: orderData.payments } : {}),
    items: (orderData.items || []).map((item) => ({
      productId: item.productId || item.product_id || null,
      ...(item.variantId || item.variant_id ? { variantId: item.variantId || item.variant_id } : {}),
      isCustom: Boolean(item.isCustom || item.is_custom),
      ...(item.name !== undefined ? { name: item.name } : {}),
      ...(item.price !== undefined ? { price: item.price } : {}),
      quantity: item.quantity,
      priceType: item.priceType || item.price_type || "retail",
      ...(item.discountAmount !== undefined ? { discountAmount: item.discountAmount } : {}),
      ...(item.taxExempt !== undefined ? { taxExempt: Boolean(item.taxExempt) } : {}),
    })),
  };
}

async function createOrder(db, orderData) {
  const payload = legacyCheckoutPayload(orderData);
  if (typeof db.posCommand === "function") return db.posCommand("checkout", payload);
  if (db.raw) {
    const transaction = db.raw.transaction(() => executePosCommand(db.raw, "checkout", payload));
    return transaction();
  }
  throw new Error("Database does not support authoritative POS commands");
}

module.exports = { createOrder, legacyCheckoutPayload };
