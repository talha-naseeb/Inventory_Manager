"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");
const Database = require("better-sqlite3");
const { runMigrations } = require("../electron/migrations.cjs");
const { createIpcRouter } = require("../electron/ipcRouter.cjs");
const { registerApplicationIpc } = require("../electron/applicationIpc.cjs");

function loadStaffPerformanceModule() {
  const sourcePath = path.join(__dirname, "../src/lib/staffPerformance.ts");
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

const normalize = (value) => JSON.parse(JSON.stringify(value));

test("getComparisonPeriods returns exact current and previous windows across all presets", () => {
  const { getComparisonPeriods } = loadStaffPerformanceModule();
  const sampleDate = new Date(2026, 6, 15, 14, 30, 0); // Wed Jul 15 2026

  const today = getComparisonPeriods("today", sampleDate);
  assert.equal(today.currentLabel, "Today");
  assert.equal(today.previousLabel, "Yesterday");
  assert.deepEqual(normalize(today.current), { start: "2026-07-15 00:00:00", end: "2026-07-15 23:59:59" });
  assert.deepEqual(normalize(today.previous), { start: "2026-07-14 00:00:00", end: "2026-07-14 23:59:59" });

  const week = getComparisonPeriods("week", sampleDate);
  assert.equal(week.currentLabel, "This Week");
  assert.equal(week.previousLabel, "Last Week");
  assert.deepEqual(normalize(week.current), { start: "2026-07-12 00:00:00", end: "2026-07-18 23:59:59" });
  assert.deepEqual(normalize(week.previous), { start: "2026-07-05 00:00:00", end: "2026-07-11 23:59:59" });

  const month = getComparisonPeriods("month", sampleDate);
  assert.equal(month.currentLabel, "This Month");
  assert.equal(month.previousLabel, "Last Month");
  assert.deepEqual(normalize(month.current), { start: "2026-07-01 00:00:00", end: "2026-07-31 23:59:59" });
  assert.deepEqual(normalize(month.previous), { start: "2026-06-01 00:00:00", end: "2026-06-30 23:59:59" });

  const year = getComparisonPeriods("year", sampleDate);
  assert.equal(year.currentLabel, "This Year");
  assert.equal(year.previousLabel, "Last Year");
  assert.deepEqual(normalize(year.current), { start: "2026-01-01 00:00:00", end: "2026-12-31 23:59:59" });
  assert.deepEqual(normalize(year.previous), { start: "2025-01-01 00:00:00", end: "2025-12-31 23:59:59" });

  const all = getComparisonPeriods("all", sampleDate);
  assert.equal(all.currentLabel, "All Time");
  assert.equal(all.previousLabel, null);
  assert.equal(all.current, undefined);
  assert.equal(all.previous, undefined);
});

test("mergeStaffPerformance aligns current and previous staff rows across periods and computes deltas", () => {
  const { formatPeriodDeltaBadge, mergeStaffPerformance } = loadStaffPerformanceModule();

  const current = [
    { staffId: "s-1", staffName: "Amina", orderCount: 5, revenue: 1500 },
    { staffId: "s-3", staffName: "Bilal", orderCount: 2, revenue: 600 },
  ];
  const previous = [
    { staffId: "s-1", staffName: "Amina", orderCount: 4, revenue: 1000 },
    { staffId: "s-2", staffName: "Zain", orderCount: 3, revenue: 900 },
  ];

  const merged = mergeStaffPerformance(current, previous);
  assert.equal(merged.length, 3);

  // Ordered by currentRevenue DESC, then previousRevenue DESC
  assert.deepEqual(normalize(merged.map((r) => r.staffName)), ["Amina", "Bilal", "Zain"]);

  // Overlapping staff
  assert.equal(merged[0].currentRevenue, 1500);
  assert.equal(merged[0].previousRevenue, 1000);
  assert.equal(merged[0].revenueDelta, 500);
  assert.equal(merged[0].revenueChangePct, 50);
  assert.equal(merged[0].currentOrders, 5);
  assert.equal(merged[0].previousOrders, 4);
  assert.equal(merged[0].currentAvgOrder, 300);
  assert.equal(merged[0].previousAvgOrder, 250);
  assert.deepEqual(normalize(formatPeriodDeltaBadge(1500, 1000, merged[0].revenueChangePct)), { label: "+50.0%", tone: "positive" });

  // Current-only staff
  assert.equal(merged[1].previousRevenue, 0);
  assert.equal(merged[1].revenueChangePct, null);
  assert.deepEqual(normalize(formatPeriodDeltaBadge(600, 0, merged[1].revenueChangePct)), { label: "New", tone: "new" });

  // Previous-only staff
  assert.equal(merged[2].currentRevenue, 0);
  assert.equal(merged[2].previousRevenue, 900);
  assert.equal(merged[2].revenueDelta, -900);
  assert.equal(merged[2].revenueChangePct, -100);
  assert.deepEqual(normalize(formatPeriodDeltaBadge(0, 900, merged[2].revenueChangePct)), { label: "-100.0%", tone: "negative" });
});

test("reports:getStaffSales returns staffId, staffName, orderCount, and net revenue per date range", async () => {
  const raw = new Database(":memory:");
  const db = {
    all: async (sql, params = []) => raw.prepare(sql).all(...params),
    get: async (sql, params = []) => raw.prepare(sql).get(...params),
    run: async (sql, params = []) => raw.prepare(sql).run(...params),
    transaction: async (queries) => raw.transaction((ops) => ops.forEach((op) => raw.prepare(op.sql).run(...(op.params || []))))(queries),
  };
  await runMigrations(db);

  raw.prepare("INSERT INTO staff (id, store_id, name, pin, role, status) VALUES (?, 'default', ?, '1111', 'cashier', 'active')")
    .run("staff-a", "Amina");
  raw.prepare("INSERT INTO staff (id, store_id, name, pin, role, status) VALUES (?, 'default', ?, '2222', 'cashier', 'active')")
    .run("staff-b", "Bilal");

  // Previous month orders
  raw.prepare("INSERT INTO orders (id, store_id, staff_id, total, payment_method, status, created_at) VALUES (?, 'default', ?, ?, 'cash', 'completed', ?)")
    .run("ord-prev-1", "staff-a", 1200, "2026-06-10 10:00:00");
  // Current month orders
  raw.prepare("INSERT INTO orders (id, store_id, staff_id, total, payment_method, status, created_at) VALUES (?, 'default', ?, ?, 'cash', 'completed', ?)")
    .run("ord-curr-1", "staff-a", 1800, "2026-07-05 11:00:00");
  raw.prepare("INSERT INTO orders (id, store_id, staff_id, total, payment_method, status, created_at) VALUES (?, 'default', ?, ?, 'cash', 'completed', ?)")
    .run("ord-curr-2", "staff-b", 700, "2026-07-06 12:00:00");

  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  const sessionManager = {
    requireSession: async () => ({ id: "admin-001", role: "owner", storeId: "default" }),
    authorize: async () => ({ id: "admin-001", role: "owner", storeId: "default" }),
  };
  const router = createIpcRouter({ ipcMain, sessionManager, isTrustedSender: () => true, log: { warn() {} } });
  registerApplicationIpc({ router, sessionManager, db });

  const invoke = (channel, payload) => handlers.get(channel)({ sender: { id: 1 } }, payload);

  const currRows = await invoke("reports:getStaffSales", { startDate: "2026-07-01 00:00:00", endDate: "2026-07-31 23:59:59" });
  const prevRows = await invoke("reports:getStaffSales", { startDate: "2026-06-01 00:00:00", endDate: "2026-06-30 23:59:59" });

  assert.deepEqual(currRows, [
    { staffId: "staff-a", staffName: "Amina", orderCount: 1, revenue: 1800 },
    { staffId: "staff-b", staffName: "Bilal", orderCount: 1, revenue: 700 },
  ]);
  assert.deepEqual(prevRows, [
    { staffId: "staff-a", staffName: "Amina", orderCount: 1, revenue: 1200 },
  ]);

  raw.close();
});
