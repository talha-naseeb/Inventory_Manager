import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, CreditCard, Banknote, Building2, Smartphone, CheckCircle2, Leaf, Printer, Plus, Trash2, Split, AlertCircle } from "lucide-react";
import { Button } from "../ui/Button";
import { usePOSStore } from "../../store/usePOSStore";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { ReceiptPreview } from "./ReceiptPreview";
import { ProductImage } from "../ui/ProductImage";
import { OverridePinModal } from "./OverridePinModal";
import { formatIpcError, isPermissionLimitError } from "../../lib/permissionErrors";
import type { ExchangeBalanceOutcome, OrderItem, OrderPayment } from "../../types";

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialPaymentMethod?: "cash" | "card" | null;
}

type SingleMethod = "cash" | "card" | "bank" | "upi";

interface SplitRow {
  id: string;
  method: SingleMethod;
  amount: string;
  reference?: string;
}

const TENDER_METHODS: Array<{ id: SingleMethod; label: string; icon: React.ReactNode }> = [
  { id: "cash", label: "Cash", icon: <Banknote size={18} /> },
  { id: "card", label: "Card", icon: <CreditCard size={18} /> },
  { id: "bank", label: "Bank", icon: <Building2 size={18} /> },
  { id: "upi", label: "Digital / UPI", icon: <Smartphone size={18} /> },
];

