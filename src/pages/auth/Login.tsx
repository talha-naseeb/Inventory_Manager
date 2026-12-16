import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence, useAnimation } from "framer-motion";
import { Delete, ArrowRight, Loader2, ShieldCheck, WifiOff, Zap, Fingerprint, AppWindow } from "lucide-react";
import { cn } from "../../lib/utils";
import { useAuthStore } from "../../store/useAuthStore";
import { useThemeStore } from "../../store/useThemeStore";

const MAX_PIN = 8;
const MIN_PIN = 4;

export const Login: React.FC = () => {
  const [pin, setPin] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [requiresOwnerEnrollment, setRequiresOwnerEnrollment] = useState(false);
  const [isCheckingSetup, setIsCheckingSetup] = useState(true);
  const { login, enrollOwner, isLoading, error } = useAuthStore();
  const { isDarkMode, primaryColor, accentColor } = useThemeStore();
  const shakeControls = useAnimation();

  const triggerShake = useCallback(() => {
    shakeControls.start({ x: [0, -14, 12, -8, 6, 0], transition: { duration: 0.45, ease: "easeOut" } });
  }, [shakeControls]);

  const handleNumberClick = useCallback((num: string) => {
    if (pin.length < MAX_PIN) {
      setPin((prev) => prev + num);
    }
  }, [pin.length]);

  const handleDelete = useCallback(() => {
    setPin((prev) => prev.slice(0, -1));
  }, []);

  const handleSubmit = useCallback(async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pin.length >= MIN_PIN) {
      const success = await login(pin);
      if (!success) {
        setPin("");
        triggerShake();
      }
    }
  }, [login, pin, triggerShake]);

  const handleOwnerEnrollment = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (ownerName.trim().length < 2 || pin.length < MIN_PIN || pin !== confirmPin) return;
    const success = await enrollOwner(ownerName.trim(), pin, confirmPin);
    if (!success) triggerShake();
  }, [confirmPin, enrollOwner, ownerName, pin, triggerShake]);

  useEffect(() => {
    if (!window.electronAPI) {
      // Plain browser tab (no Electron preload) — the notice rendered below takes over.
      setIsCheckingSetup(false);
      return;
    }
    window.electronAPI.auth.getBootstrapState()
      .then((state) => setRequiresOwnerEnrollment(state.requiresOwnerEnrollment))
      .catch(() => setRequiresOwnerEnrollment(false))
      .finally(() => setIsCheckingSetup(false));
  }, []);

  // Auto-submit when the pad is full
  useEffect(() => {
    if (!requiresOwnerEnrollment && pin.length === MAX_PIN) {
      handleSubmit();
    }
  }, [handleSubmit, pin.length, requiresOwnerEnrollment]);

  // Physical keyboard support
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLoading || requiresOwnerEnrollment) return;
      if (e.key >= "0" && e.key <= "9") {
        handleNumberClick(e.key);
      } else if (e.key === "Backspace") {
        handleDelete();
      } else if (e.key === "Enter") {
        if (pin.length >= MIN_PIN) handleSubmit();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleDelete, handleNumberClick, handleSubmit, isLoading, pin.length, requiresOwnerEnrollment]);

  const isDesktopApp = typeof window !== "undefined" && !!window.electronAPI;

  if (!isDesktopApp) {
    return (
      <div className={cn("min-h-screen w-screen flex items-center justify-center p-6 relative overflow-hidden", isDarkMode ? "bg-[#0b1220]" : "bg-slate-100")}>
        <div className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 rounded-full blur-3xl opacity-25" style={{ background: primaryColor }} />
        <div className="pointer-events-none absolute -bottom-40 -right-24 w-96 h-96 rounded-full blur-3xl opacity-20" style={{ background: accentColor }} />
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className={cn("relative z-10 max-w-sm w-full rounded-[2rem] border p-8 text-center shadow-2xl", isDarkMode ? "bg-slate-900/60 border-white/10 shadow-black/50" : "bg-white/85 border-white shadow-slate-300/50")}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center text-white" style={{ background: `linear-gradient(135deg, ${primaryColor}, ${accentColor})` }}>
            <AppWindow size={26} />
          </div>
          <h1 className={cn("mt-4 text-xl font-black tracking-tight", isDarkMode ? "text-white" : "text-slate-900")}>Open the desktop app</h1>
          <p className={cn("mt-2 text-sm leading-relaxed", isDarkMode ? "text-slate-300" : "text-slate-600")}>
            This login screen only works inside inventoriMan&apos;s desktop window — this browser tab isn&apos;t connected to your database, so no PIN can work here.
          </p>
          <p className={cn("mt-3 text-xs leading-relaxed", isDarkMode ? "text-slate-300" : "text-slate-600")}>
            Close this tab and look for the inventoriMan app window launched by <span className="font-mono font-bold">npm run dev:electron</span>.
          </p>
        </motion.div>
      </div>
    );
  }

  const digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

  const features = [
    { icon: WifiOff, title: "100% offline-first", desc: "Sales never wait for the internet." },
    { icon: Zap, title: "Lightning checkout", desc: "From cart to receipt in milliseconds." },
    { icon: Fingerprint, title: "PIN-secured roles", desc: "Every staff member gets their own access." },
  ];

  const keypadBtn = cn(
    "h-16 rounded-2xl text-xl font-bold transition-colors outline-none select-none",
    isDarkMode
      ? "bg-white/[0.06] text-white hover:bg-white/[0.13]"
      : "bg-slate-100 text-slate-800 hover:bg-slate-200"
  );

  return (
    <div className={cn("min-h-screen w-screen flex overflow-hidden relative", isDarkMode ? "bg-[#0b1220]" : "bg-slate-100")}>
      <style>{`
        @keyframes drift-a { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(40px,-30px) scale(1.15); } }
        @keyframes drift-b { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(-30px,40px) scale(0.92); } }
      `}</style>

      {/* Ambient orbs behind everything */}
      <div className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 rounded-full blur-3xl opacity-25" style={{ background: primaryColor, animation: "drift-a 12s ease-in-out infinite" }} />
      <div className="pointer-events-none absolute -bottom-40 -right-24 w-[28rem] h-[28rem] rounded-full blur-3xl opacity-20" style={{ background: accentColor, animation: "drift-b 14s ease-in-out infinite" }} />

      {/* ── Brand panel (desktop) ─────────────────────────────────── */}
      <div
        className="hidden lg:flex w-[44%] xl:w-[42%] relative flex-col justify-between p-10 xl:p-14 text-white overflow-hidden shrink-0"
        style={{ background: `linear-gradient(150deg, ${primaryColor} 0%, ${accentColor} 130%)` }}
      >
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute bottom-16 -left-24 w-80 h-80 rounded-full bg-black/10 blur-2xl" />
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle, #fff 1px, transparent 1px)", backgroundSize: "26px 26px" }} />

        <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="relative">
          <div className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur border border-white/25 flex items-center justify-center text-2xl font-black shadow-lg">I</div>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.1 }} className="relative">
          <h2 className="text-4xl xl:text-5xl font-black tracking-tight leading-[1.05]">InventoriMan</h2>
          <p className="mt-4 text-white/80 text-sm xl:text-base max-w-sm leading-relaxed">
            The offline-first point of sale your shop deserves. Fast, secure, and always on — even when the internet isn&apos;t.
          </p>
          <div className="mt-9 space-y-5">
            {features.map((f, i) => (
              <motion.div key={f.title} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, delay: 0.25 + i * 0.12 }} className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <f.icon size={18} />
                </div>
                <div>
                  <p className="font-bold text-sm">{f.title}</p>
                  <p className="text-white/70 text-xs mt-0.5">{f.desc}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>

        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="relative flex items-center justify-between text-[10px] uppercase tracking-[0.28em] text-white/60 font-bold">
          <span className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
            Terminal Alpha
          </span>
          <span>Encrypted session</span>
        </motion.div>
      </div>

      {/* ── Auth panel ────────────────────────────────────────────── */}
      <div className="flex-1 relative flex items-center justify-center p-4 sm:p-8 overflow-y-auto">
        <motion.div animate={shakeControls} className="w-full max-w-[400px] relative z-10 my-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
            className={cn(
              "backdrop-blur-2xl rounded-[2rem] border p-6 sm:p-8 shadow-2xl transition-colors",
              isDarkMode ? "bg-slate-900/60 border-white/10 shadow-black/50" : "bg-white/85 border-white shadow-slate-300/50"
            )}
          >
            {/* Logo + heading */}
            <div className="flex flex-col items-center text-center">
              <motion.div
                whileHover={{ rotate: 12, scale: 1.06 }}
                className="w-14 h-14 rounded-2xl flex items-center justify-center text-white text-2xl font-black lg:hidden"
                style={{ background: `linear-gradient(135deg, ${primaryColor}, ${accentColor})`, boxShadow: `0 12px 32px -8px ${primaryColor}99` }}
              >
                I
              </motion.div>
              <h1 className={cn("mt-4 text-2xl font-black tracking-tight", isDarkMode ? "text-white" : "text-slate-900")}>
                {requiresOwnerEnrollment ? "Set up your store" : "Welcome back"}
              </h1>
              <p className={cn("mt-1.5 text-xs font-medium", isDarkMode ? "text-slate-400" : "text-slate-500")}>
                {requiresOwnerEnrollment
                  ? "Create the owner PIN — it unlocks everything"
                  : "Enter your PIN to unlock the terminal"}
              </p>
            </div>

            {isCheckingSetup ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3" aria-label="Checking installation security">
                <Loader2 className="animate-spin" size={28} style={{ color: primaryColor }} />
                <p className={cn("text-xs font-medium", isDarkMode ? "text-slate-500" : "text-slate-400")}>Securing terminal…</p>
              </div>
            ) : requiresOwnerEnrollment ? (
              <form onSubmit={handleOwnerEnrollment} className="w-full space-y-4 mt-6">
                <div>
                  <label className={cn("text-[10px] font-bold uppercase tracking-widest", isDarkMode ? "text-slate-400" : "text-slate-500")}>Owner name</label>
                  <input
                    autoFocus
                    autoComplete="name"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    maxLength={80}
                    placeholder="Business owner"
                    className={cn(
                      "mt-1.5 w-full h-12 rounded-2xl border px-4 text-sm outline-none transition-shadow focus:ring-4",
                      isDarkMode ? "bg-white/5 border-white/10 text-white placeholder:text-slate-600 focus:ring-white/10" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                    )}
                    style={{ "--tw-ring-color": `${primaryColor}33` } as React.CSSProperties}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={cn("text-[10px] font-bold uppercase tracking-widest", isDarkMode ? "text-slate-400" : "text-slate-500")}>New PIN</label>
                    <input
                      inputMode="numeric"
                      type="password"
                      autoComplete="new-password"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, MAX_PIN))}
                      placeholder="4–8 digits"
                      className={cn(
                        "mt-1.5 w-full h-12 rounded-2xl border px-4 text-sm tracking-[0.3em] outline-none transition-shadow focus:ring-4",
                        isDarkMode ? "bg-white/5 border-white/10 text-white placeholder:text-slate-600 focus:ring-white/10" : "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400"
                      )}
                      style={{ "--tw-ring-color": `${primaryColor}33` } as React.CSSProperties}
                    />
                  </div>
                  <div>
                    <label className={cn("text-[10px] font-bold uppercase tracking-widest", isDarkMode ? "text-slate-400" : "text-slate-500")}>Confirm PIN</label>
                    <input
                      inputMode="numeric"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPin}
                      onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, MAX_PIN))}
                      placeholder="Repeat PIN"
                      className={cn(
                        "mt-1.5 w-full h-12 rounded-2xl border px-4 text-sm tracking-[0.3em] outline-none transition-shadow focus:ring-4",
                        isDarkMode ? "bg-white/5 border-white/10 text-white placeholder:text-slate-600 focus:ring-white/10" : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400"
                      )}
                      style={{ "--tw-ring-color": `${primaryColor}33` } as React.CSSProperties}
                    />
                  </div>
                </div>

                {/* PIN length meter */}
                <div>
                  <div className="flex gap-1.5">
                    {Array.from({ length: MAX_PIN }).map((_, i) => (
                      <div
                        key={i}
                        className={cn("h-1.5 flex-1 rounded-full transition-colors", i < pin.length ? "" : isDarkMode ? "bg-white/10" : "bg-slate-200")}
                        style={i < pin.length ? { backgroundColor: pin.length >= MIN_PIN ? "#10b981" : primaryColor } : undefined}
                      />
                    ))}
                  </div>
                  <p className={cn("mt-1.5 text-[10px] font-medium", isDarkMode ? "text-slate-500" : "text-slate-400")}>Use 4–8 digits. Longer is stronger.</p>
                </div>

                <AnimatePresence mode="wait">
                  {(confirmPin && pin !== confirmPin) || error ? (
                    <motion.div key="enroll-err" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="bg-rose-500/10 border border-rose-500/25 rounded-2xl px-4 py-2.5">
                      <p className="text-rose-400 text-[11px] font-bold text-center" role="alert">
                        {confirmPin && pin !== confirmPin ? "PINs do not match." : error}
                      </p>
                    </motion.div>
                  ) : null}
                </AnimatePresence>

                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  disabled={isLoading || ownerName.trim().length < 2 || pin.length < MIN_PIN || pin !== confirmPin}
                  className="w-full h-12 rounded-2xl text-white text-sm font-bold disabled:opacity-40 flex items-center justify-center gap-2 transition-opacity"
                  style={{ background: `linear-gradient(135deg, ${primaryColor}, ${accentColor})`, boxShadow: `0 12px 28px -10px ${primaryColor}aa` }}
                >
                  {isLoading ? <Loader2 className="animate-spin" size={18} /> : <><ShieldCheck size={18} /> Create secure owner</>}
                </motion.button>
                <p className={cn("text-[10px] leading-relaxed text-center", isDarkMode ? "text-slate-500" : "text-slate-400")}>
                  There is no shared default PIN. Keep it private — it controls staff, backups, and system settings.
                </p>
              </form>
            ) : (
              <form onSubmit={handleSubmit} className="w-full mt-6">
                {/* PIN dots */}
                <div className="flex justify-center gap-2.5 py-2" aria-label="PIN entry">
                  {Array.from({ length: MAX_PIN }).map((_, i) => (
                    <motion.div
                      key={i}
                      animate={i < pin.length
                        ? { scale: [1, 1.4, 1], backgroundColor: primaryColor, borderColor: primaryColor }
                        : { scale: 1, backgroundColor: "rgba(0,0,0,0)", borderColor: isDarkMode ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.14)" }}
                      transition={{ duration: 0.28 }}
                      className="w-3.5 h-3.5 rounded-full border-2"
                      style={i < pin.length ? { boxShadow: `0 0 14px ${primaryColor}99` } : undefined}
                    />
                  ))}
                </div>

                <AnimatePresence mode="wait">
                  {error && (
                    <motion.div
                      key="login-err"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.25 }}
                      className="overflow-hidden"
                    >
                      <div className="mt-3 bg-rose-500/10 border border-rose-500/25 rounded-2xl px-4 py-2.5 flex items-center justify-center gap-2">
                        <ShieldCheck size={14} className="text-rose-400 shrink-0" />
                        <span className="text-rose-400 text-[11px] font-bold text-center leading-snug">{error}</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Keypad */}
                <div className="grid grid-cols-3 gap-2.5 mt-5">
                  {digits.map((num) => (
                    <motion.button
                      key={num}
                      whileTap={{ scale: 0.9 }}
                      type="button"
                      onClick={() => handleNumberClick(num)}
                      disabled={isLoading}
                      className={keypadBtn}
                    >
                      {num}
                    </motion.button>
                  ))}
                  <motion.button whileTap={{ scale: 0.9 }} type="button" onClick={handleDelete} disabled={isLoading} aria-label="Delete digit"
                    className={cn(keypadBtn, "flex items-center justify-center", isDarkMode ? "text-slate-400" : "text-slate-500")}> 
                    <Delete size={20} />
                  </motion.button>
                  <motion.button whileTap={{ scale: 0.9 }} type="button" onClick={() => handleNumberClick("0")} disabled={isLoading} className={keypadBtn}>
                    0
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    type="submit"
                    disabled={isLoading || pin.length < MIN_PIN}
                    aria-label="Unlock"
                    className="h-16 rounded-2xl text-white flex items-center justify-center transition-all disabled:opacity-30 disabled:saturate-0"
                    style={{ background: `linear-gradient(135deg, ${primaryColor}, ${accentColor})`, boxShadow: `0 12px 28px -10px ${primaryColor}aa` }}
                  >
                    {isLoading ? <Loader2 className="animate-spin" size={22} /> : <ArrowRight size={22} />}
                  </motion.button>
                </div>

                <p className={cn("mt-4 text-center text-[10px] font-medium tracking-wide", isDarkMode ? "text-slate-500" : "text-slate-400")}>
                  {MIN_PIN}–{MAX_PIN} digits • your physical keyboard works too
                </p>
              </form>
            )}

            {/* Card footer */}
            <div className={cn("mt-6 pt-4 border-t w-full flex items-center justify-between text-[9px] uppercase tracking-[0.22em] font-bold", isDarkMode ? "border-white/5 text-slate-500" : "border-slate-100 text-slate-400")}>
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: primaryColor, boxShadow: `0 0 8px ${primaryColor}` }} />
                System active
              </div>
              <div>Terminal Alpha</div>
            </div>
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.45 }}
            transition={{ delay: 0.8 }}
            className={cn("text-center text-[9px] mt-5 font-medium uppercase tracking-[0.25em]", isDarkMode ? "text-slate-400" : "text-slate-500")}
          >
            © 2026 InventoriMan Core • Encrypted session
          </motion.p>
        </motion.div>
      </div>
    </div>
  );
};
