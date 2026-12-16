"use strict";

const crypto = require("node:crypto");
const os = require("node:os");
const {
  GRACE_PERIOD_DAYS,
  getEffectivePublicKeyPem,
  verifySignedLicenseKey,
} = require("./licenseCrypto.cjs");

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000;

function isProductionLicenseMode() {
  return process.env.NODE_ENV === "production" || process.env.INVENTORIMAN_LICENSE_MODE === "production";
}

function createLicenseService({
  db = null,
  publicKeyPem = null,
  now = () => new Date(),
  isProduction = isProductionLicenseMode,
} = {}) {
  const resolvePublicKey = () => publicKeyPem || getEffectivePublicKeyPem();
  const resolveDb = () => db || require("./db.cjs").db;

  async function hasTable(tableName) {
    try {
      const row = await resolveDb().get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [tableName]);
      return Boolean(row);
    } catch {
      return false;
    }
  }

  async function getSetting(key) {
    if (!(await hasTable("settings"))) return null;
    try {
      const row = await resolveDb().get("SELECT value FROM settings WHERE key = ?", [key]);
      return row?.value ?? null;
    } catch {
      return null;
    }
  }

  async function setSetting(key, value) {
    if (!(await hasTable("settings"))) return;
    await resolveDb().run(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
      [key, value],
    );
  }

  async function getTerminalFingerprint() {
    const existing = await getSetting("terminal_fingerprint");
    if (typeof existing === "string" && /^TM-[A-F0-9]{16}$/.test(existing.trim())) {
      return existing.trim();
    }
    const seed = [os.hostname(), os.platform(), os.arch(), crypto.randomBytes(16).toString("hex")].join("|");
    const fingerprint = `TM-${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 16).toUpperCase()}`;
    await setSetting("terminal_fingerprint", fingerprint);
    return fingerprint;
  }

  async function evaluateClock() {
    const wallNow = new Date(now());
    const wallMs = wallNow.getTime();
    const lastSeenRaw = await getSetting("license_last_seen_at");
    const lastSeenMs = lastSeenRaw && Number.isFinite(Date.parse(lastSeenRaw)) ? Date.parse(lastSeenRaw) : null;

    let clockTampered = false;
    let effectiveMs = wallMs;

    if (lastSeenMs !== null && wallMs < lastSeenMs - CLOCK_ROLLBACK_TOLERANCE_MS) {
      clockTampered = true;
      effectiveMs = Math.max(wallMs, lastSeenMs);
    } else if (lastSeenMs === null || wallMs > lastSeenMs) {
      await setSetting("license_last_seen_at", wallNow.toISOString());
    }

    return {
      clockTampered,
      wallNow,
      effectiveNow: new Date(effectiveMs),
    };
  }

  async function initLicenseTable() {
    try {
      const database = resolveDb();
      await database.run(`
        CREATE TABLE IF NOT EXISTS license (
          id TEXT PRIMARY KEY,
          key TEXT UNIQUE NOT NULL,
          plan TEXT DEFAULT 'basic',
          activated_at TEXT,
          expires_at TEXT,
          grace_until TEXT,
          status TEXT DEFAULT 'active',
          payload_json TEXT,
          modes_json TEXT,
          max_terminals INTEGER,
          max_staff INTEGER,
          store_id TEXT,
          key_id TEXT,
          terminal_fingerprint TEXT
        )
      `);

      const existing = await database.get("SELECT COUNT(*) as count FROM license");
      if (Number(existing?.count || 0) === 0 && !isProduction()) {
        const terminalFingerprint = await getTerminalFingerprint();
        await database.run(
          `
          INSERT INTO license (id, key, plan, activated_at, expires_at, grace_until, status, modes_json, max_terminals, max_staff, store_id, key_id, terminal_fingerprint)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
          [
            crypto.randomUUID(),
            "DEMO-0000-0000-0000",
            "demo",
            new Date(now()).toISOString(),
            null,
            null,
            "active",
            JSON.stringify(["*"]),
            null,
            null,
            null,
            "DEMO",
            terminalFingerprint,
          ],
        );
      }
    } catch (err) {
      console.error("License table init error:", err);
    }
  }

  function rowMatchesPayload(licenseRow, payload) {
    if (!licenseRow || !payload) return false;
    if (licenseRow.plan && licenseRow.plan !== payload.plan) return false;
    if ((licenseRow.expires_at || null) !== (payload.expiresAt || null)) return false;
    if (licenseRow.max_staff !== undefined && (licenseRow.max_staff ?? null) !== (payload.maxStaff ?? null)) return false;
    if (licenseRow.max_terminals !== undefined && (licenseRow.max_terminals ?? null) !== (payload.maxTerminals ?? null)) return false;
    if (licenseRow.modes_json) {
      try {
        const storedModes = JSON.parse(licenseRow.modes_json);
        if (JSON.stringify(storedModes) !== JSON.stringify(payload.modes)) return false;
      } catch {
        return false;
      }
    }
    if (licenseRow.store_id !== undefined && (licenseRow.store_id || null) !== (payload.storeId || null)) {
      return false;
    }
    return true;
  }

  async function getLicenseStatus() {
    try {
      const terminalFingerprint = await getTerminalFingerprint();
      const { clockTampered, effectiveNow } = await evaluateClock();
      const license = await resolveDb().get("SELECT * FROM license LIMIT 1");

      if (!license) {
        return {
          status: "expired",
          ownerOnly: true,
          clockTampered,
          tampered: false,
          daysLeft: 0,
          terminalFingerprint,
          plan: "unlicensed",
          modes: [],
          maxStaff: 0,
          maxTerminals: 0,
          storeId: null,
          keyId: null,
          license: null,
        };
      }

      if (license.plan === "demo" && license.key === "DEMO-0000-0000-0000" && !isProduction()) {
        return {
          status: clockTampered ? "expired" : "active",
          ownerOnly: clockTampered,
          clockTampered,
          tampered: false,
          daysLeft: clockTampered ? 0 : null,
          terminalFingerprint,
          plan: "demo",
          modes: ["*"],
          maxStaff: null,
          maxTerminals: null,
          storeId: null,
          keyId: "DEMO",
          license: {
            ...license,
            modes: ["*"],
            max_staff: null,
            max_terminals: null,
          },
        };
      }

      const verification = verifySignedLicenseKey(license.key, { publicKeyPem: resolvePublicKey() });
      const rowIntact = verification.valid && rowMatchesPayload(license, verification.payload);

      if (!verification.valid || !rowIntact) {
        return {
          status: "expired",
          ownerOnly: true,
          clockTampered,
          tampered: true,
          daysLeft: 0,
          terminalFingerprint,
          plan: license.plan || "invalid",
          modes: [],
          maxStaff: 0,
          maxTerminals: 0,
          storeId: license.store_id || null,
          keyId: license.key_id || null,
          license,
        };
      }

      const payload = verification.payload;
      const activeCloudStoreId = await getSetting("cloud_store_id");
      const storeMismatch = Boolean(
        payload.storeId &&
        typeof activeCloudStoreId === "string" &&
        activeCloudStoreId.trim() &&
        activeCloudStoreId.trim() !== "default" &&
        payload.storeId !== activeCloudStoreId.trim(),
      );

      if (storeMismatch || clockTampered) {
        return {
          status: "expired",
          ownerOnly: true,
          clockTampered,
          tampered: storeMismatch,
          storeMismatch,
          daysLeft: 0,
          terminalFingerprint,
          plan: payload.plan,
          modes: [],
          maxStaff: 0,
          maxTerminals: 0,
          storeId: payload.storeId,
          keyId: payload.keyId,
          license: {
            ...license,
            plan: payload.plan,
            expires_at: payload.expiresAt,
            modes: payload.modes,
            max_staff: payload.maxStaff,
            max_terminals: payload.maxTerminals,
          },
        };
      }

      if (!payload.expiresAt) {
        return {
          status: "active",
          ownerOnly: false,
          clockTampered: false,
          tampered: false,
          daysLeft: null,
          terminalFingerprint,
          plan: payload.plan,
          modes: payload.modes,
          maxStaff: payload.maxStaff,
          maxTerminals: payload.maxTerminals,
          storeId: payload.storeId,
          keyId: payload.keyId,
          license: {
            ...license,
            plan: payload.plan,
            expires_at: null,
            grace_until: null,
            modes: payload.modes,
            max_staff: payload.maxStaff,
            max_terminals: payload.maxTerminals,
          },
        };
      }

      const expiresAt = new Date(payload.expiresAt);
      const graceUntil = new Date(expiresAt.getTime() + GRACE_PERIOD_DAYS * MS_PER_DAY);

      if (effectiveNow <= expiresAt) {
        const daysLeft = Math.max(1, Math.ceil((expiresAt.getTime() - effectiveNow.getTime()) / MS_PER_DAY));
        return {
          status: "active",
          ownerOnly: false,
          clockTampered: false,
          tampered: false,
          daysLeft,
          terminalFingerprint,
          plan: payload.plan,
          modes: payload.modes,
          maxStaff: payload.maxStaff,
          maxTerminals: payload.maxTerminals,
          storeId: payload.storeId,
          keyId: payload.keyId,
          license: {
            ...license,
            plan: payload.plan,
            expires_at: payload.expiresAt,
            grace_until: graceUntil.toISOString(),
            modes: payload.modes,
            max_staff: payload.maxStaff,
            max_terminals: payload.maxTerminals,
          },
        };
      }

      if (effectiveNow <= graceUntil) {
        const daysLeft = Math.max(1, Math.ceil((graceUntil.getTime() - effectiveNow.getTime()) / MS_PER_DAY));
        return {
          status: "grace",
          ownerOnly: false,
          clockTampered: false,
          tampered: false,
          daysLeft,
          terminalFingerprint,
          plan: payload.plan,
          modes: payload.modes,
          maxStaff: payload.maxStaff,
          maxTerminals: payload.maxTerminals,
          storeId: payload.storeId,
          keyId: payload.keyId,
          license: {
            ...license,
            plan: payload.plan,
            expires_at: payload.expiresAt,
            grace_until: graceUntil.toISOString(),
            modes: payload.modes,
            max_staff: payload.maxStaff,
            max_terminals: payload.maxTerminals,
          },
        };
      }

      return {
        status: "expired",
        ownerOnly: true,
        clockTampered: false,
        tampered: false,
        daysLeft: 0,
        terminalFingerprint,
        plan: payload.plan,
        modes: [],
        maxStaff: 0,
        maxTerminals: 0,
        storeId: payload.storeId,
        keyId: payload.keyId,
        license: {
          ...license,
          plan: payload.plan,
          expires_at: payload.expiresAt,
          grace_until: graceUntil.toISOString(),
          modes: payload.modes,
          max_staff: payload.maxStaff,
          max_terminals: payload.maxTerminals,
        },
      };
    } catch (err) {
      console.error("License check error:", err);
      if (isProduction()) {
        return {
          status: "expired",
          ownerOnly: true,
          clockTampered: false,
          tampered: true,
          daysLeft: 0,
          terminalFingerprint: null,
          plan: "unknown",
          modes: [],
          maxStaff: 0,
          maxTerminals: 0,
          storeId: null,
          keyId: null,
          license: null,
        };
      }
      return {
        status: "active",
        ownerOnly: false,
        clockTampered: false,
        tampered: false,
        daysLeft: null,
        terminalFingerprint: null,
        plan: "demo",
        modes: ["*"],
        maxStaff: null,
        maxTerminals: null,
        storeId: null,
        keyId: "DEMO",
        license: null,
      };
    }
  }

  async function activateLicense(key, { activeStoreId = null, actorStaffId = null } = {}) {
    try {
      const trimmedKey = typeof key === "string" ? key.trim() : "";
      if (!trimmedKey || trimmedKey.length < 16) {
        return { success: false, error: "Invalid license key format. Paste the full INV1 signed key." };
      }

      const verification = verifySignedLicenseKey(trimmedKey, { publicKeyPem: resolvePublicKey() });
      if (!verification.valid) {
        return { success: false, error: verification.error || "Invalid or forged license key." };
      }

      const payload = verification.payload;
      const cloudStoreId = (await getSetting("cloud_store_id")) || activeStoreId;
      if (
        payload.storeId &&
        typeof cloudStoreId === "string" &&
        cloudStoreId.trim() &&
        cloudStoreId.trim() !== "default" &&
        payload.storeId !== cloudStoreId.trim()
      ) {
        return {
          success: false,
          error: `This license key is bound to store '${payload.storeId}' and cannot be activated on store '${cloudStoreId.trim()}'.`,
        };
      }

      const { clockTampered, effectiveNow, wallNow } = await evaluateClock();
      if (clockTampered) {
        return {
          success: false,
          error: "System clock rollback detected. Correct your device date and time before activating a license.",
        };
      }

      const expiresAt = payload.expiresAt ? new Date(payload.expiresAt) : null;
      const graceUntil = expiresAt ? new Date(expiresAt.getTime() + GRACE_PERIOD_DAYS * MS_PER_DAY) : null;
      if (graceUntil && effectiveNow > graceUntil) {
        return {
          success: false,
          error: "This license key has expired and is past its 14-day grace period.",
        };
      }

      const status = expiresAt && effectiveNow > expiresAt ? "grace" : "active";
      const terminalFingerprint = await getTerminalFingerprint();
      const activatedAt = wallNow.toISOString();

      const ops = [
        { sql: "DELETE FROM license", params: [] },
        {
          sql: `
            INSERT INTO license (
              id, key, plan, activated_at, expires_at, grace_until, status,
              payload_json, modes_json, max_terminals, max_staff, store_id, key_id, terminal_fingerprint
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          params: [
            crypto.randomUUID(),
            trimmedKey,
            payload.plan,
            activatedAt,
            payload.expiresAt,
            graceUntil ? graceUntil.toISOString() : null,
            status,
            JSON.stringify(payload),
            JSON.stringify(payload.modes),
            payload.maxTerminals,
            payload.maxStaff,
            payload.storeId,
            payload.keyId,
            terminalFingerprint,
          ],
        },
      ];

      if (actorStaffId && (await hasTable("audit_logs"))) {
        ops.push({
          sql: "INSERT INTO audit_logs (id, store_id, staff_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
          params: [
            crypto.randomUUID(),
            (typeof cloudStoreId === "string" && cloudStoreId.trim()) || "default",
            actorStaffId,
            "license.activated",
            "license",
            payload.keyId,
            JSON.stringify({
              plan: payload.plan,
              modes: payload.modes,
              maxStaff: payload.maxStaff,
              maxTerminals: payload.maxTerminals,
              storeId: payload.storeId,
              expiresAt: payload.expiresAt,
              terminalFingerprint,
            }),
          ],
        });
      }

      await resolveDb().transaction(ops);

      return {
        success: true,
        status,
        plan: payload.plan,
        modes: payload.modes,
        maxStaff: payload.maxStaff,
        maxTerminals: payload.maxTerminals,
        storeId: payload.storeId,
        expiresAt: payload.expiresAt,
        keyId: payload.keyId,
        terminalFingerprint,
      };
    } catch (err) {
      console.error("License activation error:", err);
      return { success: false, error: "Activation failed. Please try again." };
    }
  }

  return {
    initLicenseTable,
    getLicenseStatus,
    activateLicense,
    getTerminalFingerprint,
  };
}

const defaultService = createLicenseService();

module.exports = {
  createLicenseService,
  initLicenseTable: defaultService.initLicenseTable,
  getLicenseStatus: defaultService.getLicenseStatus,
  activateLicense: defaultService.activateLicense,
  getTerminalFingerprint: defaultService.getTerminalFingerprint,
  isProductionLicenseMode,
};
