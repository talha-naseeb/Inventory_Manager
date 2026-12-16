import React, { useState, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { TrendingUp, Package, Users, BarChart2, FileText, Download, DollarSign, ShoppingBag, Award, ArrowDownRight, Printer, Wallet } from "lucide-react";
import { format } from "date-fns";
import { cn } from "../lib/utils";
import { dbService } from "../services/database";
import { useThemeStore } from "../store/useThemeStore";
import { Button } from "../components/ui/Button";
import { ListSkeleton, StatsSkeleton } from "../components/ui/Skeleton";
import { usePermissions } from "../hooks/usePermissions";
import { StaffPerformanceChart } from "../components/reports/StaffPerformanceChart";
import {
  formatPeriodDeltaBadge,
  getComparisonPeriods,
  mergeStaffPerformance,
  type DatePreset,
  type StaffSalesRow,
} from "../lib/staffPerformance";
import type { Shift } from "../types";

type TabType = "sales" | "brands" | "products" | "tax" | "staff" | "shifts" | "export";

interface SalesStat {
  totalRevenue: number;
  totalOrders: number;
  totalDiscount: number;
  totalTax: number;
  avgOrderValue: number;
  cashSales: number;
  cardSales: number;
  bankSales: number;
  totalCost?: number;
  netProfit?: number;
  profitMargin?: number;
}

interface BrandStat {
  brandName: string;
  cost?: number;
  profit?: number;
  orderCount: number;
  revenue: number;
}

interface ProductStat {
  productName: string;
  cost?: number;
  profit?: number;
  totalSold: number;
  revenue: number;
}

const PRESETS: { id: DatePreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "This Week" },
  { id: "month", label: "This Month" },
  { id: "year", label: "This Year" },
  { id: "all", label: "All Time" },
];

