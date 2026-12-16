const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { BackupError, encryptBackup, decryptBackup, validateRestoredDb } = require("../electron/backupService.cjs");

function tmpFile(name) {
  return path.join(os.tmpdir(), `imbackup-test-${Date.now()}-${Math.random().toString(36).slice(2)}-${name}`);
}

test("encrypt/decrypt roundtrip preserves bytes", () => {
  const plain = tmpFile("plain.db");
  const backup = tmpFile("backup.imbackup");
  const restored = tmpFile("restored.db");
  const payload = Buffer.from("SQLite format 3\0" + "x".repeat(4096));
  fs.writeFileSync(plain, payload);
  try {
    const enc = encryptBackup(plain, backup, "correct-horse-123");
    assert.equal(enc.success, true);
    const raw = fs.readFileSync(backup);
    assert.equal(raw.subarray(0, 4).toString(), "IMB1");
    assert.ok(!raw.includes("SQLite format 3"), "ciphertext must not leak plaintext");
    const dec = decryptBackup(backup, restored, "correct-horse-123");
    assert.equal(dec.success, true);
    assert.deepEqual(fs.readFileSync(restored), payload);
  } finally {
    for (const f of [plain, backup, restored]) try { fs.unlinkSync(f); } catch {}
  }
});

test("wrong password is rejected", () => {
  const plain = tmpFile("plain.db");
  const backup = tmpFile("backup.imbackup");
  const restored = tmpFile("restored.db");
  fs.writeFileSync(plain, Buffer.from("secret-data".repeat(100)));
  try {
    encryptBackup(plain, backup, "right-password-1");
    assert.throws(() => decryptBackup(backup, restored, "wrong-password-2"), (err) => {
      assert.ok(err instanceof BackupError);
      assert.equal(err.code, "DECRYPT_FAILED");
      return true;
    });
    assert.ok(!fs.existsSync(restored), "failed decrypt must not leave a partial file");
  } finally {
    for (const f of [plain, backup, restored]) try { fs.unlinkSync(f); } catch {}
  }
});

test("tampered ciphertext is rejected", () => {
  const plain = tmpFile("plain.db");
  const backup = tmpFile("backup.imbackup");
  const restored = tmpFile("restored.db");
  fs.writeFileSync(plain, Buffer.from("tamper-me".repeat(200)));
  try {
    encryptBackup(plain, backup, "tamper-proof-99");
    const raw = fs.readFileSync(backup);
    raw[40] ^= 0xff; // flip a byte inside the ciphertext region
    fs.writeFileSync(backup, raw);
    assert.throws(() => decryptBackup(backup, restored, "tamper-proof-99"), (err) => {
      assert.ok(err instanceof BackupError);
      assert.equal(err.code, "DECRYPT_FAILED");
      return true;
    });
  } finally {
    for (const f of [plain, backup, restored]) try { fs.unlinkSync(f); } catch {}
  }
});

test("non-backup files are rejected", () => {
  const fake = tmpFile("fake.imbackup");
  const restored = tmpFile("restored.db");
  fs.writeFileSync(fake, Buffer.from("this is definitely not a backup file, just plain text"));
  try {
    assert.throws(() => decryptBackup(fake, restored, "some-password"), (err) => {
      assert.ok(err instanceof BackupError);
      assert.equal(err.code, "INVALID_BACKUP");
      return true;
    });
  } finally {
    for (const f of [fake, restored]) try { fs.unlinkSync(f); } catch {}
  }
});

test("weak passwords are rejected", () => {
  const plain = tmpFile("plain.db");
  const backup = tmpFile("backup.imbackup");
  fs.writeFileSync(plain, Buffer.from("data".repeat(50)));
  try {
    for (const weak of ["", "short", "1234567"]) {
      assert.throws(() => encryptBackup(plain, backup, weak), (err) => {
        assert.ok(err instanceof BackupError);
        assert.equal(err.code, "WEAK_PASSWORD");
        return true;
      });
    }
  } finally {
    for (const f of [plain, backup]) try { fs.unlinkSync(f); } catch {}
  }
});

test("validateRestoredDb rejects non-sqlite files", () => {
  const fake = tmpFile("fake.db");
  fs.writeFileSync(fake, Buffer.from("not a database at all".repeat(20)));
  try {
    const result = validateRestoredDb(fake);
    assert.equal(result.ok, false);
    assert.match(result.error, /not a valid SQLite/i);
  } finally {
    try { fs.unlinkSync(fake); } catch {}
  }
});

test("two backups of the same file differ (random salt/iv)", () => {
  const plain = tmpFile("plain.db");
  const b1 = tmpFile("b1.imbackup");
  const b2 = tmpFile("b2.imbackup");
  fs.writeFileSync(plain, Buffer.from("same-content".repeat(100)));
  try {
    encryptBackup(plain, b1, "same-password-1");
    encryptBackup(plain, b2, "same-password-1");
    assert.ok(!fs.readFileSync(b1).equals(fs.readFileSync(b2)), "backups must use fresh salt/iv");
  } finally {
    for (const f of [plain, b1, b2]) try { fs.unlinkSync(f); } catch {}
  }
});
