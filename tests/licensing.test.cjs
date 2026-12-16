"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Database = require("better-sqlite3");

const {
  KNOWN_MODE_IDS,
  generateLicenseKeyPair,
  isModeAllowedByLicense,
  signLicensePayload,
  verifySignedLicenseKey,
} = require("../electron/licenseCrypto.cjs");
const { createLicenseService } = require("../electron/licenseService.cjs");
const { runMigrations } = require("../electron/migrations.cjs");
const { SessionManager } = require("../electron/ipcSecurity.cjs");
const { createIpcRouter } = require("../electron/ipcRouter.cjs");
const { registerApplicationIpc } = require("../electron/applicationIpc.cjs");
const { createOrder } = require("../electron/orderService.cjs");
const { recordReturn } = require("../electron/returnService.cjs");
const { finalizeExchange } = require("../electron/exchangeService.cjs");
const { searchProducts } = require("../electron/productSearchService.cjs");
const { hashPin, verifyPin } = require("../electron/pinService.cjs");

const repoRoot = path.resolve(__dirname, "..");

async function createMemoryAppDb() {
  const raw = new Database(":memory:");
  raw.pragma("foreign_keys = ON");
  const db = {
    raw,
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => raw.prepare(sql).run(...params),
    transaction: async (queries) => {
      const tx = raw.transaction((ops) => {
        for (const op of ops) raw.prepare(op.sql).run(...(op.params || []));
      });
      tx(queries);
    },
  };
  await runMigrations(db);
  return { raw, db };
}

test("Ed25519 license tokens verify validly and reject payload/signature/case tampering", () => {
  const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
  const otherKeys = generateLicenseKeyPair();

  const token = signLicensePayload({
    v: 1,
    keyId: "LIC-TEST01",
    plan: "starter",
    modes: ["fashion", "textile"],
    maxTerminals: 1,
    maxStaff: 3,
    storeId: "store-alpha",
    issuedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2027-01-01T00:00:00.000Z",
  }, privateKeyPem);

  const verified = verifySignedLicenseKey(token, { publicKeyPem });
  assert.equal(verified.valid, true);
  assert.equal(verified.payload.plan, "starter");
  assert.deepEqual(verified.payload.modes, ["fashion", "textile"]);
  assert.equal(verified.payload.maxStaff, 3);

  // Tamper payload
  const parts = token.split(".");
  const tamperedPayload = { ...verified.payload, plan: "enterprise", modes: ["*"] };
  const tamperedToken = `${parts[0]}.${Buffer.from(JSON.stringify(tamperedPayload)).toString("base64url")}.${parts[2]}`;
  assert.equal(verifySignedLicenseKey(tamperedToken, { publicKeyPem }).valid, false);

  // Wrong public key
  assert.equal(verifySignedLicenseKey(token, { publicKeyPem: otherKeys.publicKeyPem }).valid, false);

  // Case corruption (regression guard against .toUpperCase())
  assert.equal(verifySignedLicenseKey(token.toUpperCase(), { publicKeyPem }).valid, false);

  // Mode gating helper
  assert.equal(isModeAllowedByLicense("fashion", { status: "active", plan: "starter", modes: ["fashion"] }), true);
  assert.equal(isModeAllowedByLicense("restaurant", { status: "active", plan: "starter", modes: ["fashion"] }), false);
  assert.equal(isModeAllowedByLicense("custom", { status: "active", plan: "starter", modes: ["fashion"] }), false);
  assert.equal(isModeAllowedByLicense("custom", { status: "active", plan: "pro", modes: ["fashion"] }), true);
});

