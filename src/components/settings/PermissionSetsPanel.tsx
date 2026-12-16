import React, { useState, useEffect, useCallback } from "react";
import { ShieldCheck, Lock, Plus, Trash2, Save, CheckCircle, AlertCircle } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/Card";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { cn } from "../../lib/utils";
import { useAuthStore } from "../../store/useAuthStore";
import { useThemeStore } from "../../store/useThemeStore";
import type { PermissionRules, PermissionSet } from "../../types";

interface PermissionSetsPanelProps {
  onSetsChanged?: () => void;
}

const DEFAULT_CUSTOM_RULES: PermissionRules = {
  discountMaxPercent: 10,
  discountMaxAmountMinor: null,
  refundMaxAmountMinor: 0,
  canComp: false,
  canVoid: false,
  canOpenDrawer: false,
  canEditPrice: false,
  canViewCost: false,
  canAdjustStock: false,
};

const BOOLEAN_RULE_META: Array<{ key: keyof Pick<PermissionRules, "canOpenDrawer" | "canAdjustStock" | "canEditPrice" | "canViewCost" | "canComp" | "canVoid">; label: string; description: string }> = [
  { key: "canOpenDrawer", label: "Cash Drawer Events", description: "Record cash-in and paid-out drawer movements without manager PIN." },
  { key: "canAdjustStock", label: "Adjust Stock", description: "Perform direct stock counts and inventory corrections." },
  { key: "canViewCost", label: "View Cost & Margin", description: "See product cost prices and profit margin calculations." },
  { key: "canEditPrice", label: "Edit Price", description: "Override catalog item price at the register." },
  { key: "canComp", label: "Comp Items", description: "Mark items complimentary without override." },
  { key: "canVoid", label: "Void Sales", description: "Void pending orders or receipts." },
];

