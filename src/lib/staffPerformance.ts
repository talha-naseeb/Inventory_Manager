import {
  endOfMonth,
  endOfWeek,
  format,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from "date-fns";

export type DatePreset = "today" | "week" | "month" | "year" | "all";

export interface DateRange {
  start: string;
  end: string;
}

export interface ComparisonPeriods {
  current?: DateRange;
  previous?: DateRange;
  currentLabel: string;
  previousLabel: string | null;
}

export interface StaffSalesRow {
  staffId?: string;
  staffName: string;
  orderCount: number;
  revenue: number;
}

export interface StaffComparisonRow {
  staffKey: string;
  staffName: string;
  currentRevenue: number;
  previousRevenue: number;
  revenueDelta: number;
  revenueChangePct: number | null;
  currentOrders: number;
  previousOrders: number;
  ordersDelta: number;
  ordersChangePct: number | null;
  currentAvgOrder: number;
  previousAvgOrder: number;
}

function toDayBounds(startDate: Date, endDate: Date = startDate): DateRange {
  return {
    start: format(startDate, "yyyy-MM-dd 00:00:00"),
    end: format(endDate, "yyyy-MM-dd 23:59:59"),
  };
}

export function getComparisonPeriods(preset: DatePreset, now = new Date()): ComparisonPeriods {
  switch (preset) {
    case "today": {
      const yesterday = subDays(now, 1);
      return {
        current: toDayBounds(now),
        previous: toDayBounds(yesterday),
        currentLabel: "Today",
        previousLabel: "Yesterday",
      };
    }
    case "week": {
      const prev = subWeeks(now, 1);
      return {
        current: toDayBounds(startOfWeek(now), endOfWeek(now)),
        previous: toDayBounds(startOfWeek(prev), endOfWeek(prev)),
        currentLabel: "This Week",
        previousLabel: "Last Week",
      };
    }
    case "month": {
      const prev = subMonths(now, 1);
      return {
        current: toDayBounds(startOfMonth(now), endOfMonth(now)),
        previous: toDayBounds(startOfMonth(prev), endOfMonth(prev)),
        currentLabel: "This Month",
        previousLabel: "Last Month",
      };
    }
    case "year": {
      const year = now.getFullYear();
      const prevYear = year - 1;
      return {
        current: {
          start: `${year}-01-01 00:00:00`,
          end: `${year}-12-31 23:59:59`,
        },
        previous: {
          start: `${prevYear}-01-01 00:00:00`,
          end: `${prevYear}-12-31 23:59:59`,
        },
        currentLabel: "This Year",
        previousLabel: "Last Year",
      };
    }
    case "all":
      return {
        current: undefined,
        previous: undefined,
        currentLabel: "All Time",
        previousLabel: null,
      };
  }
}

function computeChangePct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

export function formatPeriodDeltaBadge(
  current: number,
  previous: number,
  pct: number | null,
): { label: string; tone: "positive" | "negative" | "new" | "neutral" } {
  if (previous <= 0) {
    return current > 0
      ? { label: "New", tone: "new" }
      : { label: "0.0%", tone: "neutral" };
  }
  const change = pct ?? computeChangePct(current, previous) ?? 0;
  if (Math.abs(change) < 0.05) {
    return { label: "0.0%", tone: "neutral" };
  }
  return {
    label: `${change > 0 ? "+" : ""}${change.toFixed(1)}%`,
    tone: change > 0 ? "positive" : "negative",
  };
}

export function mergeStaffPerformance(
  current: StaffSalesRow[],
  previous: StaffSalesRow[],
): StaffComparisonRow[] {
  const byKey = new Map<
    string,
    {
      staffKey: string;
      staffName: string;
      currentRevenue: number;
      previousRevenue: number;
      currentOrders: number;
      previousOrders: number;
    }
  >();

  const upsert = (row: StaffSalesRow, period: "current" | "previous") => {
    const staffName = row.staffName || "Unknown";
    const staffKey = row.staffId || staffName;
    const existing = byKey.get(staffKey) || {
      staffKey,
      staffName,
      currentRevenue: 0,
      previousRevenue: 0,
      currentOrders: 0,
      previousOrders: 0,
    };

    if (existing.staffName === "Unknown" && staffName !== "Unknown") {
      existing.staffName = staffName;
    }

    const rev = Number(row.revenue || 0);
    const orders = Number(row.orderCount || 0);
    if (period === "current") {
      existing.currentRevenue += rev;
      existing.currentOrders += orders;
    } else {
      existing.previousRevenue += rev;
      existing.previousOrders += orders;
    }
    byKey.set(staffKey, existing);
  };

  for (const row of current) upsert(row, "current");
  for (const row of previous) upsert(row, "previous");

  return Array.from(byKey.values())
    .map((entry) => ({
      staffKey: entry.staffKey,
      staffName: entry.staffName,
      currentRevenue: entry.currentRevenue,
      previousRevenue: entry.previousRevenue,
      revenueDelta: entry.currentRevenue - entry.previousRevenue,
      revenueChangePct: computeChangePct(entry.currentRevenue, entry.previousRevenue),
      currentOrders: entry.currentOrders,
      previousOrders: entry.previousOrders,
      ordersDelta: entry.currentOrders - entry.previousOrders,
      ordersChangePct: computeChangePct(entry.currentOrders, entry.previousOrders),
      currentAvgOrder: entry.currentOrders > 0 ? entry.currentRevenue / entry.currentOrders : 0,
      previousAvgOrder: entry.previousOrders > 0 ? entry.previousRevenue / entry.previousOrders : 0,
    }))
    .sort(
      (a, b) =>
        b.currentRevenue - a.currentRevenue ||
        b.previousRevenue - a.previousRevenue ||
        a.staffName.localeCompare(b.staffName),
    );
}
