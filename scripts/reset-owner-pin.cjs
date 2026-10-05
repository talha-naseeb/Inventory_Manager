#!/usr/bin/env node
/**
 * reset-owner-pin.cjs — one-off owner PIN reset for inventoriMan.
 *
 * Run this on the same machine/installation whose PIN was forgotten:
 *
 *   1. Quit the inventoriMan app completely (the lockout timer is in-memory,
 *      so quitting also clears any active PIN lockout).
 *   2. node scripts/reset-owner-pin.cjs <new-pin>
 *      e.g. node scripts/reset-owner-pin.cjs 2468
 *
 * The new PIN must be 4-8 digits. It is hashed with the app's own scrypt
 * routine (electron/pinService.cjs) — the plaintext PIN is never stored.
 *
 * If node complains about the better-sqlite3 native binding, run
 * `npm run rebuild:node` first (the binding is per-runtime: Node vs Electron).
 */

const path = require("path");
const os = require("os");
const { hashPin } = require("../electron/pinService.cjs");

const newPin = process.argv[2];
if (!/^\d{4,8}$/.test(newPin || "")) {
  console.error("Usage: node scripts/reset-owner-pin.cjs <new-pin>");
  console.error("  <new-pin> must be 4-8 digits, e.g. 2468");
  process.exit(1);
}

// Dev (`npm run dev:electron`) uses the package.json `name`; packaged builds use `productName`.
const candidateDirs = [
  path.join(os.homedir(), "Library", "Application Support", "inventoriman"),
  path.join(os.homedir(), "Library", "Application Support", "Inventory Manager POS"),
];

const fs = require("fs");
const dbDir = candidateDirs.find((dir) => fs.existsSync(path.join(dir, "inventoriman.db")));
if (!dbDir) {
  console.error("Could not find inventoriman.db in any of:");
  for (const dir of candidateDirs) console.error("  " + path.join(dir, "inventoriman.db"));
  console.error("Has the app run at least once on this machine?");
  process.exit(1);
}
const dbPath = path.join(dbDir, "inventoriman.db");

let Database;
try {
  Database = require("better-sqlite3");
} catch (err) {
  console.error("better-sqlite3 could not be loaded. Run `npm run rebuild:node` and try again.");
  process.exit(1);
}

let db;
try {
  db = new Database(dbPath);
} catch (err) {
  console.error("Could not open database at:");
  console.error("  " + dbPath);
  console.error("Has the app run at least once on this machine?");
  process.exit(1);
}

try {
  const owner = db.prepare("SELECT id, name FROM staff WHERE role = 'owner' LIMIT 1").get();
  if (!owner) {
    console.error("No owner row found in the staff table — nothing to reset.");
    process.exit(1);
  }
  db.prepare("UPDATE staff SET pin = '', pin_hash = ?, requires_pin_setup = 0 WHERE id = ?")
    .run(hashPin(newPin), owner.id);
  console.log(`Owner PIN reset for "${owner.name}". You can now log in with the new PIN.`);
} finally {
  db.close();
}
