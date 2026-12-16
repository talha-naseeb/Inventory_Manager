import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, XCircle, X, Key, LogOut } from "lucide-react";
import { useLicenseStore } from "../../store/useLicenseStore";
import { useAuthStore } from "../../store/useAuthStore";
import { Button } from "../ui/Button";

interface SubscriptionBannerProps {
  onOpenLicense?: () => void;
}

export const SubscriptionBanner: React.FC<SubscriptionBannerProps> = ({ onOpenLicense }) => {
  const licenseStatus = useLicenseStore((s) => s.licenseStatus);
  const { isAuthenticated, currentStaff, logout } = useAuthStore();
  const [dismissed, setDismissed] = useState(false);

  if (!licenseStatus || licenseStatus.status === "active") return null;

  const isGrace = licenseStatus.status === "grace";
  const isOwner = currentStaff?.role === "owner";

  // Grace period banner (non-blocking warning)
  if (isGrace) {
    if (dismissed) return null;
    return (
      <AnimatePresence>
        <motion.div
          initial={{ y: -60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -60, opacity: 0 }}
          className='fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-3 px-6 py-2.5 bg-amber-500 text-white text-sm font-semibold shadow-lg'
        >
          <div className='flex items-center gap-3 min-w-0'>
            <AlertTriangle size={16} className='shrink-0' />
            <span className='truncate'>
              Your subscription expired.{" "}
              {licenseStatus.daysLeft !== null
                ? `${licenseStatus.daysLeft} day${licenseStatus.daysLeft !== 1 ? "s" : ""} of grace period remaining.`
                : "Grace period active."}
            </span>
          </div>
          <div className='flex items-center gap-2 shrink-0'>
            {isAuthenticated && isOwner && onOpenLicense && (
              <button
                type='button'
                onClick={onOpenLicense}
                className='px-3 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-xs font-bold transition-colors cursor-pointer'
              >
                Renew License
              </button>
            )}
            <button
              type='button'
              aria-label='Dismiss grace period warning'
              onClick={() => setDismissed(true)}
              className='opacity-80 hover:opacity-100 transition-opacity p-1 cursor-pointer'
            >
              <X size={16} />
            </button>
          </div>
        </motion.div>
      </AnimatePresence>
    );
  }

  // Non-owner session while expired past grace: owner-only lock overlay with sign-out
  if (isAuthenticated && !isOwner) {
    return (
      <div className='fixed inset-0 z-100 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4'>
        <div className='bg-white dark:bg-dark-surface rounded-3xl p-8 max-w-md w-full text-center shadow-2xl border border-slate-200 dark:border-dark-border'>
          <div className='w-16 h-16 bg-rose-100 dark:bg-rose-500/20 rounded-full flex items-center justify-center mx-auto mb-5'>
            <XCircle size={36} className='text-rose-600' />
          </div>
          <h2 className='text-2xl font-black text-slate-900 dark:text-white mb-2'>Owner-Only Mode</h2>
          <p className='text-sm text-slate-600 dark:text-slate-300 mb-5'>
            This terminal's license has expired past its 14-day grace period. Sign in as the Store Owner to renew and resume POS operations.
          </p>
          <div className='bg-slate-50 dark:bg-slate-800 rounded-xl p-4 mb-6 text-left'>
            <p className='text-xs text-slate-500 font-medium'>Key ID / Plan</p>
            <p className='font-mono text-sm text-slate-800 dark:text-slate-200 mt-1'>
              {licenseStatus.keyId || "Unlicensed"} ({licenseStatus.plan || "expired"})
            </p>
          </div>
          <Button onClick={logout} className='w-full gap-2'>
            <LogOut size={16} />
            Sign Out for Owner Login
          </Button>
        </div>
      </div>
    );
  }

  // Login screen OR Owner authenticated while expired: non-blocking top banner so Owner can always sign in and open Settings -> License
  return (
    <div className='fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-3 px-6 py-2.5 bg-rose-600 text-white text-sm font-semibold shadow-lg'>
      <div className='flex items-center gap-3 min-w-0'>
        <XCircle size={16} className='shrink-0' />
        <span className='truncate'>
          {licenseStatus.clockTampered
            ? "Clock rollback detected — please verify your system clock or renew license."
            : isAuthenticated
              ? "License expired — Store Owner renewal required to unlock staff & licensed features."
              : "License expired — sign in with the Store Owner PIN to renew."}
        </span>
      </div>
      {isAuthenticated && isOwner && onOpenLicense && (
        <button
          type='button'
          onClick={onOpenLicense}
          className='inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white text-rose-700 hover:bg-rose-50 text-xs font-bold transition-colors shrink-0 cursor-pointer'
        >
          <Key size={12} />
          Renew License
        </button>
      )}
    </div>
  );
};
