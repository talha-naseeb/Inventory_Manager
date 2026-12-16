import React, { useEffect, useMemo, useState } from "react";
import { X, RotateCcw, ArrowRight, Minus, Plus, CheckSquare, Square, Banknote, Wallet, AlertCircle } from "lucide-react";
import { Button } from "../ui/Button";
import { usePOSStore } from "../../store/usePOSStore";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { OverridePinModal } from "./OverridePinModal";
import { formatIpcError, isPermissionLimitError } from "../../lib/permissionErrors";
import type { Order } from "../../types";

interface ReturnExchangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order;
  orderReturns?: Array<{ items_json: string }>;
  onComplete: (type: "refund" | "exchange", value: number) => void;
}

export const ReturnExchangeModal: React.FC<ReturnExchangeModalProps> = ({ isOpen, onClose, order, orderReturns = [], onComplete }) => {
  const [selectedType, setSelectedType] = useState<"refund" | "exchange">("exchange");
  const [balanceOutcome, setBalanceOutcome] = useState<"cash_refund" | "store_credit">("cash_refund");
  const [returnItems, setReturnItems] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState<string | null>(null);
  const startExchangeDraft = usePOSStore((state) => state.startExchangeDraft);
  const clearCart = usePOSStore((state) => state.clearCart);
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency;
  const hasSavedCustomer = Boolean(order.customerId);

  const returnedQuantityByProduct = useMemo(
    () =>
      orderReturns.reduce<Record<string, number>>((acc, ret) => {
        try {
          const items = JSON.parse(ret.items_json || "[]");
          for (const item of items) {
            const productId = item.productId || item.product_id;
            if (productId) acc[productId] = (acc[productId] || 0) + Number(item.quantity || 0);
          }
        } catch {
          return acc;
        }
        return acc;
      }, {}),
    [orderReturns],
  );

  const returnableItems = useMemo(
    () =>
      order.items
        .map((item) => {
          if (!item.productId) return null;
          const alreadyReturned = returnedQuantityByProduct[item.productId] || 0;
          const remainingQty = Math.max(0, item.quantity - alreadyReturned);
          if (remainingQty <= 0) return null;
          return { ...item, productId: item.productId, remainingQty };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null),
    [order.items, returnedQuantityByProduct],
  );

  // Reset state whenever modal opens for an order; auto-select if only 1 returnable item exists
  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setBalanceOutcome("cash_refund");
    if (returnableItems.length === 1) {
      const only = returnableItems[0];
      setReturnItems({ [only.productId]: only.remainingQty });
    } else {
      setReturnItems({});
    }
  }, [isOpen, order.id, returnableItems]);

  const setItemQty = (productId: string, max: number, nextQty: number) => {
    const clamped = Math.max(0, Math.min(max, Number.isFinite(nextQty) ? Math.floor(nextQty) : 0));
    setErrorMessage(null);
    setReturnItems((prev) => ({ ...prev, [productId]: clamped }));
  };

  const handleToggleItem = (productId: string, max: number) => {
    const current = returnItems[productId] || 0;
    setItemQty(productId, max, current > 0 ? 0 : max);
  };

  const handleSelectAll = () => {
    setErrorMessage(null);
    const next: Record<string, number> = {};
    for (const item of returnableItems) {
      next[item.productId] = item.remainingQty;
    }
    setReturnItems(next);
  };

  const handleClearAll = () => {
    setErrorMessage(null);
    setReturnItems({});
  };

  const selectedCount = returnableItems.filter((item) => (returnItems[item.productId] || 0) > 0).length;
  const allSelected = returnableItems.length > 0 && returnableItems.every((item) => (returnItems[item.productId] || 0) === item.remainingQty);

  const returnTotal = returnableItems.reduce((sum, item) => {
    const returnQty = returnItems[item.productId] || 0;
    return sum + returnQty * item.price;
  }, 0);

  const buildReturnItems = () =>
    returnableItems
      .filter((item) => (returnItems[item.productId] || 0) > 0)
      .map((item) => ({
        id: `ret-${item.productId}-${crypto.randomUUID()}`,
        productId: item.productId,
        name: item.name,
        quantity: returnItems[item.productId],
        price: item.price,
        total: returnItems[item.productId] * item.price,
        unit: item.unit,
        priceType: item.priceType || "retail",
      }));

  const submitRefund = async (overridePin?: string) => {
    const itemsToRecord = buildReturnItems();
    const { dbService } = await import("../../services/database");
    const result = await dbService.recordReturn({
      requestId: crypto.randomUUID(),
      returnId: crypto.randomUUID(),
      orderId: order.id,
      balanceOutcome: hasSavedCustomer ? balanceOutcome : "cash_refund",
      items: itemsToRecord,
      ...(overridePin ? { overridePin } : {}),
    });
    if (!result?.success) throw new Error(result?.error || "Return failed");
    setOverrideReason(null);
    onComplete(selectedType, returnTotal);
    onClose();
  };

  const handleComplete = async () => {
    if (returnTotal <= 0 || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      if (selectedType === "exchange") {
        clearCart();
        startExchangeDraft({
          originalOrderId: order.id,
          customerId: order.customerId || null,
          customerName: order.customerName || "Cash Customer",
          returnedItems: buildReturnItems() as any,
          returnCredit: returnTotal,
        });
        onComplete(selectedType, returnTotal);
        onClose();
        return;
      }

      await submitRefund();
    } catch (error: any) {
      if (isPermissionLimitError(error)) {
        setOverrideReason(formatIpcError(error, "Refund requires manager override."));
        return;
      }
      console.error("Failed to save return record:", error);
      setErrorMessage(formatIpcError(error, "Error saving return record."));
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4'>
      <div className='bg-white dark:bg-dark-surface rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col border border-slate-200 dark:border-dark-border'>
        <div className='p-5 border-b border-slate-200 dark:border-dark-border flex justify-between items-center'>
          <div>
            <h2 className='text-xl font-bold text-slate-900 dark:text-white'>Return / Exchange</h2>
            <p className='text-xs text-slate-500 dark:text-slate-400 mt-0.5'>
              Order #{order.id.slice(0, 8)} • {order.customerName || "Cash Customer"}
            </p>
          </div>
          <button onClick={onClose} className='p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'>
            <X size={20} />
          </button>
        </div>

        <div className='p-5 flex-1 overflow-y-auto space-y-5'>
          {/* Action Type Toggle */}
          <div className='grid grid-cols-2 gap-3'>
            <button
              type='button'
              onClick={() => setSelectedType("exchange")}
              className={cn(
                "p-3.5 rounded-2xl border-2 transition-all flex items-center justify-center gap-2.5 cursor-pointer",
                selectedType === "exchange"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-slate-200 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600",
              )}
            >
              <RotateCcw size={18} className='text-primary' />
              <span className='font-bold text-sm'>Exchange</span>
            </button>
            <button
              type='button'
              onClick={() => setSelectedType("refund")}
              className={cn(
                "p-3.5 rounded-2xl border-2 transition-all flex items-center justify-center gap-2.5 cursor-pointer",
                selectedType === "refund"
                  ? "border-rose-500 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300"
                  : "border-slate-200 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600",
              )}
            >
              <ArrowRight size={18} className='text-rose-500' />
              <span className='font-bold text-sm'>Refund</span>
            </button>
          </div>

          {/* Refund Payout Method */}
          {selectedType === "refund" && (
            <div className='p-3.5 rounded-xl bg-slate-50 dark:bg-dark-bg/70 border border-slate-200 dark:border-dark-border space-y-2'>
              <p className='text-[10px] font-black uppercase tracking-wider text-slate-400'>Refund Method</p>
              <div className='grid grid-cols-2 gap-2.5'>
                <button
                  type='button'
                  onClick={() => setBalanceOutcome("cash_refund")}
                  className={cn(
                    "px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer",
                    balanceOutcome === "cash_refund"
                      ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-slate-600 dark:text-slate-300",
                  )}
                >
                  <Banknote size={15} /> Cash Refund
                </button>
                <button
                  type='button'
                  disabled={!hasSavedCustomer}
                  onClick={() => hasSavedCustomer && setBalanceOutcome("store_credit")}
                  title={hasSavedCustomer ? "Add refund to customer store credit" : "Store credit requires a saved customer"}
                  className={cn(
                    "px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all",
                    !hasSavedCustomer
                      ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-dark-border bg-slate-100 dark:bg-slate-800/50 text-slate-400"
                      : balanceOutcome === "store_credit"
                        ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                        : "border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-slate-600 dark:text-slate-300 cursor-pointer",
                  )}
                >
                  <Wallet size={15} /> Store Credit {!hasSavedCustomer && "(Saved only)"}
                </button>
              </div>
            </div>
          )}

          {/* Items Selection */}
          <div className='space-y-2.5'>
            <div className='flex items-center justify-between'>
              <p className='text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400'>
                Select Items ({selectedCount}/{returnableItems.length})
              </p>
              {returnableItems.length > 0 && (
                <div className='flex items-center gap-2'>
                  <button
                    type='button'
                    onClick={allSelected ? handleClearAll : handleSelectAll}
                    className='text-xs font-bold text-primary hover:underline cursor-pointer'
                  >
                    {allSelected ? "Clear All" : "Return All"}
                  </button>
                </div>
              )}
            </div>

            {returnableItems.length === 0 ? (
              <div className='p-6 text-center rounded-xl border border-dashed border-slate-200 dark:border-dark-border text-sm text-slate-400'>
                All items from this order have already been returned.
              </div>
            ) : (
              returnableItems.map((item) => {
                const qty = returnItems[item.productId] || 0;
                const isSelected = qty > 0;
                const lineRefund = qty * item.price;
                return (
                  <div
                    key={item.productId}
                    onClick={() => handleToggleItem(item.productId, item.remainingQty)}
                    className={cn(
                      "p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer select-none",
                      isSelected
                        ? "border-primary/60 bg-primary/5 dark:bg-primary/10 shadow-sm"
                        : "border-slate-200 dark:border-dark-border bg-slate-50 dark:bg-dark-bg/70 hover:border-slate-300 dark:hover:border-slate-600",
                    )}
                  >
                    <div className='flex items-center gap-3 min-w-0 flex-1'>
                      <span className={cn("shrink-0", isSelected ? "text-primary" : "text-slate-400")}>
                        {isSelected ? <CheckSquare size={20} /> : <Square size={20} />}
                      </span>
                      <div className='min-w-0'>
                        <p className='text-sm font-bold text-slate-900 dark:text-white truncate'>{item.name}</p>
                        <p className='text-xs text-slate-500 dark:text-slate-400'>
                          {currency} {item.price.toFixed(2)} • {item.remainingQty} of {item.quantity} returnable
                        </p>
                      </div>
                    </div>

                    <div className='flex items-center gap-3 shrink-0' onClick={(e) => e.stopPropagation()}>
                      {isSelected && (
                        <span className='text-xs font-bold text-primary tabular-nums hidden sm:inline'>
                          {currency} {lineRefund.toFixed(2)}
                        </span>
                      )}
                      <div className='flex items-center gap-1 bg-white dark:bg-dark-surface p-1 rounded-xl border border-slate-200 dark:border-dark-border text-slate-900 dark:text-white'>
                        <button
                          type='button'
                          onClick={() => setItemQty(item.productId, item.remainingQty, qty - 1)}
                          disabled={qty <= 0}
                          className='p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer'
                          aria-label='Decrease return quantity'
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          type='number'
                          min={0}
                          max={item.remainingQty}
                          value={qty}
                          onChange={(e) => setItemQty(item.productId, item.remainingQty, Number(e.target.value))}
                          className='w-10 text-center text-sm font-bold tabular-nums bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
                          aria-label={`Return quantity for ${item.name}`}
                        />
                        <button
                          type='button'
                          onClick={() => setItemQty(item.productId, item.remainingQty, qty + 1)}
                          disabled={qty >= item.remainingQty}
                          className='p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer'
                          aria-label='Increase return quantity'
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {errorMessage && (
            <div className='p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2'>
              <AlertCircle size={16} className='shrink-0' />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className='p-5 border-t border-slate-200 dark:border-dark-border bg-slate-50 dark:bg-dark-bg/80 flex items-center justify-between gap-4'>
          <div>
            <p className='text-[11px] text-slate-500 dark:text-slate-400 uppercase font-black'>
              {selectedType === "exchange" ? "Exchange Credit" : balanceOutcome === "store_credit" ? "Store Credit Refund" : "Cash Refund"}
            </p>
            <p className='text-2xl font-black text-primary tabular-nums'>
              {currency} {returnTotal.toFixed(2)}
            </p>
          </div>
          <Button onClick={handleComplete} disabled={returnTotal <= 0 || submitting} className='bg-primary text-white font-bold h-12 px-7'>
            {submitting ? "Processing..." : selectedType === "exchange" ? "Continue To POS" : "Complete Refund"}
          </Button>
        </div>
      </div>
      <OverridePinModal
        isOpen={Boolean(overrideReason)}
        reason={overrideReason || ""}
        actionLabel='Approve Refund'
        onCancel={() => setOverrideReason(null)}
        onConfirm={(pin) => submitRefund(pin)}
      />
    </div>
  );
};