export const PermissionSetsPanel: React.FC<PermissionSetsPanelProps> = ({ onSetsChanged }) => {
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency || "PKR";
  const refreshPermissions = useAuthStore((s) => s.refreshPermissions);

  const [sets, setSets] = useState<PermissionSet[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [draft, setDraft] = useState<PermissionRules>(DEFAULT_CUSTOM_RULES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadSets = useCallback(async (preferId?: string) => {
    setLoading(true);
    try {
      if (!window.electronAPI?.permissions?.listSets) return;
      const rows = await window.electronAPI.permissions.listSets();
      setSets(rows);
      const nextSelected = rows.find((s) => s.id === (preferId || selectedId)) || rows[0];
      if (nextSelected) {
        setSelectedId(nextSelected.id);
        setDraft({ ...nextSelected.rules });
      }
    } catch (err) {
      console.error("Failed to load permission sets:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void loadSets();
  }, [loadSets]);

  const selectedSet = sets.find((s) => s.id === selectedId) || null;
  const isLockedOwnerSet = Boolean(selectedSet?.isSystem && selectedSet.name === "Owner");

  const showToast = (type: "success" | "error", text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleSelectSet = (setItem: PermissionSet) => {
    setSelectedId(setItem.id);
    setDraft({ ...setItem.rules });
    setStatusMsg(null);
  };

  const handleSave = async () => {
    if (!selectedSet || isLockedOwnerSet) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const result = await window.electronAPI.permissions.updateSet({ id: selectedSet.id, rules: draft });
      if (!result?.success) {
        showToast("error", result?.error || "Could not update permission set.");
        return;
      }
      await refreshPermissions();
      await loadSets(selectedSet.id);
      onSetsChanged?.();
      showToast("success", `Saved rules for "${selectedSet.name}".`);
    } catch (err: any) {
      showToast("error", err?.message || "Could not save permission set.");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      showToast("error", "Permission set name must be at least 2 characters.");
      return;
    }
    setCreating(true);
    setStatusMsg(null);
    try {
      const result = await window.electronAPI.permissions.createSet({
        name: trimmed,
        rules: DEFAULT_CUSTOM_RULES,
      });
      if (!result?.success || !result.set) {
        showToast("error", result?.error || "Could not create permission set.");
        return;
      }
      setNewName("");
      setShowCreate(false);
      await loadSets(result.set.id);
      onSetsChanged?.();
      showToast("success", `Created permission set "${result.set.name}".`);
    } catch (err: any) {
      showToast("error", err?.message || "Could not create permission set.");
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteSet = async () => {
    if (!selectedSet || selectedSet.isSystem) return;
    setSaving(true);
    try {
      const result = await window.electronAPI.permissions.deleteSet({ id: selectedSet.id });
      if (!result?.success) {
        showToast("error", result?.error || "Could not delete permission set.");
        return;
      }
      await refreshPermissions();
      await loadSets();
      onSetsChanged?.();
      showToast("success", `Deleted permission set "${selectedSet.name}".`);
    } catch (err: any) {
      showToast("error", err?.message || "Could not delete permission set.");
    } finally {
      setSaving(false);
    }
  };

  const refundMode: "blocked" | "capped" | "unlimited" =
    draft.refundMaxAmountMinor === null
      ? "unlimited"
      : draft.refundMaxAmountMinor === 0
        ? "blocked"
        : "capped";

  if (loading && sets.length === 0) {
    return (
      <Card>
        <CardContent className='py-12 flex justify-center'>
          <div className='animate-spin rounded-full h-6 w-6 border-b-2 border-primary' />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className='space-y-4'>
      {statusMsg && (
        <div
          role='status'
          className={cn(
            "flex items-center gap-2 px-4 py-3 rounded-xl border text-sm font-semibold",
            statusMsg.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300",
          )}
        >
          {statusMsg.type === "success" ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      <div className='grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4'>
        {/* Left List of Permission Sets */}
        <Card>
          <CardHeader className='flex flex-row items-center justify-between pb-3'>
            <CardTitle className='text-sm'>Permission Sets</CardTitle>
            <Button size='sm' variant='outline' onClick={() => setShowCreate((v) => !v)} className='h-8 px-2.5 text-xs gap-1'>
              <Plus size={14} /> New
            </Button>
          </CardHeader>
          <CardContent className='space-y-2'>
            {showCreate && (
              <form onSubmit={handleCreateSet} className='p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-dark-border space-y-2 mb-2'>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder='e.g. Senior Cashier'
                  maxLength={60}
                />
                <div className='flex gap-2'>
                  <Button type='button' variant='outline' size='sm' className='flex-1 h-8 text-xs' onClick={() => setShowCreate(false)}>
                    Cancel
                  </Button>
                  <Button type='submit' size='sm' className='flex-1 h-8 text-xs' disabled={creating || newName.trim().length < 2}>
                    {creating ? "Creating..." : "Create"}
                  </Button>
                </div>
              </form>
            )}

            {sets.map((setItem) => {
              const isSelected = setItem.id === selectedId;
              return (
                <button
                  key={setItem.id}
                  type='button'
                  onClick={() => handleSelectSet(setItem)}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-left text-sm transition-colors cursor-pointer",
                    isSelected
                      ? "bg-primary text-white font-bold shadow-sm"
                      : "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium",
                  )}
                >
                  <span className='truncate'>{setItem.name}</span>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0",
                      isSelected
                        ? "bg-white/20 text-white"
                        : setItem.isSystem
                          ? "bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                          : "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
                    )}
                  >
                    {setItem.isSystem ? "System" : "Custom"}
                  </span>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Right Rule Matrix Editor */}
        {selectedSet && (
          <Card>
            <CardHeader className='flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-dark-border pb-4'>
              <div className='flex items-center gap-2.5'>
                <div className='p-2 rounded-xl bg-primary/10 text-primary'>
                  {isLockedOwnerSet ? <Lock size={18} /> : <ShieldCheck size={18} />}
                </div>
                <div>
                  <CardTitle className='text-base'>{selectedSet.name}</CardTitle>
                  <p className='text-xs text-slate-500'>
                    {isLockedOwnerSet
                      ? "Owner permissions remain unlimited so an administrator is never locked out."
                      : "Limits trigger a Manager / Owner PIN override prompt when exceeded."}
                  </p>
                </div>
              </div>
              <div className='flex items-center gap-2'>
                {!selectedSet.isSystem && (
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    disabled={saving}
                    onClick={handleDeleteSet}
                    className='text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-500/30 dark:hover:bg-rose-500/10 gap-1.5'
                  >
                    <Trash2 size={14} /> Delete
                  </Button>
                )}
                {!isLockedOwnerSet && (
                  <Button type='button' size='sm' disabled={saving} onClick={handleSave} className='gap-1.5'>
                    <Save size={14} /> {saving ? "Saving..." : "Save Rules"}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className='pt-5 space-y-6'>
              {/* Numeric Threshold Limits */}
              <div className='grid grid-cols-1 md:grid-cols-3 gap-4'>
                {/* Max Discount % */}
                <div className='p-4 rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5'>
                  <div className='flex items-center justify-between gap-2'>
                    <label className='text-xs font-bold uppercase tracking-wider text-slate-500'>Max Discount %</label>
                    <label className='inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer'>
                      <input
                        type='checkbox'
                        disabled={isLockedOwnerSet}
                        checked={draft.discountMaxPercent === null}
                        onChange={(e) => setDraft({ ...draft, discountMaxPercent: e.target.checked ? null : 10 })}
                        className='rounded accent-primary'
                      />
                      Unlimited
                    </label>
                  </div>
                  {draft.discountMaxPercent === null ? (
                    <p className='text-sm font-bold text-emerald-600 dark:text-emerald-400 py-2'>Unlimited</p>
                  ) : (
                    <Input
                      type='number'
                      min={0}
                      max={100}
                      step={1}
                      disabled={isLockedOwnerSet}
                      value={draft.discountMaxPercent}
                      onChange={(e) => {
                        const num = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setDraft({ ...draft, discountMaxPercent: num });
                      }}
                    />
                  )}
                </div>

                {/* Max Discount Amount */}
                <div className='p-4 rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5'>
                  <div className='flex items-center justify-between gap-2'>
                    <label className='text-xs font-bold uppercase tracking-wider text-slate-500'>Max Discount ({currency})</label>
                    <label className='inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer'>
                      <input
                        type='checkbox'
                        disabled={isLockedOwnerSet}
                        checked={draft.discountMaxAmountMinor === null}
                        onChange={(e) => setDraft({ ...draft, discountMaxAmountMinor: e.target.checked ? null : 50000 })}
                        className='rounded accent-primary'
                      />
                      Unlimited
                    </label>
                  </div>
                  {draft.discountMaxAmountMinor === null ? (
                    <p className='text-sm font-bold text-emerald-600 dark:text-emerald-400 py-2'>Unlimited</p>
                  ) : (
                    <Input
                      type='number'
                      min={0}
                      step={1}
                      disabled={isLockedOwnerSet}
                      value={Math.round(draft.discountMaxAmountMinor / 100)}
                      onChange={(e) => {
                        const major = Math.max(0, Number(e.target.value) || 0);
                        setDraft({ ...draft, discountMaxAmountMinor: Math.round(major * 100) });
                      }}
                    />
                  )}
                </div>

                {/* Max Refund Amount */}
                <div className='p-4 rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5'>
                  <label className='block text-xs font-bold uppercase tracking-wider text-slate-500'>Refund Limit ({currency})</label>
                  <select
                    disabled={isLockedOwnerSet}
                    value={refundMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as "blocked" | "capped" | "unlimited";
                      setDraft({
                        ...draft,
                        refundMaxAmountMinor: nextMode === "unlimited" ? null : nextMode === "blocked" ? 0 : 100000,
                      });
                    }}
                    className='w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg text-xs font-semibold outline-none'
                  >
                    <option value='blocked'>Blocked (Override required)</option>
                    <option value='capped'>Cap at fixed amount</option>
                    <option value='unlimited'>Unlimited</option>
                  </select>
                  {refundMode === "capped" && (
                    <Input
                      type='number'
                      min={1}
                      step={1}
                      disabled={isLockedOwnerSet}
                      value={Math.round((draft.refundMaxAmountMinor || 0) / 100)}
                      onChange={(e) => {
                        const major = Math.max(1, Number(e.target.value) || 1);
                        setDraft({ ...draft, refundMaxAmountMinor: Math.round(major * 100) });
                      }}
                    />
                  )}
                </div>
              </div>

              {/* Boolean Capability Toggles */}
              <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
                {BOOLEAN_RULE_META.map((rule) => (
                  <label
                    key={rule.key}
                    className={cn(
                      "flex items-start gap-3 p-3.5 rounded-2xl border transition-colors min-h-[44px]",
                      isLockedOwnerSet ? "opacity-75 cursor-not-allowed" : "cursor-pointer",
                      draft[rule.key]
                        ? "border-primary/40 bg-primary/5 dark:bg-primary/10"
                        : "border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg/50",
                    )}
                  >
                    <input
                      type='checkbox'
                      disabled={isLockedOwnerSet}
                      checked={Boolean(draft[rule.key])}
                      onChange={(e) => setDraft({ ...draft, [rule.key]: e.target.checked })}
                      className='mt-0.5 w-4 h-4 rounded accent-primary shrink-0'
                    />
                    <span>
                      <span className='block text-sm font-bold text-slate-900 dark:text-white'>{rule.label}</span>
                      <span className='block text-xs text-slate-500 mt-0.5'>{rule.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
};
