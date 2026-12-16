import { create } from "zustand";
import {
  BUSINESS_MODES,
  isBusinessModeId,
  resolveCapabilities,
  type BusinessModeSelection,
  type Capability,
} from "../config/businessModes";
import type { LicenseStatus } from "../types";

export function isModeAllowedByLicenseStatus(modeId: BusinessModeSelection, licenseStatus: LicenseStatus | null): boolean {
  if (!licenseStatus || licenseStatus.plan === "demo") return true;
  if (!Array.isArray(licenseStatus.modes)) return true;
  if (licenseStatus.status === "expired") return false;
  if (licenseStatus.modes.includes("*")) return true;
  if (modeId === "custom") {
    return (
      licenseStatus.modes.includes("custom") ||
      licenseStatus.plan === "pro" ||
      licenseStatus.plan === "enterprise"
    );
  }
  return licenseStatus.modes.includes(modeId);
}

export function getLicenseAllowedCapabilities(
  licenseStatus: LicenseStatus | null,
  customCapabilities: Capability[] = [],
): Set<Capability> | null {
  if (!licenseStatus || licenseStatus.plan === "demo") return null;
  if (!Array.isArray(licenseStatus.modes)) return null;
  if (licenseStatus.status === "expired") return new Set<Capability>();
  if (licenseStatus.modes.includes("*")) return null;

  const combined: Capability[] = [];
  for (const mode of licenseStatus.modes) {
    if (mode === "custom") {
      combined.push(...customCapabilities);
    } else if (isBusinessModeId(mode)) {
      combined.push(...BUSINESS_MODES[mode].capabilities);
    }
  }
  return new Set(resolveCapabilities(combined));
}

interface LicenseStoreState {
  licenseStatus: LicenseStatus | null;
  isLoaded: boolean;
  hydrate: () => Promise<void>;
  refresh: () => Promise<LicenseStatus | null>;
  isModeAllowed: (modeId: BusinessModeSelection) => boolean;
}

export const useLicenseStore = create<LicenseStoreState>()((set, get) => ({
  licenseStatus: null,
  isLoaded: false,

  hydrate: async () => {
    if (!window.electronAPI?.license?.getStatus) {
      set({ isLoaded: true });
      return;
    }
    try {
      const status = await window.electronAPI.license.getStatus();
      set({ licenseStatus: status, isLoaded: true });
    } catch {
      set({ isLoaded: true });
    }
  },

  refresh: async () => {
    if (!window.electronAPI?.license?.getStatus) return get().licenseStatus;
    try {
      const status = await window.electronAPI.license.getStatus();
      set({ licenseStatus: status, isLoaded: true });
      return status;
    } catch {
      return get().licenseStatus;
    }
  },

  isModeAllowed: (modeId) => isModeAllowedByLicenseStatus(modeId, get().licenseStatus),
}));
