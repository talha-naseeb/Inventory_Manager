import React from "react";
import { AlertTriangle, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./Button";

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "danger",
  loading = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div className='fixed inset-0 z-100 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4' onClick={onCancel}>
      <div
        className='w-full max-w-md rounded-2xl bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border shadow-2xl p-6 space-y-5'
        onClick={(e) => e.stopPropagation()}
      >
        <div className='flex items-start justify-between gap-3'>
          <div className='flex items-center gap-3'>
            <div
              className={cn(
                "w-11 h-11 rounded-xl flex items-center justify-center shrink-0",
                variant === "danger"
                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "bg-primary/10 text-primary",
              )}
            >
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 className='text-base font-bold text-slate-900 dark:text-white'>{title}</h3>
              <p className='text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed'>{message}</p>
            </div>
          </div>
          <button
            type='button'
            onClick={onCancel}
            aria-label='Close dialog'
            className='p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
          >
            <X size={18} />
          </button>
        </div>

        <div className='flex items-center justify-end gap-2.5 pt-1'>
          <Button type='button' variant='outline' onClick={onCancel} disabled={loading} className='cursor-pointer'>
            {cancelLabel}
          </Button>
          <Button
            type='button'
            onClick={onConfirm}
            disabled={loading}
            className={cn(
              "cursor-pointer text-white",
              variant === "danger" ? "bg-rose-600 hover:bg-rose-700" : "bg-primary hover:bg-primary/90",
            )}
          >
            {loading ? "Processing..." : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
