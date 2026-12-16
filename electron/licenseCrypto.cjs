"use strict";

const crypto = require("node:crypto");

const LICENSE_PREFIX = "INV1";
const LICENSE_PLANS = Object.freeze(["starter", "growth", "pro", "enterprise"]);
const GRACE_PERIOD_DAYS = 14;

// Keep aligned with src/config/businessModes.ts and electron/applicationIpc.cjs.
const KNOWN_MODE_IDS = Object.freeze([
  "fashion",
  "textile",
  "grocery",
  "restaurant",
  "bakery",
  "pharmacy",
  "electronics",
  "jewelry",
  "salon",
  "hardware",
  "books",
  "general",
  "custom",
]);

const PLAN_PRESETS = Object.freeze({
  starter: Object.freeze({ label: "Starter", maxTerminals: 1, maxStaff: 3 }),
  growth: Object.freeze({ label: "Growth", maxTerminals: 3, maxStaff: 10 }),
  pro: Object.freeze({ label: "Pro", maxTerminals: 10, maxStaff: 25 }),
  enterprise: Object.freeze({ label: "Enterprise", maxTerminals: null, maxStaff: null }),
});

const DEFAULT_LICENSE_PUBLIC_KEY_PEM = [
  "-----BEGIN PUBLIC KEY-----",
  "MCowBQYDK2VwAyEAcBGLSIC2tB1K8fYC40WSmF9yNSzsABW6rQFOQfDNeiU=",
  "-----END PUBLIC KEY-----",
  "",
].join("\n");

function getEffectivePublicKeyPem() {
  const override = process.env.INVENTORIMAN_LICENSE_PUBLIC_KEY;
  if (typeof override === "string" && override.trim()) {
    return override.replace(/\\n/g, "\n").trim();
  }
  return DEFAULT_LICENSE_PUBLIC_KEY_PEM;
}

function generateLicenseKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

function isIsoDateString(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  return Number.isFinite(Date.parse(value));
}

function normalizePositiveLimit(value, label) {
  if (value === null || value === undefined || value === "") return null;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be null (unlimited) or a positive integer.`);
  }
  return value;
}

function normalizeLicensePayload(raw, allowedModeIds = KNOWN_MODE_IDS) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("License payload must be an object.");
  }
  if (raw.v !== 1) {
    throw new Error("Unsupported license payload version.");
  }

  const keyId = typeof raw.keyId === "string" ? raw.keyId.trim() : "";
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(keyId)) {
    throw new Error("License keyId is invalid.");
  }

  const plan = typeof raw.plan === "string" ? raw.plan.trim().toLowerCase() : "";
  if (!LICENSE_PLANS.includes(plan)) {
    throw new Error(`Unsupported license plan '${raw.plan}'.`);
  }

  if (!Array.isArray(raw.modes) || raw.modes.length === 0) {
    throw new Error("License must allow at least one business mode.");
  }
  const modes = [];
  const seenModes = new Set();
  for (const mode of raw.modes) {
    if (typeof mode !== "string" || !mode.trim()) {
      throw new Error("License modes must be non-empty strings.");
    }
    const cleanMode = mode.trim();
    if (cleanMode !== "*" && !allowedModeIds.includes(cleanMode)) {
      throw new Error(`Unknown business mode '${cleanMode}' in license payload.`);
    }
    if (!seenModes.has(cleanMode)) {
      seenModes.add(cleanMode);
      modes.push(cleanMode);
    }
  }

  const maxTerminals = normalizePositiveLimit(raw.maxTerminals, "maxTerminals");
  const maxStaff = normalizePositiveLimit(raw.maxStaff, "maxStaff");

  let storeId = null;
  if (raw.storeId !== null && raw.storeId !== undefined && raw.storeId !== "") {
    if (typeof raw.storeId !== "string" || !/^[A-Za-z0-9_-]{3,64}$/.test(raw.storeId.trim())) {
      throw new Error("License storeId must be null or 3-64 alphanumeric/dash/underscore characters.");
    }
    storeId = raw.storeId.trim();
  }

  if (!isIsoDateString(raw.issuedAt)) {
    throw new Error("License issuedAt must be a valid ISO timestamp.");
  }
  const issuedAt = new Date(raw.issuedAt).toISOString();

  let expiresAt = null;
  if (raw.expiresAt !== null && raw.expiresAt !== undefined && raw.expiresAt !== "") {
    if (!isIsoDateString(raw.expiresAt)) {
      throw new Error("License expiresAt must be null or a valid ISO timestamp.");
    }
    expiresAt = new Date(raw.expiresAt).toISOString();
  }

  const notes = typeof raw.notes === "string" && raw.notes.trim() ? raw.notes.trim().slice(0, 200) : null;

  return {
    v: 1,
    keyId,
    plan,
    modes,
    maxTerminals,
    maxStaff,
    storeId,
    issuedAt,
    expiresAt,
    ...(notes ? { notes } : {}),
  };
}

function signLicensePayload(payload, privateKeyPem) {
  if (typeof privateKeyPem !== "string" || !privateKeyPem.includes("PRIVATE KEY")) {
    throw new Error("A valid PKCS#8 Ed25519 private key PEM is required.");
  }
  const normalized = normalizeLicensePayload(payload);
  const payloadB64 = Buffer.from(JSON.stringify(normalized), "utf8").toString("base64url");
  const signingInput = `${LICENSE_PREFIX}.${payloadB64}`;
  const signature = crypto.sign(null, Buffer.from(signingInput, "utf8"), privateKeyPem);
  return `${signingInput}.${signature.toString("base64url")}`;
}

function verifySignedLicenseKey(token, { publicKeyPem = getEffectivePublicKeyPem(), allowedModeIds = KNOWN_MODE_IDS } = {}) {
  try {
    if (typeof token !== "string") {
      return { valid: false, code: "INVALID_FORMAT", error: "License key must be a string." };
    }
    const trimmed = token.trim();
    const parts = trimmed.split(".");
    if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX || !parts[1] || !parts[2]) {
      return { valid: false, code: "INVALID_FORMAT", error: "Invalid license key format. Expected a signed INV1 license key." };
    }

    const signingInput = `${parts[0]}.${parts[1]}`;
    const sigBytes = Buffer.from(parts[2], "base64url");
    if (sigBytes.length !== 64) {
      return { valid: false, code: "INVALID_SIGNATURE", error: "Invalid license key signature." };
    }

    const ok = crypto.verify(null, Buffer.from(signingInput, "utf8"), publicKeyPem, sigBytes);
    if (!ok) {
      return { valid: false, code: "INVALID_SIGNATURE", error: "License key signature verification failed." };
    }

    const parsed = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    const normalized = normalizeLicensePayload(parsed, allowedModeIds);
    return { valid: true, payload: normalized };
  } catch (err) {
    return { valid: false, code: "INVALID_PAYLOAD", error: err.message || "Malformed license key." };
  }
}

function isModeAllowedByLicense(modeId, licenseStatus) {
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

module.exports = {
  LICENSE_PREFIX,
  LICENSE_PLANS,
  KNOWN_MODE_IDS,
  PLAN_PRESETS,
  GRACE_PERIOD_DAYS,
  DEFAULT_LICENSE_PUBLIC_KEY_PEM,
  getEffectivePublicKeyPem,
  generateLicenseKeyPair,
  normalizeLicensePayload,
  signLicensePayload,
  verifySignedLicenseKey,
  isModeAllowedByLicense,
};
