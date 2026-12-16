import React, { useEffect, useState, useCallback } from "react";
import { X, Wallet, ArrowDownCircle, ArrowUpCircle, Lock, Printer, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "../ui/Button";
import { useThemeStore } from "../../store/useThemeStore";
import { dbService } from "../../services/database";
import { cn } from "../../lib/utils";
import { OverridePinModal } from "./OverridePinModal";
import { formatIpcError, isPermissionLimitError } from "../../lib/permissionErrors";
import type { Shift, ShiftSummary } from "../../types";

interface ShiftModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeShift: Shift | null;
  onShiftChanged: (shift: Shift | null) => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({ isOpen, onClose, activeShift, onShiftChanged }) => {
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency;

  const [openingCash, setOpeningCash] = useState("0");
  const [notes, setNotes] = useState("");
  const [eventType, setEventType] = useState<"cash_in" | "paid_out">("paid_out");
  const [eventAmount, setEventAmount] = useState("");
  const [eventReason, setEventReason] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [closeNotes, setCloseNotes] = useState("");

  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [closedReport, setClosedReport] = useState<ShiftSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState<string | null>(null);

  const loadSummary = useCallback(async (shiftId: string) => {
    try {
      const data = await dbService.getShiftSummary(shiftId);
      setSummary(data);
      setCountedCash(data?.expectedCash !== undefined ? Number(data.expectedCash).toFixed(2) : "0.00");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load shift summary.");
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setOverrideReason(null);
    setClosedReport(null);
    setEventAmount("");
    setEventReason("");
    setCloseNotes("");
    if (!activeShift) {
      setSummary(null);
      setOpeningCash("0");
      setNotes("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && activeShift) {
      loadSummary(activeShift.id);
    }
  }, [isOpen, activeShift, loadSummary]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isLoading && !overrideReason) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isLoading, overrideReason, onClose]);

  if (!isOpen) return null;

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const amt = parseFloat(openingCash || "0");
    if (!Number.isFinite(amt) || amt < 0) {
      setErrorMsg("Enter a valid non-negative opening float.");
      return;
    }
    setIsLoading(true);
    try {
      const opened = await dbService.openShift(amt, notes.trim() || undefined);
      onShiftChanged(opened);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not open shift.");
    } finally {
      setIsLoading(false);
    }
  };

  const submitDrawerEvent = async (overridePin?: string) => {
    if (!activeShift) return;
    setErrorMsg(null);
    const amt = parseFloat(eventAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg("Enter a valid drawer event amount greater than zero.");
      return;
    }
    setIsLoading(true);
    try {
      await dbService.addShiftDrawerEvent(activeShift.id, eventType, amt, eventReason.trim() || undefined, overridePin);
      setOverrideReason(null);
      setEventAmount("");
      setEventReason("");
      await loadSummary(activeShift.id);
    } catch (err: any) {
      if (!overridePin && isPermissionLimitError(err)) {
        setOverrideReason(formatIpcError(err, "Opening the cash drawer requires manager approval."));
        return;
      }
      if (overridePin) throw err;
      setErrorMsg(formatIpcError(err, "Could not record cash drawer event."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitDrawerEvent();
  };

  const handleCloseShift = async () => {
    if (!activeShift) return;
    setErrorMsg(null);
    const counted = parseFloat(countedCash || "0");
    if (!Number.isFinite(counted) || counted < 0) {
      setErrorMsg("Enter a valid counted cash amount.");
      return;
    }
    setIsLoading(true);
    try {
      const finalSummary = await dbService.closeShift(activeShift.id, counted, closeNotes.trim() || undefined);
      setClosedReport(finalSummary);
      onShiftChanged(null);
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not close shift.");
    } finally {
      setIsLoading(false);
    }
  };

  const liveVariance = summary ? Math.round(((parseFloat(countedCash || "0") || 0) - summary.expectedCash) * 100) / 100 : 0;

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm'>
      <div
        role='dialog'
        aria-modal='true'
        aria-label='Cash Drawer and Shift Management'
        className='bg-white dark:bg-dark-surface w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200/80 dark:border-dark-border overflow-hidden text-slate-900 dark:text-white'
      >
        <div className='px-6 py-4 border-b border-slate-100 dark:border-dark-border flex items-center justify-between'>
          <div className='flex items-center gap-2.5'>
            <div className='p-2 rounded-xl bg-primary/10 text-primary'>
              <Wallet size={18} />
            </div>
            <div>
              <h2 className='text-lg font-bold font-display'>
                {closedReport ? "Shift Closed — Z-Report" : activeShift ? "Active Shift & Cash Drawer" : "Open Cash Drawer Shift"}
              </h2>
              {activeShift && !closedReport && (
                <p className='text-xs text-slate-500 dark:text-slate-400'>
                  Opened {new Date(activeShift.openedAt).toLocaleString()} {activeShift.staffName ? `· ${activeShift.staffName}` : ""}
                </p>
              )}
            </div>
          </div>
          <button
            type='button'
            aria-label='Close shift modal'
            onClick={onClose}
            className='min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer'
          >
            <X size={20} />
          </button>
        </div>

        <div className='p-6 max-h-[80vh] overflow-y-auto space-y-5'>
          {errorMsg && (
            <div role='alert' className='flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300'>
              <AlertCircle size={16} className='shrink-0 mt-0.5' />
              <span>{errorMsg}</span>
            </div>
          )}

          {closedReport ? (
            <div className='space-y-5'>
              <div className='flex items-center gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30'>
                <CheckCircle2 size={22} className='text-emerald-600 dark:text-emerald-400 shrink-0' />
                <div className='text-sm'>
                  <p className='font-bold text-emerald-800 dark:text-emerald-300'>Shift closed and recorded in audit log.</p>
                  <p className='text-xs text-emerald-700/80 dark:text-emerald-400/80'>
                    Variance: {currency} {(closedReport.shift.variance || 0).toFixed(2)}
                  </p>
                </div>
              </div>

              <div id='printable-receipt' className='p-5 rounded-xl bg-slate-50 dark:bg-dark-bg border border-slate-200 dark:border-dark-border font-mono text-xs space-y-2'>
                <div className='text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-2 mb-2'>
                  <p className='font-black text-sm uppercase'>{businessDetails.name}</p>
                  <p className='text-[10px] text-slate-500 uppercase'>Shift Z-Report · #{closedReport.shift.id.slice(0, 8)}</p>
                </div>
                {[
                  ["Orders", String(closedReport.orderCount)],
                  ["Total Sales", `${currency} ${closedReport.totalSales.toFixed(2)}`],
                  ["Cash Sales", `${currency} ${closedReport.payments.cash.toFixed(2)}`],
                  ["Card / Bank / UPI", `${currency} ${(closedReport.payments.card + closedReport.payments.bank + closedReport.payments.upi).toFixed(2)}`],
                  ["Customer Credit Due", `${currency} ${closedReport.creditBalanceDue.toFixed(2)}`],
                  ["Opening Float", `${currency} ${closedReport.shift.openingCash.toFixed(2)}`],
                  ["Cash In", `+ ${currency} ${closedReport.cashIn.toFixed(2)}`],
                  ["Paid Out", `- ${currency} ${closedReport.paidOut.toFixed(2)}`],
                  ["Cash Refunds", `- ${currency} ${closedReport.cashRefunds.toFixed(2)}`],
                  ["Expected Cash", `${currency} ${closedReport.expectedCash.toFixed(2)}`],
                  ["Counted Cash", `${currency} ${(closedReport.shift.countedCash ?? 0).toFixed(2)}`],
                  ["Variance (Over / Short)", `${currency} ${(closedReport.shift.variance || 0).toFixed(2)}`],
                ].map(([label, value]) => (
                  <div key={label} className='flex justify-between tabular-nums'>
                    <span className='text-slate-500'>{label}</span>
                    <span className='font-bold'>{value}</span>
                  </div>
                ))}
              </div>

              <div className='flex gap-3 justify-end'>
                <Button variant='outline' className='min-h-[44px] cursor-pointer' onClick={onClose}>
                  Done
                </Button>
                <Button className='min-h-[44px] gap-2 cursor-pointer' onClick={() => window.print()}>
                  <Printer size={16} />
                  <span>Print Z-Report</span>
                </Button>
              </div>
            </div>
          ) : !activeShift ? (
            <form onSubmit={handleOpenShift} className='space-y-4'>
              <div className='space-y-1.5'>
                <label className='block text-xs font-bold uppercase tracking-wider text-slate-500'>Opening Cash Float ({currency})</label>
                <input
                  type='number'
                  min='0'
                  step='0.01'
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  className='w-full h-12 px-4 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-base font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40'
                  required
                />
              </div>
              <div className='space-y-1.5'>
                <label className='block text-xs font-bold uppercase tracking-wider text-slate-500'>Notes (Optional)</label>
                <input
                  type='text'
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder='e.g. Morning counter float'
                  className='w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40'
                />
              </div>
              <div className='flex justify-end gap-3 pt-2'>
                <Button type='button' variant='outline' className='min-h-[44px] cursor-pointer' onClick={onClose}>
                  Cancel
                </Button>
                <Button type='submit' className='min-h-[44px] cursor-pointer' isLoading={isLoading}>
                  Open Shift
                </Button>
              </div>
            </form>
          ) : (
            <div className='space-y-5'>
              {/* Live Drawer Metrics */}
              {summary && (
                <div className='grid grid-cols-2 sm:grid-cols-4 gap-3'>
                  {[
                    { label: "Opening Float", value: `${currency} ${summary.shift.openingCash.toFixed(2)}` },
                    { label: "Cash Sales", value: `${currency} ${summary.payments.cash.toFixed(2)}` },
                    { label: "In / Out / Refund", value: `${currency} ${(summary.cashIn - summary.paidOut - summary.cashRefunds).toFixed(2)}` },
                    { label: "Expected Cash", value: `${currency} ${summary.expectedCash.toFixed(2)}`, highlight: true },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className={cn(
                        "p-3 rounded-xl border",
                        stat.highlight
                          ? "bg-primary/10 border-primary/30 text-primary"
                          : "bg-slate-50 dark:bg-dark-bg border-slate-200/70 dark:border-dark-border",
                      )}
                    >
                      <p className='text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400'>{stat.label}</p>
                      <p className='text-sm font-black tabular-nums mt-0.5'>{stat.value}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Cash In / Paid Out form */}
              <form onSubmit={handleAddEvent} className='p-4 rounded-xl bg-slate-50 dark:bg-dark-bg/70 border border-slate-200/70 dark:border-dark-border space-y-3'>
                <p className='text-xs font-bold uppercase tracking-wider text-slate-500'>Record Cash In / Paid Out</p>
                <div className='flex flex-col sm:flex-row gap-2'>
                  <div className='flex rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface p-1'>
                    <button
                      type='button'
                      onClick={() => setEventType("cash_in")}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer",
                        eventType === "cash_in" ? "bg-emerald-500 text-white" : "text-slate-500",
                      )}
                    >
                      <ArrowDownCircle size={14} /> Cash In
                    </button>
                    <button
                      type='button'
                      onClick={() => setEventType("paid_out")}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer",
                        eventType === "paid_out" ? "bg-amber-500 text-white" : "text-slate-500",
                      )}
                    >
                      <ArrowUpCircle size={14} /> Paid Out
                    </button>
                  </div>
                  <input
                    type='number'
                    min='0.01'
                    step='0.01'
                    placeholder={`Amount (${currency})`}
                    value={eventAmount}
                    onChange={(e) => setEventAmount(e.target.value)}
                    className='w-full sm:w-32 h-11 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-sm font-bold tabular-nums'
                  />
                  <input
                    type='text'
                    placeholder='Reason (e.g. Tea, Courier)'
                    value={eventReason}
                    onChange={(e) => setEventReason(e.target.value)}
                    className='flex-1 h-11 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-sm'
                  />
                  <Button type='submit' size='sm' className='min-h-[44px] cursor-pointer' isLoading={isLoading}>
                    Add
                  </Button>
                </div>
                {summary && summary.events.length > 0 && (
                  <div className='pt-2 border-t border-slate-200/70 dark:border-dark-border space-y-1 max-h-24 overflow-y-auto text-xs'>
                    {summary.events.map((ev) => (
                      <div key={ev.id} className='flex justify-between'>
                        <span className='text-slate-500 truncate'>
                          {ev.type === "cash_in" ? "Cash In" : "Paid Out"} · {ev.reason || "No note"}
                        </span>
                        <span className={cn("font-bold tabular-nums", ev.type === "cash_in" ? "text-emerald-600" : "text-amber-600")}>
                          {ev.type === "cash_in" ? "+" : "-"}
                          {currency} {ev.amount.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              {/* Close Shift Section */}
              <div className='p-4 rounded-xl border border-slate-200 dark:border-dark-border space-y-3'>
                <div className='flex items-center justify-between'>
                  <p className='text-xs font-bold uppercase tracking-wider text-slate-500'>Close Shift & Count Drawer</p>
                  {summary && (
                    <span
                      className={cn(
                        "px-2.5 py-1 rounded-full text-xs font-bold tabular-nums",
                        liveVariance === 0
                          ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                          : liveVariance > 0
                            ? "bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300"
                            : "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300",
                      )}
                    >
                      Variance: {liveVariance >= 0 ? "+" : ""}
                      {currency} {liveVariance.toFixed(2)}
                    </span>
                  )}
                </div>
                <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                  <input
                    type='number'
                    min='0'
                    step='0.01'
                    placeholder={`Counted cash (${currency})`}
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    className='h-11 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-sm font-bold tabular-nums'
                  />
                  <input
                    type='text'
                    placeholder='Closing note (optional)'
                    value={closeNotes}
                    onChange={(e) => setCloseNotes(e.target.value)}
                    className='h-11 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-sm'
                  />
                </div>
                <div className='flex justify-end gap-3'>
                  <Button variant='outline' className='min-h-[44px] cursor-pointer' onClick={onClose}>
                    Keep Open
                  </Button>
                  <Button className='min-h-[44px] gap-2 bg-rose-600 hover:bg-rose-700 text-white cursor-pointer' isLoading={isLoading} onClick={handleCloseShift}>
                    <Lock size={15} />
                    <span>Close Shift & Z-Report</span>
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <OverridePinModal
        isOpen={Boolean(overrideReason)}
        reason={overrideReason || ""}
        actionLabel='Approve Drawer Event'
        onCancel={() => setOverrideReason(null)}
        onConfirm={(pin) => submitDrawerEvent(pin)}
      />
    </div>
  );
};
