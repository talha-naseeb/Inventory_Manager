#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  KNOWN_MODE_IDS,
  LICENSE_PLANS,
  PLAN_PRESETS,
  generateLicenseKeyPair,
  signLicensePayload,
  verifySignedLicenseKey,
} = require("../electron/licenseCrypto.cjs");

const DEFAULT_KEY_FILE = path.resolve(__dirname, "..", ".license-signing-key.local");

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0] || "help", rest: positionals.slice(1), flags };
}

function parseLimitFlag(raw, fallback) {
  if (raw === undefined) return fallback;
  if (raw === "unlimited" || raw === "null") return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1) {
    throw new Error(`Invalid limit '${raw}'. Use a positive integer or 'unlimited'.`);
  }
  return num;
}

function printHelp() {
  console.log(`InventoriMan Ed25519 License Key CLI

Commands:
  init [--key-file <path>]
    Generate an Ed25519 keypair, save the private key locally (never commit), and print the public key PEM.

  issue --plan <${LICENSE_PLANS.join("|")}> --modes <csv|*> [options]
    --max-staff <n|unlimited>       Override plan staff cap
    --max-terminals <n|unlimited>   Override plan terminal cap
    --days <n|perpetual>            Validity period in days (default: 365)
    --store <storeId>               Bind license to a specific cloud store_id
    --notes <text>                  Optional customer note
    --key-file <path>               PKCS#8 private key PEM path (default: .license-signing-key.local)

  verify <licenseKey> [--pub-file <path>]
    Verify a signed license key and print its decoded JSON payload.
`);
}

function main() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));

  if (command === "help" || flags.help) {
    printHelp();
    return;
  }

  if (command === "init") {
    const keyFile = path.resolve(flags["key-file"] || DEFAULT_KEY_FILE);
    if (fs.existsSync(keyFile) && !flags.force) {
      throw new Error(`Private key already exists at ${keyFile}. Pass --force to overwrite.`);
    }
    const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
    fs.writeFileSync(keyFile, privateKeyPem, { mode: 0o600 });
    console.log(`Private key saved to: ${keyFile} (keep secret — never commit!)`);
    console.log("\nPublic Key PEM (embed in electron/licenseCrypto.cjs if rotating keys):\n");
    console.log(publicKeyPem);
    return;
  }

  if (command === "issue") {
    const plan = String(flags.plan || "starter").toLowerCase();
    if (!LICENSE_PLANS.includes(plan)) {
      throw new Error(`Invalid --plan '${plan}'. Expected one of: ${LICENSE_PLANS.join(", ")}`);
    }
    const preset = PLAN_PRESETS[plan];
    const modesRaw = String(flags.modes || (plan === "enterprise" ? "*" : "textile"));
    const modes = modesRaw.split(",").map((m) => m.trim()).filter(Boolean);
    for (const mode of modes) {
      if (mode !== "*" && !KNOWN_MODE_IDS.includes(mode)) {
        throw new Error(`Unknown mode '${mode}'. Valid modes: *, ${KNOWN_MODE_IDS.join(", ")}`);
      }
    }

    const maxStaff = parseLimitFlag(flags["max-staff"], preset.maxStaff);
    const maxTerminals = parseLimitFlag(flags["max-terminals"], preset.maxTerminals);
    const daysRaw = flags.days === undefined ? "365" : String(flags.days);
    const issuedAt = new Date();
    let expiresAt = null;
    if (daysRaw !== "perpetual" && daysRaw !== "null") {
      const days = Number(daysRaw);
      if (!Number.isFinite(days) || days <= 0) {
        throw new Error(`Invalid --days '${daysRaw}'. Use a positive number or 'perpetual'.`);
      }
      expiresAt = new Date(issuedAt.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
    }

    const keyFile = path.resolve(flags["key-file"] || DEFAULT_KEY_FILE);
    if (!fs.existsSync(keyFile)) {
      throw new Error(`Private signing key not found at ${keyFile}. Run 'node scripts/license-keygen.cjs init' first.`);
    }
    const privateKeyPem = fs.readFileSync(keyFile, "utf8");

    const keyId = `LIC-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const payload = {
      v: 1,
      keyId,
      plan,
      modes,
      maxTerminals,
      maxStaff,
      storeId: typeof flags.store === "string" ? flags.store.trim() : null,
      issuedAt: issuedAt.toISOString(),
      expiresAt,
      ...(typeof flags.notes === "string" ? { notes: flags.notes.trim() } : {}),
    };

    const token = signLicensePayload(payload, privateKeyPem);
    console.log("License Key:\n");
    console.log(token);
    console.log("\nPayload:\n");
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (command === "verify") {
    const token = rest[0];
    if (!token) {
      throw new Error("Provide a license key to verify.");
    }
    const pubPem = flags["pub-file"] ? fs.readFileSync(path.resolve(flags["pub-file"]), "utf8") : undefined;
    const result = verifySignedLicenseKey(token, pubPem ? { publicKeyPem: pubPem } : {});
    if (!result.valid) {
      console.error(`INVALID (${result.code}): ${result.error}`);
      process.exitCode = 1;
      return;
    }
    console.log("VALID LICENSE KEY");
    console.log(JSON.stringify(result.payload, null, 2));
    return;
  }

  printHelp();
  process.exitCode = 1;
}

try {
  main();
} catch (err) {
  console.error("Error:", err.message);
  process.exitCode = 1;
}
