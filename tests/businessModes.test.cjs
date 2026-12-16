const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");

function loadBusinessModesModule() {
  const sourcePath = path.join(__dirname, "../src/config/businessModes.ts");
  const source = fs.readFileSync(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, require }, { filename: sourcePath });
  return module.exports;
}

function normalize(value) {
  return JSON.parse(JSON.stringify(value));
}

test("business modes define all 12 retail verticals with valid capability flags", () => {
  const modes = loadBusinessModesModule();

  assert.equal(modes.BUSINESS_MODE_IDS.length, 12);
  assert.deepEqual(normalize(modes.BUSINESS_MODE_IDS), [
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
  ]);

  for (const modeId of modes.BUSINESS_MODE_IDS) {
    const mode = modes.BUSINESS_MODES[modeId];
    assert.ok(mode, `Missing mode definition for ${modeId}`);
    assert.equal(mode.id, modeId);
    assert.ok(mode.label.length > 0);
    assert.ok(mode.tagline.length > 0);
    assert.ok(mode.icon.length > 0);
    assert.ok(mode.profileType.length > 0);
    for (const flag of mode.capabilities) {
      assert.ok(modes.CAPABILITIES.includes(flag), `Unknown capability "${flag}" on mode "${modeId}"`);
      assert.ok(modes.CAPABILITY_DEFS[flag], `Missing CAPABILITY_DEFS entry for "${flag}"`);
    }
  }
});

test("resolveCapabilities expands transitive dependencies, deduplicates, and ignores unknown flags", () => {
  const modes = loadBusinessModesModule();

  const restaurantExtras = modes.resolveCapabilities(["kitchen_display", "split_bills", "qr_ordering", "kitchen_display"]);
  assert.ok(restaurantExtras.includes("tables"));
  assert.ok(restaurantExtras.includes("kitchen_display"));
  assert.ok(restaurantExtras.includes("split_bills"));
  assert.ok(restaurantExtras.includes("qr_ordering"));
  assert.equal(new Set(restaurantExtras).size, restaurantExtras.length);

  const jewelryMaking = modes.resolveCapabilities(["making_charges", "non_existent_flag"]);
  assert.deepEqual(normalize(jewelryMaking).sort(), ["making_charges", "weight_pricing"]);
});

test("modeFromLegacyType maps all 8 legacy business types to the 12-mode registry", () => {
  const modes = loadBusinessModesModule();

  assert.equal(modes.modeFromLegacyType("textile"), "textile");
  assert.equal(modes.modeFromLegacyType("grocery"), "grocery");
  assert.equal(modes.modeFromLegacyType("icecream"), "bakery");
  assert.equal(modes.modeFromLegacyType("electronics"), "electronics");
  assert.equal(modes.modeFromLegacyType("pharmacy"), "pharmacy");
  assert.equal(modes.modeFromLegacyType("bakery"), "bakery");
  assert.equal(modes.modeFromLegacyType("restaurant"), "restaurant");
  assert.equal(modes.modeFromLegacyType("general"), "general");
});

test("main-process IPC allowlist stays in exact parity with businessModes.ts", () => {
  const modes = loadBusinessModesModule();
  const ipcSource = fs.readFileSync(path.join(__dirname, "../electron/applicationIpc.cjs"), "utf8");

  const modeMatch = ipcSource.match(/const BUSINESS_MODE_IDS = (\[[^\]]+\]);/);
  const capMatch = ipcSource.match(/const CAPABILITY_IDS = (\[[^\]]+\]);/);
  assert.ok(modeMatch, "BUSINESS_MODE_IDS array must exist in electron/applicationIpc.cjs");
  assert.ok(capMatch, "CAPABILITY_IDS array must exist in electron/applicationIpc.cjs");

  const ipcModes = JSON.parse(modeMatch[1]);
  const ipcCapabilities = JSON.parse(capMatch[1]);

  assert.deepEqual(ipcModes, [...modes.BUSINESS_MODE_IDS, "custom"]);
  assert.deepEqual(ipcCapabilities, [...modes.CAPABILITIES]);
});
