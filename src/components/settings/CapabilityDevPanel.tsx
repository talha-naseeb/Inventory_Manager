import React from "react";
import { FlaskConical } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/Card";
import { CAPABILITIES, CAPABILITY_DEFS, type Capability } from "../../config/businessModes";
import { useBusinessMode, useDevCapabilityOverrides } from "../../hooks/useBusinessMode";
import { cn } from "../../lib/utils";

/**
 * DEV-ONLY capability override panel (MASTER_PLAN.md Phase 0, task 0.5).
 * Lets a developer force any capability on/off to test mode gating without
 * switching modes. Overrides are session-only and compiled out of prod:
 * the parent mounts this only when `import.meta.env.DEV` is true.
 */
export const CapabilityDevPanel: React.FC = () => {
  const { mode, modeId, capabilities } = useBusinessMode();
  const overrides = useDevCapabilityOverrides((s) => s.overrides);
  const setOverride = useDevCapabilityOverrides((s) => s.setOverride);
  const clearAll = useDevCapabilityOverrides((s) => s.clearAll);

  if (!import.meta.env.DEV) return null;

  const overrideCount = Object.keys(overrides).length;

  const cycle = (flag: Capability) => {
    const current = overrides[flag];
    // auto -> on -> off -> auto
    setOverride(flag, current === undefined ? true : current === true ? false : null);
  };

  return (
    <Card className='border-2 border-dashed border-amber-400 dark:border-amber-500/50 dark:bg-dark-surface'>
      <CardHeader className='pb-4 border-b border-amber-200 dark:border-amber-500/20'>
        <div className='flex items-center justify-between gap-3'>
          <div className='flex items-center gap-3'>
            <div className='p-2 bg-amber-100 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 rounded-lg'>
              <FlaskConical size={20} />
            </div>
            <div>
              <CardTitle className='text-lg flex items-center gap-2'>
                Capability overrides
                <span className='rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white'>
                  Dev only
                </span>
              </CardTitle>
              <p className='text-xs text-slate-500'>
                Mode: <span className='font-bold'>{mode.label}</span> ({modeId}) · {capabilities.length} active capabilities
                {overrideCount > 0 && <span className='font-bold text-amber-600'> · {overrideCount} overridden</span>}
              </p>
            </div>
          </div>
          {overrideCount > 0 && (
            <button
              type='button'
              onClick={clearAll}
              className='rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-500 hover:border-amber-400 hover:text-amber-600 dark:border-dark-border'
            >
              Reset all
            </button>
          )}
        </div>
      </CardHeader>
      <CardContent className='pt-4'>
        <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'>
          {CAPABILITIES.map((flag) => {
            const state = overrides[flag];
            const label = state === undefined ? "Auto" : state ? "On" : "Off";
            return (
              <button
                key={flag}
                type='button'
                onClick={() => cycle(flag)}
                title={`${CAPABILITY_DEFS[flag].description} — click to cycle Auto → On → Off`}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all",
                  state === undefined
                    ? "border-slate-200 dark:border-dark-border"
                    : state
                      ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10"
                      : "border-rose-300 bg-rose-50 dark:bg-rose-500/10",
                )}
              >
                <span className='text-xs font-bold text-slate-700 dark:text-slate-200'>{CAPABILITY_DEFS[flag].label}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-black uppercase",
                    state === undefined
                      ? "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300"
                      : state
                        ? "bg-emerald-500 text-white"
                        : "bg-rose-500 text-white",
                  )}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
        <p className='mt-3 text-[11px] text-slate-400'>Click a capability to cycle Auto → On → Off. Overrides apply instantly and never persist.</p>
      </CardContent>
    </Card>
  );
};
