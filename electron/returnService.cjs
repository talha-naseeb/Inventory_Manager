const crypto = require("node:crypto");
const { executePosCommand } = require("./posTransactionDomain.cjs");

async function recordReturn(db, input) {
  const returnId = input.returnId || input.id || crypto.randomUUID();
  const payload = {
    requestId: input.requestId || returnId,
    returnId,
    orderId: input.orderId,
    storeId: input.storeId || "default",
    staffId: input.staffId || null,
    balanceOutcome: input.balanceOutcome || "cash_refund",
    items: (input.items || []).map((item) => ({ orderItemId: item.orderItemId, productId: item.productId || item.product_id, quantity: item.quantity })),
  };
  if (typeof db.posCommand === "function") return db.posCommand("return", payload);
  if (db.raw) {
    const transaction = db.raw.transaction(() => executePosCommand(db.raw, "return", payload));
    return transaction();
  }
  throw new Error("Database does not support authoritative POS commands");
}

module.exports = { recordReturn };