test("licenseService enforces offline signature re-verification, 14-day grace, owner-only expiry, store binding, and clock rollback", async () => {
  const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
  const { raw, db } = await createMemoryAppDb();
  let fakeNowMs = Date.parse("2026-06-01T12:00:00.000Z");

  const service = createLicenseService({
    db,
    publicKeyPem,
    now: () => new Date(fakeNowMs),
    isProduction: () => true,
  });
  await service.initLicenseTable();

  // Production with no key starts expired / owner-only
  const initial = await service.getLicenseStatus();
  assert.equal(initial.status, "expired");
  assert.equal(initial.ownerOnly, true);
  assert.match(initial.terminalFingerprint, /^TM-[A-F0-9]{16}$/);

  // Store-bound key rejected for wrong store
  const storeAKey = signLicensePayload({
    v: 1,
    keyId: "LIC-STOREA",
    plan: "starter",
    modes: ["fashion"],
    maxTerminals: 1,
    maxStaff: 3,
    storeId: "store-a",
    issuedAt: "2026-06-01T00:00:00.000Z",
    expiresAt: "2026-06-11T12:00:00.000Z",
  }, privateKeyPem);
  const wrongStoreRes = await service.activateLicense(storeAKey, { activeStoreId: "store-b" });
  assert.equal(wrongStoreRes.success, false);
  assert.match(wrongStoreRes.error, /bound to store 'store-a'/);

  // Activate on matching store
  const okRes = await service.activateLicense(storeAKey, { activeStoreId: "store-a" });
  assert.equal(okRes.success, true);
  assert.equal(okRes.status, "active");

  // Grace period (day 5 after expiry)
  fakeNowMs = Date.parse("2026-06-16T12:00:00.000Z");
  const graceStatus = await service.getLicenseStatus();
  assert.equal(graceStatus.status, "grace");
  assert.equal(graceStatus.ownerOnly, false);
  assert.equal(graceStatus.daysLeft, 9);

  // Clock rollback detection (> 5 min backward from highest seen timestamp)
  fakeNowMs = Date.parse("2026-06-02T12:00:00.000Z");
  const rollbackStatus = await service.getLicenseStatus();
  assert.equal(rollbackStatus.clockTampered, true);
  assert.equal(rollbackStatus.status, "expired");
  assert.equal(rollbackStatus.ownerOnly, true);

  // Past 14-day grace expiry
  fakeNowMs = Date.parse("2026-06-28T12:00:00.000Z");
  const expiredStatus = await service.getLicenseStatus();
  assert.equal(expiredStatus.status, "expired");
  assert.equal(expiredStatus.ownerOnly, true);
  assert.deepEqual(expiredStatus.modes, []);

  // Re-activate fresh valid key, then tamper SQLite plan column directly
  const freshKey = signLicensePayload({
    v: 1,
    keyId: "LIC-FRESH",
    plan: "starter",
    modes: ["fashion"],
    maxTerminals: 1,
    maxStaff: 3,
    storeId: null,
    issuedAt: "2026-06-28T00:00:00.000Z",
    expiresAt: "2027-06-28T00:00:00.000Z",
  }, privateKeyPem);
  const reactivated = await service.activateLicense(freshKey);
  assert.equal(reactivated.success, true);

  raw.prepare("UPDATE license SET plan = 'enterprise'").run();
  const tamperedStatus = await service.getLicenseStatus();
  assert.equal(tamperedStatus.tampered, true);
  assert.equal(tamperedStatus.status, "expired");
  assert.equal(tamperedStatus.ownerOnly, true);

  raw.close();
});