function exportToCSV(data: any[], filename: string) {
  if (!data.length) return;
  const headers = Object.keys(data[0]).join(",");
  const rows = data.map((row) =>
    Object.values(row).map((v) => (typeof v === "string" && v.includes(",") ? `"${v}"` : v)).join(",")
  ).join("\n");
  const csv = `${headers}\n${rows}`;
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}_${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function printReport() {
  const style = document.createElement("style");
  style.id = "report-print-override";
  style.textContent = `@page { size: A4 portrait; margin: 15mm; } @media print { body * { visibility: hidden; } #printable-report, #printable-report * { visibility: visible; } #printable-report { position: fixed; left: 0; top: 0; width: 100%; padding: 0; } }`;
  document.head.appendChild(style);
  window.print();
  setTimeout(() => document.getElementById("report-print-override")?.remove(), 500);
}

export const Reports: React.FC = () => {
  const { businessDetails } = useThemeStore();
  const { isAdmin, isOwner } = usePermissions();
  const currency = businessDetails.currency;

  const [activeTab, setActiveTab] = useState<TabType>("sales");
  const [datePreset, setDatePreset] = useState<DatePreset>("month");
  const [isLoading, setIsLoading] = useState(true);

  const [salesStats, setSalesStats] = useState<SalesStat>({
    totalRevenue: 0,
    totalOrders: 0,
    totalDiscount: 0,
    totalTax: 0,
    avgOrderValue: 0,
    cashSales: 0,
    cardSales: 0,
    bankSales: 0,
  });
  const [brandStats, setBrandStats] = useState<BrandStat[]>([]);
  const [productStats, setProductStats] = useState<ProductStat[]>([]);
  const [staffStats, setStaffStats] = useState<StaffSalesRow[]>([]);
  const [previousStaffStats, setPreviousStaffStats] = useState<StaffSalesRow[]>([]);
  const [shiftStats, setShiftStats] = useState<Shift[]>([]);

  const comparisonPeriods = useMemo(() => getComparisonPeriods(datePreset), [datePreset]);
  const staffComparison = useMemo(
    () => mergeStaffPerformance(staffStats, previousStaffStats),
    [staffStats, previousStaffStats],
  );

  const loadReportData = useCallback(async () => {
    setIsLoading(true);
    const periods = getComparisonPeriods(datePreset);
    const start = periods.current?.start;
    const end = periods.current?.end;
    const prevStart = periods.previous?.start;
    const prevEnd = periods.previous?.end;
    try {
      const [sales, brands, products, staff, prevStaff, shifts] = await Promise.all([
        dbService.getSalesSummary(start, end),
        dbService.getSalesByBrand(start, end),
        dbService.getTopProducts(10, start, end),
        dbService.getStaffSales(start, end),
        periods.previous ? dbService.getStaffSales(prevStart, prevEnd) : Promise.resolve([]),
        dbService.listShifts({ startDate: start, endDate: end, limit: 100 }),
      ]);

      setSalesStats(
        sales || {
          totalRevenue: 0,
          totalOrders: 0,
          totalDiscount: 0,
          totalTax: 0,
          avgOrderValue: 0,
          cashSales: 0,
          cardSales: 0,
          bankSales: 0,
        },
      );
      setBrandStats(brands as BrandStat[]);
      setProductStats(products as ProductStat[]);
      setStaffStats(staff as StaffSalesRow[]);
      setPreviousStaffStats((prevStaff || []) as StaffSalesRow[]);
      setShiftStats((shifts || []) as Shift[]);
    } catch (err) {
      console.error("Failed to load report data:", err);
    } finally {
      setIsLoading(false);
    }
  }, [datePreset]);

  useEffect(() => {
    loadReportData();
  }, [loadReportData]);

  const allTabs = [
    { id: "sales" as TabType, label: "Sales Summary", icon: <TrendingUp size={16} />, adminOnly: false },
    { id: "brands" as TabType, label: "Brand Analytics", icon: <BarChart2 size={16} />, adminOnly: false },
    { id: "products" as TabType, label: "Products", icon: <Package size={16} />, adminOnly: false },
    { id: "tax" as TabType, label: "Tax / NTN", icon: <FileText size={16} />, adminOnly: true },
    { id: "staff" as TabType, label: "Staff", icon: <Users size={16} />, adminOnly: true },
    { id: "shifts" as TabType, label: "Shifts", icon: <Wallet size={16} />, adminOnly: false },
    { id: "export" as TabType, label: "Export", icon: <Download size={16} />, adminOnly: false },
  ];

  const tabs = allTabs.filter(tab => !tab.adminOnly || (isAdmin || isOwner));

  const StatCard = ({ label, value, sub, icon, color }: { label: string; value: string; sub?: string; icon: React.ReactNode; color: string }) => (
    <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-5 shadow-sm'>
      <div className='flex items-start justify-between'>
        <div className={`p-2.5 rounded-xl ${color}`}>{icon}</div>
      </div>
      <p className='text-sm text-slate-500 dark:text-slate-400 mt-4 font-medium'>{label}</p>
      <h3 className='text-2xl font-bold mt-1 text-slate-900 dark:text-white'>{value}</h3>
      {sub && <p className='text-xs text-slate-400 mt-1'>{sub}</p>}
    </div>
  );

  const totalStaffRevenue = staffComparison.reduce((s, st) => s + st.currentRevenue, 0) || 1;

  return (
    <div className='space-y-6 max-w-7xl mx-auto pb-12'>
      {/* Header */}
      <div className='flex flex-col md:flex-row md:items-center justify-between gap-4'>
        <div>
          <h1 className='text-3xl font-bold text-slate-900 dark:text-white'>Reports & Intelligence</h1>
          <p className='text-slate-500 dark:text-slate-400 mt-1'>Analytics and insights for your clothing business</p>
        </div>
        {/* Date Preset Filter */}
        <div className='flex gap-1 p-1 bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border rounded-xl'>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => setDatePreset(p.id)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-bold transition-all",
                datePreset === p.id ? "bg-primary text-white shadow" : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className='flex gap-1 p-1 bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border rounded-2xl w-fit flex-wrap'>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all",
              activeTab === tab.id ? "bg-primary text-white shadow-lg shadow-primary/20" : "text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800",
            )}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className='space-y-6'>
          <StatsSkeleton count={4} />
          <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
            <ListSkeleton rows={5} />
          </div>
        </div>
      ) : (
        <AnimatePresence mode='wait'>
          <motion.div key={activeTab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.2 }}>
            {/* ── SALES SUMMARY ── */}
            {activeTab === "sales" && (
              <div className='space-y-6'>
                <div className='grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4'>
                  <StatCard
                    label='Total Revenue'
                    value={`${currency} ${salesStats.totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    icon={<DollarSign size={18} className='text-emerald-600' />}
                    color='bg-emerald-50 dark:bg-emerald-500/10'
                  />
                  <StatCard
                    label='Net Profit'
                    value={`${currency} ${(salesStats.netProfit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    sub={`${(salesStats.profitMargin ?? 0).toFixed(1)}% margin`}
                    icon={<TrendingUp size={18} className='text-emerald-600' />}
                    color='bg-emerald-50 dark:bg-emerald-500/10'
                  />
                  <StatCard
                    label='Cost (COGS)'
                    value={`${currency} ${(salesStats.totalCost ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    icon={<Wallet size={18} className='text-amber-600' />}
                    color='bg-amber-50 dark:bg-amber-500/10'
                  />
                  <StatCard label='Total Orders' value={salesStats.totalOrders.toString()} icon={<ShoppingBag size={18} className='text-primary' />} color='bg-primary/10' />
                  <StatCard
                    label='Avg Order Value'
                    value={`${currency} ${salesStats.avgOrderValue.toFixed(2)}`}
                    icon={<TrendingUp size={18} className='text-indigo-600' />}
                    color='bg-indigo-50 dark:bg-indigo-500/10'
                  />
                  <StatCard
                    label='Total Discounts'
                    value={`${currency} ${salesStats.totalDiscount.toFixed(2)}`}
                    icon={<ArrowDownRight size={18} className='text-rose-600' />}
                    color='bg-rose-50 dark:bg-rose-500/10'
                  />
                </div>

                {/* Payment Method Breakdown */}
                <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                  <h3 className='font-bold text-lg mb-4 text-slate-900 dark:text-white'>Payment Method Breakdown</h3>
                  <div className='grid grid-cols-3 gap-4'>
                    {[
                      { label: "Cash", value: salesStats.cashSales, color: "bg-emerald-500" },
                      { label: "Card", value: salesStats.cardSales, color: "bg-blue-500" },
                      { label: "Bank Transfer", value: salesStats.bankSales, color: "bg-purple-500" },
                    ].map((pm) => {
                      const total = salesStats.cashSales + salesStats.cardSales + salesStats.bankSales || 1;
                      const pct = ((pm.value / total) * 100).toFixed(1);
                      return (
                        <div key={pm.label} className='text-center p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl'>
                          <div className={`w-3 h-3 rounded-full ${pm.color} mx-auto mb-2`} />
                          <p className='text-xs text-slate-500 font-medium'>{pm.label}</p>
                          <p className='text-lg font-bold text-slate-900 dark:text-white mt-1'>
                            {currency} {pm.value.toFixed(2)}
                          </p>
                          <p className='text-xs text-slate-400'>{pct}%</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ── BRAND ANALYTICS ── */}
            {activeTab === "brands" && (
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-center justify-between mb-6'>
                  <h3 className='font-bold text-lg text-slate-900 dark:text-white'>Revenue by Brand</h3>
                  <Button variant='outline' size='sm' onClick={() => exportToCSV(brandStats, "brand_analytics")}>
                    <Download size={14} className='mr-1' /> Export CSV
                  </Button>
                </div>
                {brandStats.length === 0 ? (
                  <div className='text-center py-12 text-slate-400'>
                    <BarChart2 size={40} className='mx-auto mb-3 opacity-40' />
                    <p>No sales data for this period</p>
                  </div>
                ) : (
                  <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'>
                    {(() => {
                      const totalBrandRev = brandStats.reduce((s, b) => s + b.revenue, 0) || 1;
                      return brandStats.map((brand, i) => {
                        const sharePct = (brand.revenue / totalBrandRev) * 100;
                        const profit = brand.profit ?? 0;
                        const marginPct = brand.revenue > 0 ? (profit / brand.revenue) * 100 : 0;
                        return (
                          <div
                            key={i}
                            className='p-5 rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-dark-bg/50 hover:border-primary/50 hover:shadow-md transition-all flex flex-col justify-between gap-4'
                          >
                            <div className='flex items-start justify-between gap-2'>
                              <div className='flex items-center gap-2.5 min-w-0'>
                                <span
                                  className={cn(
                                    "w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black shrink-0",
                                    i === 0 ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300",
                                  )}
                                >
                                  #{i + 1}
                                </span>
                                <h4 className='text-sm font-bold text-slate-900 dark:text-white truncate'>{brand.brandName || "Unbranded"}</h4>
                              </div>
                              <span className='px-2 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary shrink-0'>
                                {sharePct.toFixed(1)}%
                              </span>
                            </div>

                            <div>
                              <p className='text-[11px] font-semibold uppercase tracking-wider text-slate-400'>Net Revenue</p>
                              <p className='text-2xl font-black text-slate-900 dark:text-white tabular-nums mt-0.5'>
                                {currency} {brand.revenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </p>
                            </div>

                            <div className='flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-dark-border text-xs'>
                              <span className='font-semibold text-slate-500 dark:text-slate-400'>{brand.orderCount} orders</span>
                              <span
                                className={cn(
                                  "inline-flex items-center px-2.5 py-0.5 rounded-full font-bold",
                                  profit >= 0
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                    : "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
                                )}
                              >
                                Profit {currency} {profit.toFixed(0)} ({marginPct.toFixed(0)}%)
                              </span>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* ── PRODUCT PERFORMANCE ── */}
            {activeTab === "products" && (
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-center justify-between mb-6'>
                  <h3 className='font-bold text-lg text-slate-900 dark:text-white'>Top Selling Products</h3>
                  <Button variant='outline' size='sm' onClick={() => exportToCSV(productStats, "product_performance")}>
                    <Download size={14} className='mr-1' /> Export CSV
                  </Button>
                </div>
                {productStats.length === 0 ? (
                  <div className='text-center py-12 text-slate-400'>
                    <Package size={40} className='mx-auto mb-3 opacity-40' />
                    <p>No product sales data for this period</p>
                  </div>
                ) : (
                  <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'>
                    {productStats.map((product, i) => {
                      const profit = product.profit ?? 0;
                      const marginPct = product.revenue > 0 ? (profit / product.revenue) * 100 : 0;
                      return (
                        <div
                          key={i}
                          className='p-5 rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-dark-bg/50 hover:border-primary/50 hover:shadow-md transition-all flex flex-col justify-between gap-4'
                        >
                          <div className='flex items-start justify-between gap-2'>
                            <div
                              className={cn(
                                "w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black shrink-0",
                                i === 0 ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" : i === 1 ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200" : i === 2 ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300" : "bg-slate-200/70 dark:bg-slate-800 text-slate-500",
                              )}
                            >
                              {i < 3 ? <Award size={15} /> : `#${i + 1}`}
                            </div>
                            <span className='px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary shrink-0'>
                              {product.totalSold} sold
                            </span>
                          </div>

                          <h4 className='font-bold text-sm text-slate-900 dark:text-white line-clamp-2 min-h-[2.5rem]'>{product.productName}</h4>

                          <div className='pt-3 border-t border-slate-200/70 dark:border-dark-border flex items-end justify-between gap-2'>
                            <div>
                              <p className='text-[11px] font-semibold uppercase tracking-wider text-slate-400'>Revenue</p>
                              <p className='text-lg font-black text-slate-900 dark:text-white tabular-nums'>
                                {currency} {product.revenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </p>
                            </div>
                            <span
                              className={cn(
                                "inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0",
                                profit >= 0
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
                              )}
                            >
                              +{currency} {profit.toFixed(0)} ({marginPct.toFixed(0)}%)
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ── TAX / NTN REPORT ── */}
            {activeTab === "tax" && (
              <div className='space-y-6'>
                <div className='grid grid-cols-2 md:grid-cols-3 gap-4'>
                  <StatCard
                    label='Gross Sales'
                    value={`${currency} ${salesStats.totalRevenue.toFixed(2)}`}
                    icon={<DollarSign size={18} className='text-emerald-600' />}
                    color='bg-emerald-50 dark:bg-emerald-500/10'
                  />
                  <StatCard
                    label='Total Tax Collected'
                    value={`${currency} ${salesStats.totalTax.toFixed(2)}`}
                    icon={<FileText size={18} className='text-blue-600' />}
                    color='bg-blue-50 dark:bg-blue-500/10'
                  />
                  <StatCard
                    label='Net Revenue (After Tax)'
                    value={`${currency} ${(salesStats.totalRevenue - salesStats.totalTax).toFixed(2)}`}
                    icon={<TrendingUp size={18} className='text-indigo-600' />}
                    color='bg-indigo-50 dark:bg-indigo-500/10'
                  />
                </div>

                <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                  <div className='flex items-center justify-between mb-4'>
                    <div>
                      <h3 className='font-bold text-lg text-slate-900 dark:text-white'>NTN Tax Report</h3>
                      <p className='text-sm text-slate-500 mt-0.5'>For Pakistan FBR compliance</p>
                    </div>
                    <Button
                      variant='outline'
                      size='sm'
                      onClick={() =>
                        exportToCSV(
                          [
                            {
                              period: datePreset,
                              grossSales: salesStats.totalRevenue.toFixed(2),
                              totalDiscount: salesStats.totalDiscount.toFixed(2),
                              taxableAmount: (salesStats.totalRevenue - salesStats.totalDiscount).toFixed(2),
                              taxCollected: salesStats.totalTax.toFixed(2),
                              netRevenue: (salesStats.totalRevenue - salesStats.totalTax).toFixed(2),
                              totalOrders: salesStats.totalOrders,
                              generatedAt: format(new Date(), "yyyy-MM-dd HH:mm:ss"),
                            },
                          ],
                          "tax_report_NTN",
                        )
                      }
                    >
                      <Download size={14} className='mr-1' /> Export CSV
                    </Button>
                  </div>
                  <table className='w-full text-sm'>
                    <tbody className='divide-y divide-slate-100 dark:divide-slate-800'>
                      {[
                        { label: "Gross Sales", value: `${currency} ${salesStats.totalRevenue.toFixed(2)}` },
                        { label: "Total Discounts Given", value: `- ${currency} ${salesStats.totalDiscount.toFixed(2)}` },
                        { label: "Taxable Amount", value: `${currency} ${(salesStats.totalRevenue - salesStats.totalDiscount).toFixed(2)}` },
                        { label: "Tax Collected (GST)", value: `${currency} ${salesStats.totalTax.toFixed(2)}`, highlight: true },
                        { label: "Net Revenue", value: `${currency} ${(salesStats.totalRevenue - salesStats.totalTax).toFixed(2)}`, bold: true },
                      ].map((row) => (
                        <tr key={row.label} className={cn("py-3", row.highlight && "bg-blue-50 dark:bg-blue-500/5")}>
                          <td className={cn("py-3 px-2 text-slate-600 dark:text-slate-400", row.bold && "font-bold text-slate-900 dark:text-white")}>{row.label}</td>
                          <td className={cn("py-3 px-2 text-right font-semibold text-slate-900 dark:text-white", row.highlight && "text-blue-600 dark:text-blue-400", row.bold && "font-bold text-lg")}>
                            {row.value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── STAFF ANALYTICS ── */}
            {activeTab === "staff" && (
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6 space-y-6'>
                <div className='flex flex-wrap items-center justify-between gap-3'>
                  <div>
                    <h3 className='font-bold text-lg text-slate-900 dark:text-white'>Staff Performance</h3>
                    <p className='text-xs text-slate-500 dark:text-slate-400 mt-0.5'>
                      {comparisonPeriods.previousLabel
                        ? `${comparisonPeriods.currentLabel} compared with ${comparisonPeriods.previousLabel}`
                        : comparisonPeriods.currentLabel}
                    </p>
                  </div>
                  <Button
                    variant='outline'
                    size='sm'
                    onClick={() =>
                      exportToCSV(
                        staffComparison.map((row) => ({
                          staffName: row.staffName,
                          currentPeriod: comparisonPeriods.currentLabel,
                          currentRevenue: row.currentRevenue.toFixed(2),
                          previousPeriod: comparisonPeriods.previousLabel || "N/A",
                          previousRevenue: row.previousRevenue.toFixed(2),
                          revenueDelta: row.revenueDelta.toFixed(2),
                          revenueChangePct: row.revenueChangePct !== null ? `${row.revenueChangePct.toFixed(1)}%` : "N/A",
                          currentOrders: row.currentOrders,
                          previousOrders: row.previousOrders,
                        })),
                        "staff_performance",
                      )
                    }
                  >
                    <Download size={14} className='mr-1' /> Export CSV
                  </Button>
                </div>
                {staffComparison.length === 0 ? (
                  <div className='text-center py-12 text-slate-400'>
                    <Users size={40} className='mx-auto mb-3 opacity-40' />
                    <p>No staff sales data for this period</p>
                  </div>
                ) : (
                  <>
                    <StaffPerformanceChart
                      data={staffComparison}
                      currency={currency}
                      currentLabel={comparisonPeriods.currentLabel}
                      previousLabel={comparisonPeriods.previousLabel}
                    />

                    <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'>
                      {staffComparison.map((staff, i) => {
                        const sharePct = (staff.currentRevenue / totalStaffRevenue) * 100;
                        const deltaBadge = formatPeriodDeltaBadge(
                          staff.currentRevenue,
                          staff.previousRevenue,
                          staff.revenueChangePct,
                        );
                        return (
                          <div
                            key={staff.staffKey}
                            className='p-5 rounded-2xl border border-slate-200 dark:border-dark-border bg-slate-50/70 dark:bg-dark-bg/50 hover:border-primary/50 hover:shadow-md transition-all flex flex-col justify-between gap-4'
                          >
                            <div className='flex items-start justify-between gap-2'>
                              <div className='flex items-center gap-2.5 min-w-0'>
                                <div
                                  className={cn(
                                    "w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0",
                                    i === 0 ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300",
                                  )}
                                >
                                  {i === 0 ? <Award size={16} /> : `#${i + 1}`}
                                </div>
                                <h4 className='font-bold text-sm text-slate-900 dark:text-white truncate'>{staff.staffName || "Unknown"}</h4>
                              </div>
                              <div className='flex items-center gap-1.5 shrink-0'>
                                {comparisonPeriods.previousLabel && (
                                  <span
                                    className={cn(
                                      "px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums",
                                      deltaBadge.tone === "positive"
                                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                        : deltaBadge.tone === "negative"
                                          ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                                          : deltaBadge.tone === "new"
                                            ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                                            : "bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                                    )}
                                  >
                                    {deltaBadge.label}
                                  </span>
                                )}
                                <span className='px-2 py-0.5 rounded-full text-[11px] font-bold bg-primary/10 text-primary'>
                                  {sharePct.toFixed(1)}%
                                </span>
                              </div>
                            </div>

                            <div className='space-y-1'>
                              <p className='text-[11px] font-semibold uppercase tracking-wider text-slate-400'>
                                Net Revenue ({comparisonPeriods.currentLabel})
                              </p>
                              <p className='text-2xl font-black text-slate-900 dark:text-white tabular-nums'>
                                {currency} {staff.currentRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </p>
                              {comparisonPeriods.previousLabel && (
                                <p className='text-xs text-slate-500 dark:text-slate-400 tabular-nums'>
                                  Previous ({comparisonPeriods.previousLabel}):{" "}
                                  <span className='font-semibold text-slate-700 dark:text-slate-200'>
                                    {currency} {staff.previousRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </p>
                              )}
                            </div>

                            <div className='flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-dark-border text-xs'>
                              <span className='font-semibold text-slate-500 dark:text-slate-400 tabular-nums'>
                                {staff.currentOrders} orders
                                {comparisonPeriods.previousLabel ? ` (prev ${staff.previousOrders})` : ""}
                              </span>
                              <span className='inline-flex items-center px-2.5 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 tabular-nums'>
                                Avg {currency} {staff.currentAvgOrder.toFixed(0)}/order
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ── SHIFTS / CASH DRAWER ── */}
            {activeTab === "shifts" && (
              <div className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-6'>
                <div className='flex items-center justify-between mb-6'>
                  <h3 className='font-bold text-lg text-slate-900 dark:text-white'>Cash Drawer Shifts</h3>
                  <Button variant='outline' size='sm' onClick={() => exportToCSV(shiftStats, "shift_history")}>
                    <Download size={14} className='mr-1' /> Export CSV
                  </Button>
                </div>
                {shiftStats.length === 0 ? (
                  <div className='text-center py-12 text-slate-400'>
                    <Wallet size={40} className='mx-auto mb-3 opacity-40' />
                    <p>No shifts recorded for this period</p>
                  </div>
                ) : (
                  <div className='overflow-x-auto'>
                    <table className='w-full text-sm'>
                      <thead className='text-xs uppercase text-slate-400 border-b border-slate-100 dark:border-slate-800'>
                        <tr>
                          <th className='py-2.5 text-left'>Opened</th>
                          <th className='py-2.5 text-left'>Staff</th>
                          <th className='py-2.5 text-left'>Status</th>
                          <th className='py-2.5 text-right'>Float</th>
                          <th className='py-2.5 text-right'>Expected</th>
                          <th className='py-2.5 text-right'>Counted</th>
                          <th className='py-2.5 text-right'>Variance</th>
                        </tr>
                      </thead>
                      <tbody className='divide-y divide-slate-100 dark:divide-slate-800 tabular-nums'>
                        {shiftStats.map((sh) => (
                          <tr key={sh.id}>
                            <td className='py-3 pr-2 text-slate-700 dark:text-slate-200'>{new Date(sh.openedAt).toLocaleString()}</td>
                            <td className='py-3 pr-2 text-slate-600 dark:text-slate-300'>{sh.staffName || "Staff"}</td>
                            <td className='py-3 pr-2'>
                              <span className={cn("px-2 py-0.5 rounded-full text-xs font-bold uppercase", sh.status === "open" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300")}>
                                {sh.status}
                              </span>
                            </td>
                            <td className='py-3 text-right'>{currency} {sh.openingCash.toFixed(2)}</td>
                            <td className='py-3 text-right'>{currency} {sh.expectedCash.toFixed(2)}</td>
                            <td className='py-3 text-right'>{sh.countedCash !== null ? `${currency} ${sh.countedCash.toFixed(2)}` : "—"}</td>
                            <td className={cn("py-3 text-right font-bold", sh.variance < 0 ? "text-rose-600" : sh.variance > 0 ? "text-blue-600" : "text-emerald-600")}>
                              {sh.status === "closed" ? `${sh.variance >= 0 ? "+" : ""}${currency} ${sh.variance.toFixed(2)}` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ── EXPORT ── */}
            {activeTab === "export" && (
              <div className='space-y-4'>
                {/* Print PDF button */}
                <div
                  onClick={printReport}
                  className='flex items-start gap-4 p-6 bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border hover:border-primary hover:shadow-md transition-all text-left group cursor-pointer'
                >
                  <div className='p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 group-hover:scale-110 transition-transform'>
                    <Printer size={24} className='text-rose-600' />
                  </div>
                  <div>
                    <h4 className='font-bold text-slate-900 dark:text-white'>Full Report PDF</h4>
                    <p className='text-sm text-slate-500 mt-1'>Print or save a complete report summary as PDF (A4)</p>
                    <p className='text-xs text-rose-600 font-semibold mt-2 flex items-center gap-1'>
                      <Printer size={12} /> Print / Save as PDF
                    </p>
                  </div>
                </div>

              <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
                {[
                  {
                    title: "Sales Summary",
                    desc: "Revenue, orders, discounts, tax breakdown",
                    icon: <TrendingUp size={24} className='text-emerald-600' />,
                    color: "bg-emerald-50 dark:bg-emerald-500/10",
                    action: () =>
                      exportToCSV(
                        [
                          {
                            period: datePreset,
                            totalRevenue: salesStats.totalRevenue.toFixed(2),
                            totalOrders: salesStats.totalOrders,
                            avgOrderValue: salesStats.avgOrderValue.toFixed(2),
                            totalDiscount: salesStats.totalDiscount.toFixed(2),
                            totalTax: salesStats.totalTax.toFixed(2),
                            cashSales: salesStats.cashSales.toFixed(2),
                            cardSales: salesStats.cardSales.toFixed(2),
                            bankSales: salesStats.bankSales.toFixed(2),
                          },
                        ],
                        "sales_summary",
                      ),
                  },
                  {
                    title: "Brand Analytics",
                    desc: "Revenue and orders per brand",
                    icon: <BarChart2 size={24} className='text-primary' />,
                    color: "bg-primary/10",
                    action: () => exportToCSV(brandStats, "brand_analytics"),
                  },
                  {
                    title: "Product Performance",
                    desc: "Top selling products by quantity and revenue",
                    icon: <Package size={24} className='text-amber-600' />,
                    color: "bg-amber-50 dark:bg-amber-500/10",
                    action: () => exportToCSV(productStats, "product_performance"),
                  },
                  {
                    title: "Tax / NTN Report",
                    desc: "FBR compliance report with tax breakdown",
                    icon: <FileText size={24} className='text-blue-600' />,
                    color: "bg-blue-50 dark:bg-blue-500/10",
                    action: () =>
                      exportToCSV(
                        [
                          {
                            period: datePreset,
                            grossSales: salesStats.totalRevenue.toFixed(2),
                            totalDiscount: salesStats.totalDiscount.toFixed(2),
                            taxableAmount: (salesStats.totalRevenue - salesStats.totalDiscount).toFixed(2),
                            taxCollected: salesStats.totalTax.toFixed(2),
                            netRevenue: (salesStats.totalRevenue - salesStats.totalTax).toFixed(2),
                            generatedAt: format(new Date(), "yyyy-MM-dd HH:mm:ss"),
                          },
                        ],
                        "tax_report_NTN",
                      ),
                  },
                  {
                    title: "Staff Performance",
                    desc: "Orders and revenue per staff member",
                    icon: <Users size={24} className='text-indigo-600' />,
                    color: "bg-indigo-50 dark:bg-indigo-500/10",
                    action: () => exportToCSV(staffStats, "staff_performance"),
                  },
                ].map((item) => (
                  <button
                    key={item.title}
                    onClick={item.action}
                    className='flex items-start gap-4 p-6 bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border hover:border-primary hover:shadow-md transition-all text-left group'
                  >
                    <div className={`p-3 rounded-xl ${item.color} group-hover:scale-110 transition-transform`}>{item.icon}</div>
                    <div>
                      <h4 className='font-bold text-slate-900 dark:text-white'>{item.title}</h4>
                      <p className='text-sm text-slate-500 mt-1'>{item.desc}</p>
                      <p className='text-xs text-primary font-semibold mt-2 flex items-center gap-1'>
                        <Download size={12} /> Download CSV
                      </p>
                    </div>
                  </button>
                ))}
              </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      )}

      {/* Hidden printable report — shown only when printing */}
      <div id="printable-report" className="hidden print:block bg-white text-slate-900 p-8 text-sm font-sans">
        <div className="border-b-2 border-slate-900 pb-4 mb-6">
          <h1 className="text-2xl font-black text-slate-900">Business Report</h1>
          <p className="text-slate-500 text-sm mt-1">Period: {datePreset.charAt(0).toUpperCase() + datePreset.slice(1)} &nbsp;|&nbsp; Generated: {format(new Date(), "dd MMM yyyy, HH:mm")}</p>
        </div>

        {/* Sales summary */}
        <h2 className="text-lg font-bold mb-3">Sales Summary</h2>
        <table className="w-full text-sm mb-8 border border-slate-200">
          <tbody>
            {[
              ["Total Revenue", `${currency} ${salesStats.totalRevenue.toFixed(2)}`],
              ["Total Orders", salesStats.totalOrders.toString()],
              ["Average Order Value", `${currency} ${salesStats.avgOrderValue.toFixed(2)}`],
              ["Total Discounts", `${currency} ${salesStats.totalDiscount.toFixed(2)}`],
              ["Tax Collected", `${currency} ${salesStats.totalTax.toFixed(2)}`],
              ["Cash Sales", `${currency} ${salesStats.cashSales.toFixed(2)}`],
              ["Card Sales", `${currency} ${salesStats.cardSales.toFixed(2)}`],
              ["Bank Transfer Sales", `${currency} ${salesStats.bankSales.toFixed(2)}`],
            ].map(([label, value]) => (
              <tr key={label} className="border-b border-slate-100">
                <td className="py-2 px-3 text-slate-600 font-medium">{label}</td>
                <td className="py-2 px-3 text-right font-bold text-slate-900">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Top products */}
        {productStats.length > 0 && (
          <>
            <h2 className="text-lg font-bold mb-3">Top Products</h2>
            <table className="w-full text-sm mb-8 border border-slate-200">
              <thead>
                <tr className="bg-slate-100">
                  <th className="py-2 px-3 text-left font-bold">#</th>
                  <th className="py-2 px-3 text-left font-bold">Product</th>
                  <th className="py-2 px-3 text-right font-bold">Units Sold</th>
                  <th className="py-2 px-3 text-right font-bold">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {productStats.map((p, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-2 px-3 text-slate-500">{i + 1}</td>
                    <td className="py-2 px-3 font-medium">{p.productName}</td>
                    <td className="py-2 px-3 text-right">{p.totalSold}</td>
                    <td className="py-2 px-3 text-right font-bold">{currency} {p.revenue.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* Staff performance */}
        {staffComparison.length > 0 && (
          <>
            <h2 className="text-lg font-bold mb-3">Staff Performance</h2>
            <table className="w-full text-sm border border-slate-200">
              <thead>
                <tr className="bg-slate-100">
                  <th className="py-2 px-3 text-left font-bold">Staff</th>
                  <th className="py-2 px-3 text-right font-bold">Orders</th>
                  <th className="py-2 px-3 text-right font-bold">Current Revenue</th>
                  {comparisonPeriods.previousLabel && (
                    <th className="py-2 px-3 text-right font-bold">Previous Revenue ({comparisonPeriods.previousLabel})</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {staffComparison.map((s) => (
                  <tr key={s.staffKey} className="border-b border-slate-100">
                    <td className="py-2 px-3 font-medium">{s.staffName || "Unknown"}</td>
                    <td className="py-2 px-3 text-right">{s.currentOrders}</td>
                    <td className="py-2 px-3 text-right font-bold">{currency} {s.currentRevenue.toFixed(2)}</td>
                    {comparisonPeriods.previousLabel && (
                      <td className="py-2 px-3 text-right text-slate-600">{currency} {s.previousRevenue.toFixed(2)}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
};
