import React, { useEffect, useRef, useState } from "react";
import { X, Camera, Zap, Smartphone, Wifi, WifiOff } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Html5QrcodeScanner } from "html5-qrcode";
import QRCode from "react-qr-code";
import { Button } from "./Button";
import { cn } from "../../lib/utils";

interface ScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (decodedText: string) => void;
  title?: string;
}

export const ScannerModal: React.FC<ScannerModalProps> = ({ isOpen, onClose, onScan, title = "Scan Barcode / QR" }) => {
  const [mode, setMode] = useState<"camera" | "phone">("phone");
  const [phoneSession, setPhoneSession] = useState<{ active: boolean; ip: string; port: number; url: string } | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [loadingPhone, setLoadingPhone] = useState(false);
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);

  useEffect(() => {
    if (!isOpen || mode !== "camera") return;

    const timer = setTimeout(() => {
      const scanner = new Html5QrcodeScanner(
        "qr-reader",
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
          aspectRatio: 1.0,
          showTorchButtonIfSupported: true,
        },
        false,
      );

      scanner.render(
        (decodedText) => {
          onScan(decodedText);
          scanner.clear();
          onClose();
        },
        () => {},
      );

      scannerRef.current = scanner;
    }, 100);

    return () => {
      clearTimeout(timer);
      if (scannerRef.current) {
        scannerRef.current.clear().catch(() => {});
        scannerRef.current = null;
      }
    };
  }, [isOpen, mode, onScan, onClose]);

  useEffect(() => {
    if (!isOpen || mode !== "phone") return;
    if (!window.electronAPI?.scanner?.startPhone) {
      setPhoneError("Phone Wi-Fi bridge requires restarting the desktop app.");
      return;
    }
    let cancelled = false;
    setLoadingPhone(true);
    setPhoneError(null);
    window.electronAPI.scanner
      .startPhone()
      .then((info) => {
        if (!cancelled) setPhoneSession(info);
      })
      .catch((err) => {
        if (!cancelled) setPhoneError(err?.message || "Failed to start phone scanner bridge");
      })
      .finally(() => {
        if (!cancelled) setLoadingPhone(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode]);

  const handleStopPhone = async () => {
    await window.electronAPI?.scanner?.stopPhone();
    setPhoneSession(null);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className='fixed inset-0 z-100 flex items-center justify-center p-4 sm:p-6'>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className='absolute inset-0 bg-slate-900/80 backdrop-blur-md' />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            className='relative w-full max-w-lg bg-white dark:bg-dark-surface rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-dark-border'
          >
            {/* Header */}
            <div className='p-5 border-b border-slate-100 dark:border-dark-border flex items-center justify-between'>
              <div className='flex items-center gap-3'>
                <div className='p-2.5 bg-primary/10 text-primary rounded-2xl'>
                  {mode === "phone" ? <Smartphone size={20} /> : <Camera size={20} />}
                </div>
                <div>
                  <h2 className='text-lg font-black text-slate-900 dark:text-white tracking-tight'>{title}</h2>
                  <p className='text-[11px] text-slate-500 dark:text-slate-400 font-medium'>
                    {mode === "phone" ? "Use your mobile phone as a wireless scanner" : "Align barcode or QR within the frame"}
                  </p>
                </div>
              </div>
              <Button variant='ghost' size='icon' onClick={onClose} className='rounded-full hover:bg-slate-100 dark:hover:bg-slate-800'>
                <X size={20} />
              </Button>
            </div>

            {/* Mode Tabs */}
            <div className='px-5 pt-4 flex gap-2'>
              <button
                type='button'
                onClick={() => setMode("phone")}
                className={cn(
                  "flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer",
                  mode === "phone"
                    ? "bg-primary text-white border-primary shadow-sm"
                    : "bg-slate-50 dark:bg-dark-bg border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300",
                )}
              >
                <Smartphone size={15} /> Phone Scanner (Wi-Fi)
              </button>
              <button
                type='button'
                onClick={() => setMode("camera")}
                className={cn(
                  "flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer",
                  mode === "camera"
                    ? "bg-primary text-white border-primary shadow-sm"
                    : "bg-slate-50 dark:bg-dark-bg border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300",
                )}
              >
                <Camera size={15} /> Laptop Camera
              </button>
            </div>

            {/* Content */}
            {mode === "phone" ? (
              <div className='p-6 flex flex-col items-center text-center space-y-4'>
                {loadingPhone ? (
                  <div className='py-12 text-sm text-slate-500'>Starting local Wi-Fi scanner bridge...</div>
                ) : phoneError ? (
                  <div className='p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium'>
                    {phoneError}
                  </div>
                ) : phoneSession ? (
                  <>
                    <div className='p-4 bg-white rounded-2xl border border-slate-200 shadow-sm'>
                      <QRCode value={phoneSession.url} size={184} />
                    </div>
                    <div className='space-y-1'>
                      <div className='inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold'>
                        <Wifi size={13} /> Listening on Shop Wi-Fi
                      </div>
                      <p className='text-xs text-slate-600 dark:text-slate-300 font-mono break-all pt-1'>{phoneSession.url}</p>
                    </div>
                    <p className='text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed'>
                      Scan this QR with your phone on the <strong>same Wi-Fi</strong>. You can close this popup — scanned suits will keep dropping directly into the POS cart.
                    </p>
                    <Button variant='outline' size='sm' onClick={handleStopPhone} className='text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-500/30 dark:hover:bg-rose-500/10'>
                      <WifiOff size={14} className='mr-1.5' /> Stop Phone Scanner
                    </Button>
                  </>
                ) : (
                  <div className='py-8 space-y-3'>
                    <p className='text-sm text-slate-500'>Phone scanner bridge is stopped.</p>
                    <Button
                      onClick={() => {
                        setLoadingPhone(true);
                        window.electronAPI?.scanner?.startPhone().then(setPhoneSession).finally(() => setLoadingPhone(false));
                      }}
                    >
                      Restart Phone Bridge
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className='p-5 min-h-80 flex items-center justify-center bg-slate-50 dark:bg-dark-bg/20'>
                  <div id='qr-reader' className='w-full border-none rounded-2xl overflow-hidden shadow-inner' />
                </div>
                <div className='p-4 bg-slate-50/50 dark:bg-slate-800/30 border-t border-slate-100 dark:border-dark-border flex flex-col items-center gap-2'>
                  <div className='flex items-center gap-2 text-amber-600 dark:text-amber-400 bg-amber-500/10 px-3.5 py-1.5 rounded-full'>
                    <Zap size={13} className='animate-pulse' />
                    <span className='text-[10px] font-black uppercase tracking-widest'>Camera Active</span>
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