test("IPC layer enforces licensed modes, active staff limits, and owner-only lock after grace", async () => {
  const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
  const { raw, db } = await createMemoryAppDb();
  let fakeNowMs = Date.parse("2026-06-01T12:00:00.000Z");

  const licenseService = createLicenseService({
    db,
    publicKeyPem,
    now: () => new Date(fakeNowMs),
    isProduction: () => true,
  });
  await licenseService.initLicenseTable();

  const starterKey = signLicensePayload({
    v: 1,
    keyId: "LIC-START",
    plan: "starter",
    modes: ["fashion"],
    maxTerminals: 1,
    maxStaff: 2,
    storeId: null,
    issuedAt: "2026-06-01T00:00:00.000Z",
    expiresAt: "2026-06-10T12:00:00.000Z",
  }, privateKeyPem);
  await licenseService.activateLicense(starterKey);

  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  const sessionManager = new SessionManager(db, { now: () => fakeNowMs });
  const log = { info: () => {}, warn: () => {}, error: () => {} };
  const router = createIpcRouter({ ipcMain, sessionManager, isTrustedSender: () => true, log });

  registerApplicationIpc({
    router,
    sessionManager,
    db,
    app: { getVersion: () => "0.1.0", getPath: () => "/tmp", isPackaged: false, relaunch: () => {}, exit: () => {} },
    dialog: {},
    shell: {},
    log,
    getLogFilePath: () => "/tmp/app.log",
    toAssetUrl: (p) => p,
    searchProducts,
    createOrder,
    recordReturn,
    finalizeExchange,
    clearData: async () => ({ success: true }),
    hashPin,
    verifyPin,
    getLicenseStatus: licenseService.getLicenseStatus,
    activateLicense: licenseService.activateLicense,
    getSyncManager: () => null,
  });

  const invoke = (senderId, channel, payload) =>
    handlers.get(channel)({ sender: { id: senderId, getURL: () => "http://localhost:5173" } }, payload);

  const OWNER = 1;
  const CASHIER = 2;
  await invoke(OWNER, "auth:enrollOwner", { name: "Owner", pin: "2580", confirmPin: "2580" });

  // Allowed mode succeeds; out-of-plan mode is denied
  const okMode = await invoke(OWNER, "settings:setBusinessProfile", {
    businessType: "textile",
    customStockUnit: "",
    businessMode: "fashion",
    customCapabilities: [],
  });
  assert.equal(okMode.success, true);

  const blockedMode = await invoke(OWNER, "settings:setBusinessProfile", {
    businessType: "restaurant",
    customStockUnit: "",
    businessMode: "restaurant",
    customCapabilities: [],
  });
  assert.equal(blockedMode.success, false);
  assert.match(blockedMode.error, /does not include this business mode/);

  // Staff cap: owner (1) + cashier (2) allowed; 3rd active member denied
  const cashierCreate = await invoke(OWNER, "staff:create", { name: "Cashier 1", pin: "1122", role: "cashier" });
  assert.equal(cashierCreate.success, true);

  const overCap = await invoke(OWNER, "staff:create", { name: "Cashier 2", pin: "3344", role: "cashier" });
  assert.equal(overCap.success, false);
  assert.match(overCap.error, /allows up to 2 active staff members/);

  // Advance past 14-day grace period -> cashier PIN denied, owner PIN still allowed to renew
  fakeNowMs = Date.parse("2026-06-30T12:00:00.000Z");
  await invoke(OWNER, "auth:logout");

  const cashierLogin = await invoke(CASHIER, "auth:login", { pin: "1122" });
  assert.equal(cashierLogin.success, false);
  assert.equal(cashierLogin.error.code, "LICENSE_EXPIRED_OWNER_ONLY");

  const ownerLogin = await invoke(OWNER, "auth:login", { pin: "2580" });
  assert.equal(ownerLogin.success, true);
  assert.equal(ownerLogin.session.role, "owner");

  raw.close();
});

test("licenseCrypto mode allowlist stays aligned with Electron businessModes", () => {
  const businessModesTs = fs.readFileSync(path.join(repoRoot, "src/config/businessModes.ts"), "utf8");
  for (const modeId of KNOWN_MODE_IDS) {
    if (modeId === "custom") continue;
    assert.match(businessModesTs, new RegExp(`\\b${modeId}:\\s*\\{`), `${modeId} missing from businessModes.ts`);
  }
});

test("Supabase licensing migration enforces forced RLS and contains no anon grants", () => {
  const sql = fs.readFileSync(path.join(repoRoot, "supabase/migrations/20261216000300_licensing_tables.sql"), "utf8");
  for (const table of ["public.licenses", "public.license_activations"]) {
    assert.match(sql, new RegExp(`alter table ${table.replace(".", "\\.")} enable row level security;`, "i"));
    assert.match(sql, new RegExp(`alter table ${table.replace(".", "\\.")} force row level security;`, "i"));
  }
  assert.match(sql, /public\.user_has_store_access\(store_id\)/i);
  assert.doesNotMatch(sql, /to anon/i);
  assert.doesNotMatch(sql, /x-store-id/i);
});
