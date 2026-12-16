/**
 * backupService.cjs — Encrypted backup & validated restore for InventoriMan.
 *
 * Backup file format (v1, extension .imbackup):
 *   magic  "IMB1" (4 bytes)
 *   salt   16 bytes (scrypt salt)
 *   iv     12 bytes (AES-256-GCM nonce)
 *   ciphertext (variable)
 *   authTag 16 bytes (GCM tag, appended)
 *
 * Key derivation: scrypt(password, salt, N=16384, r=8, p=1) -> 32 bytes.
 * No third-party dependencies — only node:crypto / node:fs.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");

const MAGIC = Buffer.from("IMB1");
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN;
const MIN_BACKUP_SIZE = HEADER_LEN + TAG_LEN + 32; // header + tag + minimal payload

// Tables that MUST exist for a backup to be considered a valid InventoriMan DB.
const REQUIRED_TABLES = ["products", "orders", "order_items", "customers", "staff", "settings", "brands"];

class BackupError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BackupError";
    this.code = code;
  }
}

function assertPassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new BackupError("WEAK_PASSWORD", "Backup password must be at least 8 characters long.");
  }
  if (password.length > 256) {
    throw new BackupError("WEAK_PASSWORD", "Backup password must be at most 256 characters long.");
  }
}

function deriveKey(password, salt) {
  return crypto.scryptSync(password, salt, KEY_LEN, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

/**
 * Encrypt a plaintext file (the raw SQLite backup) into an .imbackup file.
 */
function encryptBackup(plainPath, destPath, password) {
  assertPassword(password);
  let stat;
  try {
    stat = fs.statSync(plainPath);
  } catch {
    throw new BackupError("READ_FAILED", "Could not read the database file for backup.");
  }
  if (!stat.isFile() || stat.size === 0) {
    throw new BackupError("READ_FAILED", "Database file is empty or unreadable.");
  }
  const plaintext = fs.readFileSync(plainPath);
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(password, salt);
  try {
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    fs.writeFileSync(destPath, Buffer.concat([MAGIC, salt, iv, ciphertext, tag]));
    return { success: true, bytesWritten: MAGIC.length + SALT_LEN + IV_LEN + ciphertext.length + TAG_LEN };
  } finally {
    key.fill(0);
    plaintext.fill(0);
  }
}

/**
 * Decrypt an .imbackup file back into a plaintext SQLite file.
 * Throws BackupError(INVALID_BACKUP) for corrupt files and
 * BackupError(DECRYPT_FAILED) for wrong password / tampered data.
 */
function decryptBackup(backupPath, destPath, password) {
  assertPassword(password);
  let buf;
  try {
    buf = fs.readFileSync(backupPath);
  } catch {
    throw new BackupError("READ_FAILED", "Could not read the backup file.");
  }
  if (buf.length < MIN_BACKUP_SIZE || !buf.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new BackupError("INVALID_BACKUP", "This is not a valid InventoriMan encrypted backup.");
  }
  const salt = buf.subarray(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = buf.subarray(MAGIC.length + SALT_LEN, HEADER_LEN);
  const tag = buf.subarray(buf.length - TAG_LEN);
  const ciphertext = buf.subarray(HEADER_LEN, buf.length - TAG_LEN);
  const key = deriveKey(password, salt);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    fs.writeFileSync(destPath, plaintext);
    plaintext.fill(0);
    return { success: true, bytesWritten: plaintext.length };
  } catch {
    try {
      fs.unlinkSync(destPath);
    } catch {
      // ignore cleanup errors
    }
    throw new BackupError("DECRYPT_FAILED", "Wrong password, or the backup file is corrupt.");
  } finally {
    key.fill(0);
    buf.fill(0);
  }
}

/**
 * Validate that a decrypted file is a healthy InventoriMan SQLite database
 * BEFORE it is allowed to replace the live database.
 * Returns { ok: true } or { ok: false, error }.
 */
function validateRestoredDb(dbPath) {
  // 1. SQLite magic header check (cheap, no dependency).
  let header;
  try {
    const fd = fs.openSync(dbPath, "r");
    header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
  } catch {
    return { ok: false, error: "Could not read the decrypted backup file." };
  }
  if (header.toString("latin1") !== "SQLite format 3\0") {
    return { ok: false, error: "Decrypted file is not a valid SQLite database." };
  }

  // 2. Deep check: integrity + required tables (needs better-sqlite3).
  let Database;
  try {
    Database = require("better-sqlite3");
  } catch {
    return { ok: true, warning: "deep-check-skipped" };
  }
  let db;
  try {
    db = new Database(dbPath, { readonly: true });
    const integrity = db.prepare("PRAGMA integrity_check").get();
    if (!integrity || integrity.integrity_check !== "ok") {
      return { ok: false, error: "Database integrity check failed — the backup is corrupt." };
    }
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
    );
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length > 0) {
      return { ok: false, error: `Backup is not an InventoriMan database (missing: ${missing.join(", ")}).` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Backup validation failed: ${err.message}` };
  } finally {
    try {
      if (db) db.close();
    } catch {
      // ignore
    }
  }
}

module.exports = {
  BackupError,
  encryptBackup,
  decryptBackup,
  validateRestoredDb,
  REQUIRED_TABLES,
};