export const CheckoutModal: React.FC<CheckoutModalProps> = ({ isOpen, onClose, onSuccess, initialPaymentMethod }) => {
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency;
  const [paymentMethod, setPaymentMethod] = useState<SingleMethod | null>(null);
  const [singleReference, setSingleReference] = useState("");
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitRow[]>([]);
  const [balanceOutcome, setBalanceOutcome] = useState<ExchangeBalanceOutcome>("none");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receiptSnapshot, setReceiptSnapshot] = useState<{
    items: OrderItem[];
    subtotal: number;
    discount: number;
    tax: number;
    total: number;
    customerName?: string;
    paymentMethod: string;
    payments?: OrderPayment[];
    creditBalanceDue?: number;
    changeDue?: number;
    orderNo: string;
    returnedItems?: OrderItem[];
    storeCreditUsed: number;
    exchangeCredit?: number;
    amountDue?: number;
    remainingBalance?: number;
    balanceOutcome?: ExchangeBalanceOutcome;
    originalOrderId?: string;
  } | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [overrideReason, setOverrideReason] = useState<string | null>(null);

  const { total, subtotal, discount, tax, customerName, customerId, cart, clearCart, completeOrder, exchangeDraft, getExchangeTotals } = usePOSStore();
  const exchangeTotals = getExchangeTotals();
  const requiresPayment = !exchangeDraft || exchangeTotals.amountDue > 0;
  const amountToPay = exchangeDraft ? exchangeTotals.amountDue : total;

  useEffect(() => {
    if (!isOpen) return;
    setPaymentMethod(initialPaymentMethod || "cash");
    setSingleReference("");
    setIsSplitMode(false);
    setSplitRows([{ id: crypto.randomUUID(), method: initialPaymentMethod || "cash", amount: amountToPay > 0 ? amountToPay.toFixed(2) : "", reference: "" }]);
    setBalanceOutcome("none");
    setErrorMsg(null);
    setOverrideReason(null);
  }, [isOpen, initialPaymentMethod, amountToPay]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isProcessing && !isSuccess && !overrideReason) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isProcessing, isSuccess, overrideReason, onClose]);

  const parsedSplitPayments: OrderPayment[] = splitRows
    .map((r) => ({
      method: r.method,
      amount: Math.round(parseFloat(r.amount || "0") * 100) / 100,
      ...(r.reference?.trim() ? { reference: r.reference.trim() } : {}),
    }))
    .filter((r) => Number.isFinite(r.amount) && r.amount > 0);

  const splitPaidTotal = Math.round(parsedSplitPayments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const splitRemaining = Math.max(0, Math.round((amountToPay - splitPaidTotal) * 100) / 100);
  const splitChange = Math.max(0, Math.round((splitPaidTotal - amountToPay) * 100) / 100);
  const canPartialCredit = Boolean(customerId) && splitRemaining > 0 && parsedSplitPayments.length > 0;

  const toggleSplitMode = () => {
    setErrorMsg(null);
    if (!isSplitMode) {
      const half = Math.round((amountToPay / 2) * 100) / 100;
      const rest = Math.max(0, Math.round((amountToPay - half) * 100) / 100);
      setSplitRows([
        { id: crypto.randomUUID(), method: paymentMethod || "cash", amount: half > 0 ? half.toFixed(2) : "" },
        { id: crypto.randomUUID(), method: paymentMethod === "card" ? "cash" : "card", amount: rest > 0 ? rest.toFixed(2) : "" },
      ]);
      setIsSplitMode(true);
    } else {
      setIsSplitMode(false);
    }
  };

  const addSplitRow = () => {
    setSplitRows((rows) => [
      ...rows,
      { id: crypto.randomUUID(), method: "card", amount: splitRemaining > 0 ? splitRemaining.toFixed(2) : "" },
    ]);
  };

  const updateSplitRow = (id: string, patch: Partial<SplitRow>) => {
    setErrorMsg(null);
    setSplitRows((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeSplitRow = (id: string) => {
    setSplitRows((rows) => (rows.length > 1 ? rows.filter((r) => r.id !== id) : rows));
  };

  const submitCheckout = async (overridePin?: string) => {
    setErrorMsg(null);
    if (requiresPayment && !isSplitMode && !paymentMethod) return;
    if (requiresPayment && isSplitMode) {
      if (parsedSplitPayments.length === 0) {
        setErrorMsg("Enter at least one payment amount greater than zero.");
        return;
      }
      if (splitRemaining > 0 && !customerId) {
        setErrorMsg("Walk-in cash customer must pay the full total. Select a saved customer for partial credit.");
        return;
      }
    }

    setIsProcessing(true);
    try {
      const { returnExchangeData, storeCredit } = usePOSStore.getState();
      const snapshotReturnedItems = exchangeDraft?.returnedItems ?? returnExchangeData;
      const useSplit = requiresPayment && isSplitMode && !exchangeDraft;
      const singlePayments: OrderPayment[] | undefined =
        requiresPayment && !isSplitMode && !exchangeDraft && paymentMethod && singleReference.trim() && amountToPay > 0
          ? [{ method: paymentMethod, amount: amountToPay, reference: singleReference.trim() }]
          : undefined;
      const effectivePayments = useSplit ? parsedSplitPayments : singlePayments;
      const finalPaymentMethod = !requiresPayment
        ? "exchange"
        : useSplit
          ? (new Set(parsedSplitPayments.map((p) => p.method)).size > 1 || splitRemaining > 0 ? "mixed" : parsedSplitPayments[0].method)
          : paymentMethod!;

      const snapshot = {
        items: cart.map((item) => ({ ...item })),
        subtotal,
        discount,
        tax,
        total,
        customerName: customerName || undefined,
        paymentMethod: finalPaymentMethod,
        payments: effectivePayments,
        creditBalanceDue: useSplit ? splitRemaining : 0,
        changeDue: useSplit ? splitChange : 0,
        returnedItems: snapshotReturnedItems ? snapshotReturnedItems.map((item) => ({ ...item })) : undefined,
        storeCreditUsed: storeCredit,
        exchangeCredit: exchangeDraft ? exchangeTotals.returnCredit : undefined,
        amountDue: exchangeDraft ? exchangeTotals.amountDue : undefined,
        remainingBalance: exchangeDraft ? exchangeTotals.remainingBalance : undefined,
        balanceOutcome: exchangeDraft ? balanceOutcome : undefined,
        originalOrderId: exchangeDraft?.originalOrderId,
      };
      const orderId = await completeOrder(finalPaymentMethod, {
        balanceOutcome,
        ...(effectivePayments && effectivePayments.length > 0 ? { payments: effectivePayments } : {}),
        ...(overridePin ? { overridePin } : {}),
      });
      setOverrideReason(null);
      setReceiptSnapshot({ ...snapshot, orderNo: orderId });
      setIsProcessing(false);
      setIsSuccess(true);
    } catch (error: any) {
      setIsProcessing(false);
      if (!overridePin && isPermissionLimitError(error)) {
        setOverrideReason(formatIpcError(error, "This action exceeds your permission limit."));
        return;
      }
      if (overridePin) {
        throw error;
      }
      console.error("Checkout failed:", error);
      setErrorMsg(formatIpcError(error, "Checkout failed. Please review payment details and try again."));
    }
  };

  const handleCheckout = () => void submitCheckout();

  const handleComplete = () => {
    onSuccess();
    clearCart();
    setReceiptSnapshot(null);
    setIsSuccess(false);
    setPaymentMethod(null);
    setIsSplitMode(false);
    setErrorMsg(null);
  };

  const handlePrint = () => {
    window.print();
    handleComplete();
  };

  if (!isOpen) return null;

  const isSubmitDisabled =
    isProcessing ||
    Boolean(exchangeDraft && exchangeTotals.remainingBalance > 0 && balanceOutcome === "none") ||
    (requiresPayment && !isSplitMode && !paymentMethod) ||
    (requiresPayment && isSplitMode && (parsedSplitPayments.length === 0 || (splitRemaining > 0 && !customerId)));

  return (
    <AnimatePresence>
      <div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm'>
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 16 }}
          transition={{ duration: 0.18 }}
          role='dialog'
          aria-modal='true'
          aria-label='Checkout'
          className='bg-white dark:bg-dark-surface w-full max-w-5xl max-h-[92vh] rounded-3xl overflow-hidden shadow-2xl border border-slate-200/80 dark:border-dark-border flex flex-col'
        >
          {isSuccess ? (
            <div className='p-8 flex flex-col items-center justify-center text-center space-y-6'>
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", damping: 14 }}
                className='w-16 h-16 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center'
              >
                <CheckCircle2 size={32} />
              </motion.div>
              <div className='space-y-1'>
                <h2 className='text-xl font-bold font-display text-slate-900 dark:text-white'>Payment Successful</h2>
                <p className='text-sm text-slate-500 dark:text-slate-400'>
                  {receiptSnapshot?.creditBalanceDue && receiptSnapshot.creditBalanceDue > 0
                    ? `Partial payment recorded. ${currency} ${receiptSnapshot.creditBalanceDue.toFixed(2)} added to customer credit balance.`
                    : "Order marked as completed. Choose an option below."}
                </p>
              </div>

              <div id='printable-receipt' className='bg-slate-50 dark:bg-slate-800/50 p-6 rounded-2xl overflow-auto max-h-87.5 scrollbar-hide border border-slate-100 dark:border-dark-border'>
                {receiptSnapshot && (
                  <ReceiptPreview
                    items={receiptSnapshot.items}
                    subtotal={receiptSnapshot.subtotal}
                    discount={receiptSnapshot.discount}
                    tax={receiptSnapshot.tax}
                    total={receiptSnapshot.total}
                    customerName={receiptSnapshot.customerName}
                    paymentMethod={receiptSnapshot.paymentMethod}
                    payments={receiptSnapshot.payments}
                    creditBalanceDue={receiptSnapshot.creditBalanceDue}
                    changeDue={receiptSnapshot.changeDue}
                    orderNo={receiptSnapshot.orderNo}
                    returnedItems={receiptSnapshot.returnedItems}
                    storeCreditUsed={receiptSnapshot.storeCreditUsed}
                    exchangeCredit={receiptSnapshot.exchangeCredit}
                    amountDue={receiptSnapshot.amountDue}
                    remainingBalance={receiptSnapshot.remainingBalance}
                    balanceOutcome={receiptSnapshot.balanceOutcome}
                    originalOrderId={receiptSnapshot.originalOrderId}
                  />
                )}
              </div>

              <div className='flex flex-col sm:flex-row gap-3 w-full max-w-sm'>
                <Button
                  variant='outline'
                  className='flex-1 min-h-[44px] gap-2 border-emerald-200 hover:bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:hover:bg-emerald-500/10 dark:text-emerald-400 cursor-pointer'
                  onClick={handleComplete}
                >
                  <Leaf size={16} />
                  <span>Go Green</span>
                </Button>
                <Button className='flex-1 min-h-[44px] gap-2 bg-primary hover:bg-primary/90 text-white cursor-pointer' onClick={handlePrint}>
                  <Printer size={16} />
                  <span>Print Receipt</span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className='px-8 py-5 border-b border-slate-100 dark:border-dark-border flex items-center justify-between'>
                <h2 className='text-2xl font-bold font-display text-slate-900 dark:text-white'>Checkout</h2>
                <button
                  type='button'
                  aria-label='Close checkout'
                  onClick={onClose}
                  className='min-h-[44px] min-w-[44px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors text-slate-500 cursor-pointer focus-visible:ring-2 focus-visible:ring-primary'
                >
                  <X size={22} />
                </button>
              </div>

              <div className='flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-dark-border text-slate-900 dark:text-white flex-1 overflow-y-auto'>
                {/* Order Summary */}
                <div className='flex-[1.15] p-7 md:p-8 flex flex-col justify-between space-y-6'>
                  <div className='space-y-4'>
                    <div className='flex justify-between items-start'>
                      <h3 className='font-bold text-xs uppercase tracking-wider text-slate-400'>Order Summary ({cart.length} {cart.length === 1 ? "item" : "items"})</h3>
                      {customerName && (
                        <div className='text-right'>
                          <span className='block text-[10px] text-slate-400 uppercase font-bold'>Customer</span>
                          <span className='text-sm font-bold text-primary'>{customerName}</span>
                        </div>
                      )}
                    </div>
                    <div className='space-y-3 max-h-80 overflow-y-auto pr-1 scrollbar-hide'>
                      {cart.map((item) => (
                        <div key={item.id} className='flex items-center justify-between text-sm gap-3 p-2.5 rounded-xl bg-slate-50/70 dark:bg-dark-bg/50 border border-slate-100 dark:border-dark-border'>
                          <div className='flex items-center gap-3 min-w-0'>
                            <ProductImage src={item.image} name={item.name} className='w-10 h-10 rounded-lg border border-slate-200/70 dark:border-dark-border shrink-0 text-[10px]' />
                            <div className='min-w-0'>
                              <p className='font-semibold text-slate-800 dark:text-slate-100 leading-snug'>{item.name}</p>
                              <p className='text-xs text-slate-400 tabular-nums'>
                                {item.quantity} × {currency} {item.price.toFixed(2)}
                              </p>
                            </div>
                          </div>
                          <span className='font-bold tabular-nums shrink-0 text-slate-900 dark:text-white'>
                            {currency} {item.total.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className='pt-5 border-t border-slate-100 dark:border-dark-border space-y-2.5'>
                    <div className='flex justify-between text-sm'>
                      <span className='text-slate-500'>Subtotal</span>
                      <span className='font-semibold tabular-nums'>
                        {currency} {subtotal.toFixed(2)}
                      </span>
                    </div>
                    {discount > 0 && (
                      <div className='flex justify-between text-sm text-emerald-600 dark:text-emerald-400 font-semibold'>
                        <span>Discount</span>
                        <span className='tabular-nums'>
                          -{currency} {discount.toFixed(2)}
                        </span>
                      </div>
                    )}
                    {tax > 0 && (
                      <div className='flex justify-between text-sm text-slate-500'>
                        <span>Tax</span>
                        <span className='font-semibold tabular-nums'>
                          {currency} {tax.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className='flex justify-between items-baseline text-2xl font-black font-display pt-3 border-t border-dashed border-slate-200 dark:border-dark-border'>
                      <span>{exchangeDraft ? "Amount Due" : "Total"}</span>
                      <span className='text-primary tabular-nums'>
                        {currency} {amountToPay.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Payment Methods */}
                <div className='flex-1 p-7 md:p-8 flex flex-col justify-between space-y-6'>
                  <div className='flex items-center justify-between gap-2'>
                    <h3 className='font-bold text-xs uppercase tracking-wider text-slate-400'>
                      {requiresPayment ? (isSplitMode ? "Split / Partial Payment" : "Payment Method") : "No Extra Payment Required"}
                    </h3>
                    {requiresPayment && !exchangeDraft && (
                      <button
                        type='button'
                        onClick={toggleSplitMode}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-primary",
                          isSplitMode
                            ? "bg-primary/10 border-primary text-primary"
                            : "border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300 hover:border-primary/50",
                        )}
                      >
                        <Split size={14} />
                        <span>{isSplitMode ? "Single Tender" : "Split Payment"}</span>
                      </button>
                    )}
                  </div>

                  {requiresPayment && !isSplitMode && (
                    <div className='space-y-3'>
                      <div className='grid grid-cols-2 gap-3'>
                        {TENDER_METHODS.map((method) => (
                          <button
                            key={method.id}
                            type='button'
                            onClick={() => {
                              setPaymentMethod(method.id);
                              setErrorMsg(null);
                            }}
                            className={cn(
                              "flex items-center gap-3 min-h-[64px] px-4 py-3.5 rounded-2xl border-2 transition-all text-left cursor-pointer focus-visible:ring-2 focus-visible:ring-primary",
                              paymentMethod === method.id
                                ? "border-primary bg-primary/5 text-primary"
                                : "border-slate-200/80 dark:border-dark-border hover:border-slate-300 dark:hover:border-slate-600",
                            )}
                          >
                            <div className={cn("p-2.5 rounded-xl shrink-0", paymentMethod === method.id ? "bg-primary text-white" : "bg-slate-100 dark:bg-slate-800")}>{method.icon}</div>
                            <span className='font-bold text-sm whitespace-nowrap'>{method.label}</span>
                          </button>
                        ))}
                      </div>
                      {paymentMethod && paymentMethod !== "cash" && !exchangeDraft && (
                        <input
                          type='text'
                          value={singleReference}
                          onChange={(e) => setSingleReference(e.target.value)}
                          placeholder={paymentMethod === "bank" ? "Bank name / transfer ref (optional)" : "Transaction / approval ref (optional)"}
                          className='w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40'
                        />
                      )}
                    </div>
                  )}

                  {requiresPayment && isSplitMode && (
                    <div className='space-y-3'>
                      <div className='space-y-2 max-h-52 overflow-y-auto pr-1'>
                        {splitRows.map((row, idx) => (
                          <div key={row.id} className='space-y-1.5'>
                            <div className='flex items-center gap-2'>
                              <select
                                aria-label={`Payment method ${idx + 1}`}
                                value={row.method}
                                onChange={(e) => updateSplitRow(row.id, { method: e.target.value as SingleMethod })}
                                className='h-11 px-2.5 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40'
                              >
                                {TENDER_METHODS.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                              </select>
                              <div className='relative flex-1'>
                                <span className='absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400'>{currency}</span>
                                <input
                                  type='number'
                                  min='0'
                                  step='0.01'
                                  placeholder='0.00'
                                  value={row.amount}
                                  onChange={(e) => updateSplitRow(row.id, { amount: e.target.value })}
                                  className='w-full h-11 pl-11 pr-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-sm font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40'
                                />
                              </div>
                              {splitRows.length > 1 && (
                                <button
                                  type='button'
                                  aria-label={`Remove split row ${idx + 1}`}
                                  onClick={() => removeSplitRow(row.id)}
                                  className='min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer'
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </div>
                            {row.method !== "cash" && (
                              <input
                                type='text'
                                value={row.reference || ""}
                                onChange={(e) => updateSplitRow(row.id, { reference: e.target.value })}
                                placeholder={row.method === "bank" ? "Bank name / transfer ref (optional)" : "Card / UPI ref (optional)"}
                                className='w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-[11px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/40'
                              />
                            )}
                          </div>
                        ))}
                      </div>

                      <button
                        type='button'
                        onClick={addSplitRow}
                        className='inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline cursor-pointer'
                      >
                        <Plus size={14} />
                        <span>Add tender row</span>
                      </button>

                      <div className='p-3 rounded-xl bg-slate-50 dark:bg-dark-bg/70 border border-slate-200/70 dark:border-dark-border space-y-1.5 text-xs'>
                        <div className='flex justify-between'>
                          <span className='text-slate-500 font-semibold'>Tendered</span>
                          <span className='font-bold tabular-nums'>
                            {currency} {splitPaidTotal.toFixed(2)}
                          </span>
                        </div>
                        {splitChange > 0 && (
                          <div className='flex justify-between text-emerald-600 dark:text-emerald-400 font-bold'>
                            <span>Change Due</span>
                            <span className='tabular-nums'>
                              {currency} {splitChange.toFixed(2)}
                            </span>
                          </div>
                        )}
                        {splitRemaining > 0 && (
                          <div className={cn("flex justify-between font-bold", canPartialCredit ? "text-amber-600 dark:text-amber-400" : "text-rose-600 dark:text-rose-400")}>
                            <span>{canPartialCredit ? "To Customer Credit" : "Remaining Due"}</span>
                            <span className='tabular-nums'>
                              {currency} {splitRemaining.toFixed(2)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {exchangeDraft && exchangeTotals.remainingBalance > 0 && (
                    <div className='space-y-2.5'>
                      <p className='text-xs font-bold uppercase tracking-wider text-slate-400'>Remaining Balance</p>
                      <div className='grid grid-cols-1 gap-2'>
                        <button
                          type='button'
                          onClick={() => setBalanceOutcome("cash_refund")}
                          className={cn(
                            "min-h-[44px] p-3 rounded-xl border text-left text-sm font-bold cursor-pointer",
                            balanceOutcome === "cash_refund" ? "border-primary bg-primary/5 text-primary" : "border-slate-200 dark:border-dark-border",
                          )}
                        >
                          Cash Refund: {currency} {exchangeTotals.remainingBalance.toFixed(2)}
                        </button>
                        <button
                          type='button'
                          onClick={() => setBalanceOutcome("store_credit")}
                          disabled={!customerId}
                          className={cn(
                            "min-h-[44px] p-3 rounded-xl border text-left text-sm font-bold disabled:opacity-40 cursor-pointer",
                            balanceOutcome === "store_credit" ? "border-primary bg-primary/5 text-primary" : "border-slate-200 dark:border-dark-border",
                          )}
                        >
                          Store Credit For Customer
                        </button>
                      </div>
                    </div>
                  )}

                  {errorMsg && (
                    <div role='alert' className='flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300'>
                      <AlertCircle size={16} className='shrink-0 mt-0.5' />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <Button className='w-full min-h-[56px] text-base font-bold rounded-2xl cursor-pointer' disabled={isSubmitDisabled} isLoading={isProcessing} onClick={handleCheckout}>
                    {canPartialCredit ? `Complete Partial Sale (${currency} ${splitPaidTotal.toFixed(2)})` : "Complete Sale"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </motion.div>
        <OverridePinModal
          isOpen={Boolean(overrideReason)}
          reason={overrideReason || ""}
          actionLabel='Approve & Complete Sale'
          onCancel={() => setOverrideReason(null)}
          onConfirm={(pin) => submitCheckout(pin)}
        />
      </div>
    </AnimatePresence>
  );
};
