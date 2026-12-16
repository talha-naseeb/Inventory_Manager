import React, { useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { cn } from "../../lib/utils";
import { useThemeStore } from "../../store/useThemeStore";
import { formatPeriodDeltaBadge, type StaffComparisonRow } from "../../lib/staffPerformance";

interface StaffPerformanceChartProps {
  data: StaffComparisonRow[];
  currency: string;
  currentLabel: string;
  previousLabel: string | null;
}

type MetricType = "revenue" | "orders";

const TONE_CLASSES: Record<"positive" | "negative" | "new" | "neutral", string> = {
  positive: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  negative: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  new: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  neutral: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

function formatCompactMoney(currency: string, value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${currency} ${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${currency} ${(value / 1_000).toFixed(0)}k`;
  return `${currency} ${value}`;
}

export const StaffPerformanceChart: React.FC<StaffPerformanceChartProps> = ({
  data,
  currency,
  currentLabel,
  previousLabel,
}) => {
  const { isDarkMode, primaryColor } = useThemeStore();
  const [metric, setMetric] = useState<MetricType>("revenue");

  const prevBarColor = isDarkMode ? "#64748b" : "#94a3b8";
  const gridStroke = isDarkMode ? "#334155" : "#e2e8f0";
  const axisColor = isDarkMode ? "#94a3b8" : "#64748b";

  const totals = data.reduce(
    (acc, row) => ({
      currentRevenue: acc.currentRevenue + row.currentRevenue,
      previousRevenue: acc.previousRevenue + row.previousRevenue,
      currentOrders: acc.currentOrders + row.currentOrders,
      previousOrders: acc.previousOrders + row.previousOrders,
    }),
    { currentRevenue: 0, previousRevenue: 0, currentOrders: 0, previousOrders: 0 },
  );

  const currentTotal = metric === "revenue" ? totals.currentRevenue : totals.currentOrders;
  const previousTotal = metric === "revenue" ? totals.previousRevenue : totals.previousOrders;
  const totalBadge = formatPeriodDeltaBadge(currentTotal, previousTotal, null);
  const deltaTotal = currentTotal - previousTotal;

  const currentKey = metric === "revenue" ? "currentRevenue" : "currentOrders";
  const previousKey = metric === "revenue" ? "previousRevenue" : "previousOrders";

  const formatMetricValue = (val: number) =>
    metric === "revenue"
      ? `${currency} ${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : `${val.toLocaleString()} ${val === 1 ? "order" : "orders"}`;

  const formatSignedDelta = (val: number) => {
    const sign = val > 0 ? "+" : val < 0 ? "-" : "";
    const abs = Math.abs(val);
    return metric === "revenue"
      ? `${sign}${currency} ${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : `${sign}${abs.toLocaleString()}`;
  };

  return (
    <div className='rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-dark-bg/40 p-4 sm:p-5 space-y-5'>
      {/* Controls & Legend */}
      <div className='flex flex-col sm:flex-row sm:items-center justify-between gap-3'>
        <div className='flex flex-wrap items-center gap-4'>
          <div className='inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200'>
            <span className='w-3 h-3 rounded-sm shrink-0' style={{ backgroundColor: primaryColor }} aria-hidden='true' />
            <span>Current ({currentLabel})</span>
          </div>
          {previousLabel && (
            <div className='inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300'>
              <span className='w-3 h-3 rounded-sm shrink-0' style={{ backgroundColor: prevBarColor }} aria-hidden='true' />
              <span>Previous ({previousLabel})</span>
            </div>
          )}
        </div>

        <div className='inline-flex gap-1 p-1 rounded-xl bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border w-fit'>
          {(["revenue", "orders"] as MetricType[]).map((m) => (
            <button
              key={m}
              type='button'
              aria-pressed={metric === m}
              onClick={() => setMetric(m)}
              className={cn(
                "min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors capitalize cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40",
                metric === m
                  ? "bg-primary text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Period Summary KPI Strip */}
      <div className={cn("grid gap-3", previousLabel ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2")}>
        <div className='rounded-xl bg-white dark:bg-dark-surface border border-slate-200/80 dark:border-dark-border p-3.5'>
          <p className='text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400'>
            {currentLabel} Total
          </p>
          <p className='text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5'>
            {formatMetricValue(currentTotal)}
          </p>
        </div>

        {previousLabel && (
          <div className='rounded-xl bg-white dark:bg-dark-surface border border-slate-200/80 dark:border-dark-border p-3.5'>
            <p className='text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400'>
              {previousLabel} Total
            </p>
            <p className='text-lg font-black text-slate-700 dark:text-slate-200 tabular-nums mt-0.5'>
              {formatMetricValue(previousTotal)}
            </p>
          </div>
        )}

        <div className='rounded-xl bg-white dark:bg-dark-surface border border-slate-200/80 dark:border-dark-border p-3.5 flex items-center justify-between gap-2'>
          {previousLabel ? (
            <>
              <div className='min-w-0'>
                <p className='text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400'>
                  Net Change
                </p>
                <p className='text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5 truncate'>
                  {formatSignedDelta(deltaTotal)}
                </p>
              </div>
              <span className={cn("px-2.5 py-1 rounded-full text-xs font-bold shrink-0 tabular-nums", TONE_CLASSES[totalBadge.tone])}>
                {totalBadge.label}
              </span>
            </>
          ) : (
            <p className='text-xs font-medium text-slate-500 dark:text-slate-400'>
              Select Today, This Week, This Month, or This Year to compare against the previous period.
            </p>
          )}
        </div>
      </div>

      {/* Grouped Bar Chart */}
      <div className='overflow-x-auto'>
        <div
          className='h-[300px] sm:h-[340px]'
          style={data.length > 8 ? { minWidth: `${data.length * 96}px` } : undefined}
        >
          <ResponsiveContainer width='100%' height='100%'>
            <BarChart data={data} margin={{ top: 12, right: 16, left: 4, bottom: 12 }} barGap={6} barCategoryGap='24%'>
              <CartesianGrid strokeDasharray='3 3' vertical={false} stroke={gridStroke} opacity={0.65} />
              <XAxis
                dataKey='staffName'
                axisLine={false}
                tickLine={false}
                interval={0}
                tick={{ fontSize: 11, fontWeight: 600, fill: axisColor }}
                tickFormatter={(name: string) => (name.length > 14 ? `${name.slice(0, 12)}…` : name)}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={metric === "revenue" ? 76 : 44}
                tick={{ fontSize: 11, fontWeight: 600, fill: axisColor }}
                tickFormatter={(value: number) =>
                  metric === "revenue" ? formatCompactMoney(currency, Number(value)) : String(value)
                }
              />
              <Tooltip
                cursor={{ fill: isDarkMode ? "rgba(148, 163, 184, 0.08)" : "rgba(37, 99, 235, 0.06)" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as StaffComparisonRow | undefined;
                  if (!row) return null;
                  const currVal = metric === "revenue" ? row.currentRevenue : row.currentOrders;
                  const prevVal = metric === "revenue" ? row.previousRevenue : row.previousOrders;
                  const rowBadge = formatPeriodDeltaBadge(currVal, prevVal, metric === "revenue" ? row.revenueChangePct : row.ordersChangePct);
                  return (
                    <div
                      className={cn(
                        "rounded-xl border p-3 shadow-lg text-xs space-y-2 min-w-[210px]",
                        isDarkMode
                          ? "bg-slate-900 border-slate-700 text-slate-100"
                          : "bg-white border-slate-200 text-slate-900",
                      )}
                    >
                      <div className='flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 dark:border-slate-700'>
                        <span className='font-bold text-sm'>{row.staffName}</span>
                        {previousLabel && (
                          <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-bold", TONE_CLASSES[rowBadge.tone])}>
                            {rowBadge.label}
                          </span>
                        )}
                      </div>
                      <div className='space-y-1 tabular-nums'>
                        <div className='flex items-center justify-between gap-4'>
                          <span className='inline-flex items-center gap-1.5 font-semibold'>
                            <span className='w-2 h-2 rounded-sm' style={{ backgroundColor: primaryColor }} />
                            {currentLabel}
                          </span>
                          <span className='font-bold'>
                            {metric === "revenue"
                              ? `${currency} ${row.currentRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${row.currentOrders})`
                              : `${row.currentOrders} orders`}
                          </span>
                        </div>
                        {previousLabel && (
                          <>
                            <div className='flex items-center justify-between gap-4 text-slate-500 dark:text-slate-400'>
                              <span className='inline-flex items-center gap-1.5 font-semibold'>
                                <span className='w-2 h-2 rounded-sm' style={{ backgroundColor: prevBarColor }} />
                                {previousLabel}
                              </span>
                              <span className='font-semibold'>
                                {metric === "revenue"
                                  ? `${currency} ${row.previousRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${row.previousOrders})`
                                  : `${row.previousOrders} orders`}
                              </span>
                            </div>
                            <div className='flex items-center justify-between gap-4 pt-1 border-t border-slate-200/70 dark:border-slate-700 font-bold'>
                              <span>Change</span>
                              <span>{formatSignedDelta(currVal - prevVal)}</span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
              {previousLabel && (
                <Bar
                  dataKey={previousKey}
                  name={`Previous (${previousLabel})`}
                  fill={prevBarColor}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={40}
                />
              )}
              <Bar
                dataKey={currentKey}
                name={`Current (${currentLabel})`}
                fill={primaryColor}
                radius={[6, 6, 0, 0]}
                maxBarSize={40}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
