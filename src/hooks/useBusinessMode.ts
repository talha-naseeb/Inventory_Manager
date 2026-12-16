import { useCallback, useMemo } from "react";
import { create } from "zustand";
import {
  getBusinessMode,
  resolveCapabilities,
  type BusinessMode,
  type BusinessModeSelection,
  type Capability,
} from "../config/businessModes";
import { useBusinessProfileStore } from "../store/useBusinessProfileStore";
import { getLicenseAllowedCapabilities, useLicenseStore } from "../store/useLicenseStore";

/**
 * The capability engine's React surface (MASTER_PLAN.md Phase 0).
 *
 * Screens ask `hasCapability('tables')` — never the mode name. Capability
 * resolution order:
 *   1. mode flags (or hand-picked flags for the "custom" selection)
 *   2. DEV overrides (local testing only, never persisted)
 *   3. license entitlements  — Phase 2 intersection
 *   4. role permission matrix — Phase 3 seam, currently allow-all
 */

export function useBusinessMode(): {
  modeId: BusinessModeSelection;
  mode: BusinessMode;
  capabilities: Capability[];
  hasCapability: (flag: Capability) => boolean;
} {
  const selection = useBusinessProfileStore((s) => s.businessMode);
  const customCapabilities = useBusinessProfileStore((s) => s.customCapabilities);
  const devOverrides = useDevCapabilityOverrides((s) => s.overrides);
  const licenseStatus = useLicenseStore((s) => s.licenseStatus);

  const { capabilities, mode } = useMemo(() => {
    const base: Capability[] =
      selection === "custom" ? customCapabilities : getBusinessMode(selection).capabilities;
    let resolved = resolveCapabilities(base);

    const licenseAllowed = getLicenseAllowedCapabilities(licenseStatus, customCapabilities);
    if (licenseAllowed) {
      resolved = resolveCapabilities(resolved.filter((flag) => licenseAllowed.has(flag)));
    }

    if (import.meta.env.DEV) {
      const forced = new Set<Capability>();
      const removed = new Set<Capability>();
      for (const [flag, value] of Object.entries(devOverrides) as Array<[Capability, boolean]>) {
        (value ? forced : removed).add(flag);
      }
      resolved = resolveCapabilities([
        ...resolved.filter((flag) => !removed.has(flag)),
        ...forced,
      ]);
    }

    // Phase 3 seam: intersect with the role permission matrix here.
    return { capabilities: resolved, mode: getBusinessMode(selection) };
  }, [selection, customCapabilities, devOverrides, licenseStatus]);

  const hasCapability = useCallback(
    (flag: Capability) => capabilities.includes(flag),
    [capabilities],
  );

  return { modeId: selection, mode, capabilities, hasCapability };
}

/* ── DEV-only capability overrides (never persisted, never shipped) ── */

interface DevOverridesState {
  overrides: Partial<Record<Capability, boolean>>;
  /** `null` clears the override for a flag (falls back to the mode). */
  setOverride: (flag: Capability, value: boolean | null) => void;
  clearAll: () => void;
}

export const useDevCapabilityOverrides = create<DevOverridesState>()((set) => ({
  overrides: {},
  setOverride: (flag, value) =>
    set((state) => {
      const overrides = { ...state.overrides };
      if (value === null) delete overrides[flag];
      else overrides[flag] = value;
      return { overrides };
    }),
  clearAll: () => set({ overrides: {} }),
}));
