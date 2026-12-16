import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Key, CheckCircle, AlertTriangle, XCircle, RefreshCw, Copy, ExternalLink, Monitor, Cpu, HardDrive, FileText, ShieldAlert, Users, Layers } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/Button";
import { BUSINESS_MODES, isBusinessModeId } from "../../config/businessModes";
import { useLicenseStore } from "../../store/useLicenseStore";
import type { LicenseStatus } from "../../types";

interface SystemInfo {
  appVersion: string;
  electronVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  logFilePath: string;
  userDataPath: string;
}

type SubTab = "license" | "system";

export const LicenseSettings: React.FC = () => {
  const [subTab, setSubTab] = useState<SubTab>("license");
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [licenseKey, setLicenseKey] = useState("");
  const [isActivating, setIsActivating] = useState(false);
  const [activationMsg, setActivationMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedFingerprint, setCopiedFingerprint] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const refreshLicenseStore = useLicenseStore((s) => s.refresh);

  useEffect(() => {
    void loadData();
  }, []);

  const loadData = async () => {
    setIsLoading(true);
    try {
      if (window.electronAPI) {
        const [status, info] = await Promise.all([
          window.electronAPI.license.getStatus(),
          window.electronAPI.system.getInfo(),
        ]);
        setLicenseStatus(status);
        setSystemInfo(info);
      }
    } catch (err) {
      console.error("Failed to load license/system info:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleActivate = async () => {
    const trimmed = licenseKey.trim();
    if (!trimmed) return;
    setIsActivating(true);
    setActivationMsg(null);
    try {
      const result = await window.electronAPI?.license.activate(trimmed);
      if (result?.success) {
        setActivationMsg({
          type: "success",
          text: result.expiresAt
            ? `License activated (${result.plan || "active"})! Expires: ${new Date(result.expiresAt).toLocaleDateString()}`
            : `License activated (${result.plan || "perpetual"}) successfully.`,
        });
        setLicenseKey("");
        await refreshLicenseStore();
        await loadData();
      } else {
        setActivationMsg({ type: "error", text: result?.error || "Activation failed." });
      }
    } catch (err: any) {
      setActivationMsg({ type: "error", text: err?.message || "Could not verify or activate license key." });
    } finally {
      setIsActivating(false);
    }
  };

  const handleOpenLog = () => {
    void window.electronAPI?.system.openLogFile();
  };

  const handleCopySystemInfo = () => {
    if (!systemInfo) return;
    const text = Object.entries(systemInfo)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyFingerprint = () => {
    if (!licenseStatus?.terminalFingerprint) return;
    navigator.clipboard.writeText(licenseStatus.terminalFingerprint);
    setCopiedFingerprint(true);
    setTimeout(() => setCopiedFingerprint(false), 2000);
  };

  const StatusBadge = ({ status }: { status: string }) => {
    const config = {
      active: { icon: <CheckCircle size={14} />, label: "Active", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400" },
      grace: { icon: <AlertTriangle size={14} />, label: "Grace Period", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400" },
      expired: { icon: <XCircle size={14} />, label: "Expired", cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-400" },
    }[status] || { icon: null, label: status, cls: "bg-slate-100 text-slate-600" };

    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${config.cls}`}>
        {config.icon} {config.label}
      </span>
    );
  };

  const modesList = licenseStatus?.modes || licenseStatus?.license?.modes || [];
  const planName = licenseStatus?.plan || licenseStatus?.license?.plan || "—";
  const maxStaff = licenseStatus?.maxStaff ?? licenseStatus?.license?.max_staff;
  const maxTerminals = licenseStatus?.maxTerminals ?? licenseStatus?.license?.max_terminals;
  const rawKey = licenseStatus?.license?.key || "";
  const keyPreview = rawKey.length > 36 ? `${rawKey.slice(0, 18)}…${rawKey.slice(-12)}` : rawKey;

  return (
    <div className='space-y-6'>
      {/* Sub-tabs */}
      <div className='flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit'>
        {(["license", "system"] as SubTab[]).map((t) => (
          <button
            key={t}
            type='button'
            onClick={() => setSubTab(t)}
            className={cn(
              "px-5 py-2 rounded-lg text-sm font-bold transition-all capitalize cursor-pointer",
              subTab === t ? "bg-white dark:bg-dark-surface shadow text-slate-900 dark:text-white" : "text-slate-500 hover:text-slate-700",
            )}
          >
            {t === "license" ? "License & Plan" : "System Info"}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className='flex items-center justify-center h-40'>
          <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-primary' />
        </div>
      ) : (
        <motion.div key={subTab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
          {subTab === "license" && (
            <div className='space-y-5'>
              {(licenseStatus?.tampered || licenseStatus?.clockTampered || licenseStatus?.storeMismatch) && (
                <div className='p-4 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl flex items-start gap-3 text-sm text-rose-700 dark:text-rose-300'>
                  <ShieldAlert size={18} className='shrink-0 mt-0.5' />
                  <div>
                    <p className='font-bold'>
                      {licenseStatus.clockTampered
                        ? "System Clock Rollback Detected"
                        : licenseStatus.storeMismatch
                          ? "License Bound to Another Store"
                          : "License Verification Failed"}
                    </p>
                    <p className='text-xs mt-0.5 opacity-90'>
                      {licenseStatus.clockTampered
                        ? "Verify your computer's date and time, or activate a valid license key."
                        : licenseStatus.storeMismatch
                          ? "This key is issued for a different store ID. Sign into that store or activate a key for this store."
                          : "The stored license signature could not be verified. Paste a valid signed INV1 license key below."}
                    </p>
                  </div>
                </div>
              )}

              {/* Current Status Card */}
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-start justify-between mb-4'>
                  <div>
                    <h3 className='font-bold text-slate-900 dark:text-white'>Current License</h3>
                    <p className='text-sm text-slate-500 mt-0.5'>Offline-verified Ed25519 subscription & plan entitlements</p>
                  </div>
                  {licenseStatus && <StatusBadge status={licenseStatus.status} />}
                </div>

                <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'>
                  <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                    <p className='text-xs text-slate-500 font-medium mb-1'>Key ID / License</p>
                    <p className='font-mono text-sm text-slate-800 dark:text-slate-200 break-all'>
                      {licenseStatus?.keyId || keyPreview || "—"}
                    </p>
                  </div>
                  <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                    <p className='text-xs text-slate-500 font-medium mb-1'>Plan</p>
                    <p className='font-bold text-slate-800 dark:text-slate-200 capitalize'>{planName}</p>
                  </div>
                  <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                    <p className='text-xs text-slate-500 font-medium mb-1'>Expires</p>
                    <p className='text-sm text-slate-800 dark:text-slate-200'>
                      {licenseStatus?.license?.expires_at ? new Date(licenseStatus.license.expires_at).toLocaleDateString() : licenseStatus?.license ? "Perpetual" : "—"}
                    </p>
                  </div>
                  <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                    <p className='text-xs text-slate-500 font-medium mb-1 flex items-center gap-1.5'>
                      <Users size={12} /> Active Staff Limit
                    </p>
                    <p className='font-bold text-slate-800 dark:text-slate-200'>
                      {maxStaff === null || maxStaff === undefined ? "Unlimited" : maxStaff}
                    </p>
                  </div>
                  <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                    <p className='text-xs text-slate-500 font-medium mb-1 flex items-center gap-1.5'>
                      <Monitor size={12} /> Terminal Limit
                    </p>
                    <p className='font-bold text-slate-800 dark:text-slate-200'>
                      {maxTerminals === null || maxTerminals === undefined ? "Unlimited" : maxTerminals}
                    </p>
                  </div>
                  <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                    <p className='text-xs text-slate-500 font-medium mb-1'>Store Binding</p>
                    <p className='font-mono text-xs text-slate-800 dark:text-slate-200 break-all'>
                      {licenseStatus?.storeId || "Any Store"}
                    </p>
                  </div>
                </div>

                {/* Allowed Modes */}
                <div className='mt-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4'>
                  <p className='text-xs text-slate-500 font-medium mb-2 flex items-center gap-1.5'>
                    <Layers size={12} /> Licensed Business Modes
                  </p>
                  {modesList.length === 0 ? (
                    <p className='text-xs text-slate-500'>No active business modes.</p>
                  ) : modesList.includes("*") ? (
                    <span className='inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-primary/10 text-primary'>
                      All Business Modes Included
                    </span>
                  ) : (
                    <div className='flex flex-wrap gap-1.5'>
                      {modesList.map((mode) => (
                        <span key={mode} className='px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary capitalize'>
                          {isBusinessModeId(mode) ? BUSINESS_MODES[mode].label : mode === "custom" ? "Custom Mode" : mode}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Terminal Fingerprint */}
                {licenseStatus?.terminalFingerprint && (
                  <div className='mt-4 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3.5'>
                    <div>
                      <p className='text-[11px] text-slate-500 font-medium'>Terminal Fingerprint</p>
                      <p className='font-mono text-xs font-bold text-slate-800 dark:text-slate-200'>{licenseStatus.terminalFingerprint}</p>
                    </div>
                    <Button variant='outline' size='sm' onClick={handleCopyFingerprint}>
                      <Copy size={13} className='mr-1.5' />
                      {copiedFingerprint ? "Copied" : "Copy ID"}
                    </Button>
                  </div>
                )}

                {licenseStatus?.status === "grace" && (
                  <div className='mt-4 p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400'>
                    <AlertTriangle size={16} />
                    <span>
                      {licenseStatus.daysLeft} day{licenseStatus.daysLeft !== 1 ? "s" : ""} of grace period remaining. Renew now before owner-only lock activates.
                    </span>
                  </div>
                )}
              </div>

              {/* Activate New Key */}
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-center gap-3 mb-4'>
                  <div className='p-2 bg-primary/10 rounded-xl'>
                    <Key size={18} className='text-primary' />
                  </div>
                  <div>
                    <h3 className='font-bold text-slate-900 dark:text-white'>Activate Signed License Key</h3>
                    <p className='text-xs text-slate-500'>Paste your case-sensitive <code className='font-mono'>INV1....</code> commercial license key to activate or renew offline</p>
                  </div>
                </div>

                <div className='space-y-3'>
                  <textarea
                    rows={3}
                    value={licenseKey}
                    onChange={(e) => setLicenseKey(e.target.value)}
                    placeholder='INV1.eyJ2IjoxLC...'
                    spellCheck={false}
                    className='w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-dark-border bg-slate-50 dark:bg-slate-800 font-mono text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y'
                  />
                  <div className='flex justify-end'>
                    <Button onClick={handleActivate} disabled={isActivating || !licenseKey.trim()}>
                      {isActivating ? <RefreshCw size={16} className='animate-spin mr-2' /> : <Key size={16} className='mr-2' />}
                      {isActivating ? "Verifying..." : "Activate License"}
                    </Button>
                  </div>
                </div>

                {activationMsg && (
                  <motion.p
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={cn("mt-3 text-sm font-medium", activationMsg.type === "success" ? "text-emerald-600" : "text-rose-600")}
                  >
                    {activationMsg.text}
                  </motion.p>
                )}
              </div>
            </div>
          )}

          {/* ── SYSTEM INFO TAB ── */}
          {subTab === "system" && systemInfo && (
            <div className='space-y-5'>
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-center justify-between mb-5'>
                  <h3 className='font-bold text-slate-900 dark:text-white'>System Information</h3>
                  <Button variant='outline' size='sm' onClick={handleCopySystemInfo}>
                    <Copy size={14} className='mr-1.5' />
                    {copied ? "Copied!" : "Copy for Support"}
                  </Button>
                </div>

                <div className='space-y-3'>
                  {[
                    { icon: <Monitor size={16} />, label: "App Version", value: `v${systemInfo.appVersion}` },
                    { icon: <Cpu size={16} />, label: "Electron", value: `v${systemInfo.electronVersion}` },
                    { icon: <Cpu size={16} />, label: "Node.js", value: `v${systemInfo.nodeVersion}` },
                    { icon: <Monitor size={16} />, label: "Platform", value: systemInfo.platform },
                    { icon: <Cpu size={16} />, label: "Architecture", value: systemInfo.arch },
                    { icon: <HardDrive size={16} />, label: "User Data", value: systemInfo.userDataPath },
                  ].map((row) => (
                    <div key={row.label} className='flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl'>
                      <div className='text-slate-400'>{row.icon}</div>
                      <span className='text-sm text-slate-500 w-32 shrink-0'>{row.label}</span>
                      <span className='text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono truncate'>{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-center gap-3 mb-4'>
                  <div className='p-2 bg-slate-100 dark:bg-slate-800 rounded-xl'>
                    <FileText size={18} className='text-slate-600 dark:text-slate-400' />
                  </div>
                  <div>
                    <h3 className='font-bold text-slate-900 dark:text-white'>Crash Logs</h3>
                    <p className='text-xs text-slate-500'>Application logs for debugging and support</p>
                  </div>
                </div>

                <div className='bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3 mb-4'>
                  <p className='text-xs text-slate-500 font-medium mb-1'>Log File Location</p>
                  <p className='font-mono text-xs text-slate-700 dark:text-slate-300 break-all'>{systemInfo.logFilePath}</p>
                </div>

                <Button variant='outline' onClick={handleOpenLog} className='w-full justify-center'>
                  <ExternalLink size={14} className='mr-2' />
                  Open Log File
                </Button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </div>
  );
};
