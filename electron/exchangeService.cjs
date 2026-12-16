const crypto = require("node:crypto");
const { executePosCommand } = require("./posTransactionDomain.cjs");

function calculateExchangeTotals(returnedItems, replacementItems) {
  const returnCredit = returnedItems.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.price || 0), 0);
  const newItemsTotal = replacementItems.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.price || 0), 0);
  return { returnCredit, newItemsTotal, amountDue: Math.max(0, newItemsTotal - returnCredit), remainingBalance: Math.max(0, returnCredit - newItemsTotal) };
}

async function finalizeExchange(db, input) {
  const replacementOrderId = input.replacementOrderId || crypto.randomUUID();
  const payload = {
    requestId: input.requestId || replacementOrderId,
    replacementOrderId,
    returnId: input.returnId || input.id,
    originalOrderId: input.originalOrderId,
    storeId: input.storeId || "default",
    staffId: input.staffId || null,
    returnedItems: (input.returnedItems || []).map((item) => ({ orderItemId: item.orderItemId, productId: item.productId || item.product_id, quantity: item.quantity })),
    replacementItems: (input.replacementItems || []).map((item) => ({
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
    paymentMethod: input.paymentMethod || "cash",
    balanceOutcome: input.balanceOutcome || "none",
    discountType: input.discountType || "fixed",
    discountValue: input.discountValue || 0,
    taxEnabled: input.taxEnabled || false,
  };
  if (typeof db.posCommand === "function") return db.posCommand("exchange", payload);
  if (db.raw) {
    const transaction = db.raw.transaction(() => executePosCommand(db.raw, "exchange", payload));
    return transaction();
  }
  throw new Error("Database does not support authoritative POS commands");
}

module.exports = { calculateExchangeTotals, finalizeExchange };
