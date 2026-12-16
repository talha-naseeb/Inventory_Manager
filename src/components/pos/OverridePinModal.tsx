import React, { useEffect, useState } from "react";
import { ShieldAlert, Eye, EyeOff, X } from "lucide-react";
import { Button } from "../ui/Button";
import { formatIpcError } from "../../lib/permissionErrors";

interface OverridePinModalProps {
  isOpen: boolean;
  reason: string;
  actionLabel?: string;
  onCancel: () => void;
  onConfirm: (overridePin: string) => Promise<void>;
}

export const OverridePinModal: React.FC<OverridePinModalProps> = ({
  isOpen,
  reason,
  actionLabel = "Authorize & Continue",
  onCancel,
  onConfirm,
}) => {
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPin("");
    setShowPin(false);
    setSubmitting(false);
    setErrorMsg(null);
  }, [isOpen, reason]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, submitting, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(pin)) {
      setErrorMsg("Enter a valid 4–8 digit Manager or Owner PIN.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onConfirm(pin);
    } catch (err) {
      setErrorMsg(formatIpcError(err, "Override PIN rejected or insufficient permission."));
      setPin("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className='fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm'>
      <div
        role='dialog'
        aria-modal='true'
        aria-label='Manager Override Required'
        className='bg-white dark:bg-dark-surface rounded-3xl shadow-2xl border border-slate-200 dark:border-dark-border w-full max-w-md p-6 space-y-5'
      >
        <div className='flex items-start justify-between gap-3'>
          <div className='flex items-center gap-3'>
            <div className='p-2.5 rounded-2xl bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0'>
              <ShieldAlert size={20} />
            </div>
            <div>
              <h2 className='text-lg font-bold text-slate-900 dark:text-white'>Manager Override Required</h2>
              <p className='text-xs text-slate-500 mt-0.5'>{reason}</p>
            </div>
          </div>
          <button
            type='button'
            aria-label='Cancel override'
            onClick={onCancel}
            disabled={submitting}
            className='min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer'
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className='space-y-4'>
          <div>
            <label htmlFor='override-pin-input' className='block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5'>
              Approver PIN (Manager or Owner)
            </label>
            <div className='relative'>
              <input
                id='override-pin-input'
                type={showPin ? "text" : "password"}
                inputMode='numeric'
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                placeholder='Enter 4–8 digit PIN'
                className='w-full h-12 px-4 pr-11 rounded-xl border border-slate-200 dark:border-dark-border bg-slate-50 dark:bg-dark-bg text-base font-bold tracking-widest text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/50'
              />
              <button
                type='button'
                aria-label={showPin ? "Hide PIN" : "Show PIN"}
                onClick={() => setShowPin((v) => !v)}
                className='absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-1'
              >
                {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div role='alert' className='p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300'>
              {errorMsg}
            </div>
          )}

          <div className='flex gap-3 pt-1'>
            <Button type='button' variant='outline' className='flex-1 min-h-[44px]' onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
            <Button type='submit' className='flex-1 min-h-[44px]' disabled={submitting || pin.length < 4}>
              {submitting ? "Verifying..." : actionLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
