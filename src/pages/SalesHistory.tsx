import React, { useState, useEffect } from "react";
import {
  Search,
  Calendar,
  User,
  UserCheck,
  ShoppingBag,
  RotateCcw,
  Printer,
  FileText,
  CreditCard,
  Banknote,
  Building2,
  Smartphone,
  Wallet,
  ArrowUpCircle,
  ArrowDownCircle,
  BadgeDollarSign,
} from "lucide-react";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Card, CardContent } from "../components/ui/Card";
import { format, subDays } from "date-fns";
import { cn } from "../lib/utils";
import { useThemeStore } from "../store/useThemeStore";
import { dbService } from "../services/database";
import { ScannerModal } from "../components/ui/ScannerModal";
import { DateRangeFilter } from "../components/dashboard/DateRangeFilter";
import { ReturnExchangeModal } from "../components/pos/ReturnExchangeModal";
import { ReceiptModal } from "../components/pos/ReceiptModal";
import { usePermissions } from "../hooks/usePermissions";
import { useBusinessProfile } from "../hooks/useBusinessProfile";
import type { Range } from "react-date-range";
import type { Order } from "../types";

interface SalesHistoryProps {
  onPageChange: (page: string) => void;
}

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  bank: "Bank Transfer",
  upi: "Digital / UPI",
  credit: "Customer Credit",
  mixed: "Split Payment",
  exchange: "Exchange",
};

const OUTCOME_LABELS: Record<string, { label: string; className: string }> = {
  cash_refund: { label: "Cash Payout (Refund)", className: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300" },
  store_credit: { label: "Return Credit Issued", className: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" },
  extra_paid: { label: "Exchange Extra Paid", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300" },
  none: { label: "Even Exchange", className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300" },
};

const CREDIT_SOURCE_LABELS: Record<string, string> = {
  return_refund: "Return Credit Issued",
  exchange_remaining_balance: "Exchange Credit Issued",
  partial_payment_credit: "Unpaid Balance (Customer Credit)",
  pos_redemption: "Store Credit Redeemed",
};

function methodIcon(method: string) {
  switch (method) {
    case "card":
      return <CreditCard size={14} className='text-blue-500 shrink-0' />;
    case "bank":
      return <Building2 size={14} className='text-indigo-500 shrink-0' />;
    case "upi":
      return <Smartphone size={14} className='text-violet-500 shrink-0' />;
    default:
      return <Banknote size={14} className='text-emerald-500 shrink-0' />;
  }
}

function safeParseItems(json: string | null | undefined): any[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const SalesHistory: React.FC<SalesHistoryProps> = ({ onPageChange }) => {
  const { businessDetails } = useThemeStore();
  const profile = useBusinessProfile();
  const { can } = usePermissions();
  const currency = businessDetails.currency;
  const unitFor = (item: { unit?: string | null }) => {
    const normalizedUnit = item.unit?.trim();
    return !normalizedUnit || normalizedUnit === "item" || normalizedUnit === profile.stockUnit.singular || normalizedUnit === profile.stockUnit.plural || normalizedUnit === profile.stockUnit.abbr
      ? profile.stockUnitAbbr
      : normalizedUnit;
  };

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedOrderDetails, setSelectedOrderDetails] = useState<Order | null>(null);
  const [orderReturns, setOrderReturns] = useState<any[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [dateRange, setDateRange] = useState<Range>({
    startDate: subDays(new Date(), 7),
    endDate: new Date(),
    key: "selection",
  });

  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, filterStatus, dateRange]);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const startDate = dateRange.startDate ? new Date(dateRange.startDate).toISOString() : undefined;
      const endDate = dateRange.endDate ? new Date(dateRange.endDate).toISOString() : undefined;

      const data = await dbService.getOrders(
        {
          search: debouncedSearch,
          status: filterStatus,
          startDate,
          endDate,
        },
        50,
        0,
      );

      setOrders(data);

      if (data.length > 0 && (!selectedOrderDetails || !data.find((o) => o.id === selectedOrderDetails.id))) {
        fetchOrderDetails(data[0].id);
      } else if (data.length === 0) {
        setSelectedOrderDetails(null);
        setOrderReturns([]);
      }
    } catch (error) {
      console.error("Failed to load orders", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchOrderDetails = async (orderId: string) => {
    setDetailsLoading(true);
    try {
      const [details, returns] = await Promise.all([dbService.getOrderDetails(orderId), dbService.getOrderReturns(orderId)]);
      if (details) {
        setSelectedOrderDetails(details);
        setOrderReturns(returns || []);
      }
    } catch (error) {
      console.error("Failed to load order details", error);
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleOrderClick = (order: Order) => {
    if (selectedOrderDetails?.id === order.id) return;
    fetchOrderDetails(order.id);
  };

  const handleScanOrder = (scannedId: string) => {
    setSearchTerm(scannedId);
    setIsScannerOpen(false);
  };

  const handleReturnComplete = (type: "refund" | "exchange", value: number) => {
    if (type === "exchange") {
      onPageChange("pos");
      return;
    }

    if (selectedOrderDetails) {
      setSelectedOrderDetails({ ...selectedOrderDetails, status: "returned" });
      setOrders((prev) => prev.map((o) => (o.id === selectedOrderDetails.id ? { ...o, status: "returned" } : o)));
    }

    alert(`Success! Processed refund of value ${currency} ${value.toFixed(2)}`);
    if (selectedOrderDetails) {
      fetchOrderDetails(selectedOrderDetails.id);
    }
    loadOrders();
  };

  const totalCashPayouts = orderReturns.reduce((sum, ret) => {
    if (ret.balance_outcome !== "cash_refund") return sum;
    return sum + Number(ret.replacement_order_id ? ret.remaining_balance || 0 : ret.return_value || 0);
  }, 0);

  const totalReturnCreditIssued = orderReturns.reduce((sum, ret) => {
    if (ret.balance_outcome !== "store_credit") return sum;
    return sum + Number(ret.replacement_order_id ? ret.remaining_balance || 0 : ret.return_value || 0);
  }, 0);

  const paymentRows = selectedOrderDetails?.payments || [];
  const totalTendered = paymentRows.length > 0
    ? paymentRows.reduce((sum, p) => sum + Number(p.amount || 0), 0)
    : Math.max(0, (selectedOrderDetails?.total || 0) - (selectedOrderDetails?.creditBalanceDue || 0));

  const netOrderSale = Math.max(0, (selectedOrderDetails?.total || 0) - totalCashPayouts - totalReturnCreditIssued);
  const netOrderCost = (selectedOrderDetails?.items || []).reduce((sum: number, item: any) => {
    const returnedQty = orderReturns.reduce((rSum, ret) => {
      const retItems = safeParseItems(ret.items_json);
      const matched = retItems.filter((ri: any) =>
        ri.orderItemId ? ri.orderItemId === item.id : item.productId && ri.productId === item.productId,
      );
      return rSum + matched.reduce((s: number, ri: any) => s + Number(ri.quantity || 0), 0);
    }, 0);
    const netQty = Math.max(0, Number(item.quantity || 0) - returnedQty);
    return sum + netQty * Number(item.costPrice || 0);
  }, 0);
  const netOrderProfit = Math.round((netOrderSale - Number(selectedOrderDetails?.tax || 0) - netOrderCost) * 100) / 100;
  const netOrderMargin = netOrderSale > 0 ? Math.round((netOrderProfit / netOrderSale) * 1000) / 10 : 0;

  const shiftDrawerEvents = selectedOrderDetails?.shiftPayouts || [];

  return (
    <div className='flex h-[calc(100vh-160px)] gap-6 overflow-hidden'>
      {/* Sidebar: Order List */}
      <div className='w-1/3 min-w-[320px] flex flex-col bg-white dark:bg-dark-surface rounded-3xl border border-slate-200 dark:border-dark-border overflow-hidden shadow-sm'>
        <div className='p-5 border-b border-slate-100 dark:border-dark-border space-y-3.5'>
          <div className='flex items-center justify-between gap-2'>
            <h2 className='text-xl font-bold font-display text-slate-900 dark:text-white'>Sales History</h2>
            <DateRangeFilter onRangeChange={setDateRange} />
          </div>

          <div className='relative'>
            <Search className='absolute left-3 top-1/2 -translate-y-1/2 text-slate-400' size={16} />
            <Input
              placeholder='Order #, Customer, Salesman...'
              className='pl-10 pr-10 h-11 text-sm bg-slate-50 dark:bg-dark-bg border-none'
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <Button
              variant='ghost'
              size='icon'
              aria-label='Scan receipt QR'
              className='absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:bg-transparent cursor-pointer'
              onClick={() => setIsScannerOpen(true)}
            >
              <svg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                <path d='M3 7V5a2 2 0 0 1 2-2h2' />
                <path d='M17 3h2a2 2 0 0 1 2 2v2' />
                <path d='M21 17v2a2 2 0 0 1-2 2h-2' />
                <path d='M7 21H5a2 2 0 0 1-2-2v-2' />
                <path d='M7 12H2' />
                <path d='M22 12H17' />
                <path d='M12 7V2' />
                <path d='M12 22V17' />
              </svg>
            </Button>
          </div>

          <div className='flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide'>
            {[
              { id: "all", label: "All" },
              { id: "completed", label: "Completed" },
              { id: "partially_returned", label: "Partial Return" },
              { id: "returned", label: "Returned" },
            ].map((status) => (
              <button
                key={status.id}
                type='button'
                onClick={() => setFilterStatus(status.id)}
                className={cn(
                  "px-3.5 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all border whitespace-nowrap cursor-pointer",
                  filterStatus === status.id
                    ? "bg-primary border-primary text-white shadow-md shadow-primary/20"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-dark-border text-slate-500",
                )}
              >
                {status.label}
              </button>
            ))}
          </div>
        </div>

        <div className='flex-1 overflow-y-auto scrollbar-hide p-2 space-y-2'>
          {loading ? (
            <div className='p-8 text-center text-slate-400 text-sm'>Loading orders...</div>
          ) : orders.length > 0 ? (
            orders.map((order) => (
              <button
                key={order.id}
                type='button'
                onClick={() => handleOrderClick(order)}
                className={cn(
                  "w-full text-left p-4 rounded-2xl cursor-pointer transition-all border border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50",
                  selectedOrderDetails?.id === order.id && "bg-primary/5 dark:bg-primary/10 border-primary/25 shadow-sm",
                )}
              >
                <div className='flex justify-between items-start mb-1.5 gap-2'>
                  <span className='font-bold text-sm text-slate-900 dark:text-white font-mono'>#{order.id.slice(0, 8)}</span>
                  <span className='text-[10px] font-bold text-slate-400 tabular-nums'>{format(new Date(order.createdAt), "dd MMM, hh:mm a")}</span>
                </div>
                <div className='flex justify-between items-end gap-2'>
                  <div className='min-w-0 space-y-1'>
                    <p className='text-xs font-semibold text-slate-700 dark:text-slate-200 truncate'>{order.customerName || "Walk-in Customer"}</p>
                    <p className='text-[11px] text-slate-500 dark:text-slate-400 truncate'>
                      Salesman: <span className='font-semibold text-slate-700 dark:text-slate-300'>{order.staffName || "Unassigned"}</span>
                    </p>
                    <div className='flex flex-wrap items-center gap-1.5 pt-0.5'>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[9px] font-black uppercase",
                          order.status === "completed"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                            : order.status === "returned"
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                              : "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
                        )}
                      >
                        {order.status.replace("_", " ")}
                      </span>
                      <span className='px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'>
                        {METHOD_LABELS[order.paymentMethod] || order.paymentMethod}
                      </span>
                      {(order.creditBalanceDue || 0) > 0 && (
                        <span className='px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 tabular-nums'>
                          Due {currency} {Number(order.creditBalanceDue).toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className='text-right shrink-0'>
                    <p className='text-[11px] text-slate-400 leading-none mb-1'>{order.items.length} items</p>
                    <span className='text-sm font-black text-primary tabular-nums'>
                      {currency} {order.total.toFixed(2)}
                    </span>
                  </div>
                </div>
              </button>
            ))
          ) : (
            <div className='h-full flex flex-col items-center justify-center text-center p-8 opacity-40'>
              <Search size={40} className='mb-4' />
              <p className='font-bold text-sm'>No orders found</p>
              <p className='text-xs mt-2'>Try adjusting filters or dates</p>
            </div>
          )}
        </div>
      </div>

      {/* Details Area */}
      <div className='flex-1 flex flex-col bg-white dark:bg-dark-surface rounded-3xl border border-slate-200 dark:border-dark-border overflow-hidden shadow-sm'>
        {selectedOrderDetails ? (
          <div className='flex flex-col h-full relative'>
            {detailsLoading && (
              <div className='absolute inset-0 bg-white/50 dark:bg-black/50 z-20 flex items-center justify-center'>
                <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-primary'></div>
              </div>
            )}

            {/* Detail Header */}
            <div className='p-6 border-b border-slate-100 dark:border-dark-border bg-slate-50/40 dark:bg-slate-800/20'>
              <div className='flex justify-between items-start gap-4'>
                <div className='space-y-2.5'>
                  <div className='flex flex-wrap items-center gap-2.5'>
                    <h3 className='text-2xl font-black text-slate-900 dark:text-white tracking-tight font-mono'>#{selectedOrderDetails.id.substring(0, 8)}</h3>
                    <span className='text-[10px] text-slate-400 font-mono hidden xl:inline'>{selectedOrderDetails.id}</span>
                    <span
                      className={cn(
                        "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest",
                        selectedOrderDetails.status === "completed"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : selectedOrderDetails.status === "returned"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
                      )}
                    >
                      {selectedOrderDetails.status.replace("_", " ")}
                    </span>
                    {selectedOrderDetails.originalOrderId && (
                      <span className='px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'>
                        Exchange for #{selectedOrderDetails.originalOrderId.slice(0, 8)}
                      </span>
                    )}
                  </div>

                  {/* Metadata strip: Date, Customer, Salesman, Shift */}
                  <div className='flex flex-wrap items-center gap-x-5 gap-y-2 text-slate-600 dark:text-slate-300 text-xs'>
                    <div className='flex items-center gap-1.5'>
                      <Calendar size={14} className='text-primary' />
                      <span className='font-semibold tabular-nums'>{format(new Date(selectedOrderDetails.createdAt), "dd MMM yyyy, hh:mm a")}</span>
                    </div>
                    <div className='flex items-center gap-1.5'>
                      <User size={14} className='text-primary' />
                      <span>
                        Customer: <strong className='text-slate-900 dark:text-white'>{selectedOrderDetails.customerName || "Walk-in Customer"}</strong>
                      </span>
                    </div>
                    <div className='flex items-center gap-1.5'>
                      <UserCheck size={14} className='text-emerald-600' />
                      <span>
                        Salesman: <strong className='text-slate-900 dark:text-white'>{selectedOrderDetails.staffName || "Unassigned"}</strong>
                        {selectedOrderDetails.staffRole && <span className='ml-1 text-[10px] uppercase text-slate-400'>({selectedOrderDetails.staffRole})</span>}
                      </span>
                    </div>
                    {selectedOrderDetails.shiftId && (
                      <div className='flex items-center gap-1.5'>
                        <Wallet size={14} className='text-amber-600' />
                        <span>
                          Shift <strong className='font-mono text-slate-900 dark:text-white'>#{selectedOrderDetails.shiftId.slice(0, 8)}</strong>
                          {selectedOrderDetails.shiftStatus && <span className='ml-1 text-[10px] uppercase text-slate-400'>({selectedOrderDetails.shiftStatus})</span>}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <Button variant='outline' size='icon' aria-label='Print receipt' onClick={() => setIsReceiptOpen(true)} className='rounded-xl shadow-sm hover:shadow-md transition-all cursor-pointer shrink-0'>
                  <Printer size={18} />
                </Button>
              </div>
            </div>

            <div className='flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide'>
              {/* Items Table */}
              <div className='space-y-3'>
                <div className='flex items-center justify-between'>
                  <h4 className='text-xs font-black uppercase tracking-widest text-slate-400 flex items-center gap-2'>
                    <ShoppingBag size={14} />
                    Order Items
                  </h4>
                  <span className='text-xs font-bold text-slate-500'>{selectedOrderDetails.items.length} line items</span>
                </div>

                <div className='rounded-2xl border border-slate-200/80 dark:border-dark-border overflow-hidden'>
                  <div className='bg-slate-50 dark:bg-slate-800/50 px-4 py-3 grid grid-cols-12 text-[10px] font-black uppercase tracking-widest text-slate-500 border-b border-slate-100 dark:border-dark-border'>
                    <div className='col-span-5'>Item</div>
                    <div className='col-span-2 text-right'>Unit Price</div>
                    <div className='col-span-2 text-center'>Qty Sold</div>
                    <div className='col-span-1 text-right'>Net</div>
                    <div className='col-span-2 text-right'>Total</div>
                  </div>
                  <div className='divide-y divide-slate-100 dark:divide-slate-800'>
                    {selectedOrderDetails.items.map((item: any, idx: number) => {
                      const returnedQty = orderReturns.reduce((sum, ret) => {
                        const retItems = safeParseItems(ret.items_json);
                        const matched = retItems.filter((ri: any) =>
                          ri.orderItemId ? ri.orderItemId === item.id : item.productId && ri.productId === item.productId,
                        );
                        return sum + matched.reduce((s: number, ri: any) => s + Number(ri.quantity || 0), 0);
                      }, 0);
                      const netQty = Math.max(0, Number(item.quantity) - returnedQty);
                      const itemDiscount = Number(item.discountAmount || 0);

                      return (
                        <div
                          key={item.id || idx}
                          className={cn(
                            "px-4 py-3.5 grid grid-cols-12 items-center text-sm hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors",
                            returnedQty > 0 && "bg-rose-50/40 dark:bg-rose-500/5",
                          )}
                        >
                          <div className='col-span-5 pr-2'>
                            <div className='flex items-center gap-1.5 flex-wrap'>
                              <p className='font-bold text-slate-900 dark:text-white'>{item.name}</p>
                              {Boolean(item.isCustom) && (
                                <span className='px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'>
                                  Custom
                                </span>
                              )}
                              {item.priceType === "wholesale" && (
                                <span className='px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-100 text-amber-700'>WS</span>
                              )}
                            </div>
                            {item.sku && <p className='text-[10px] text-slate-400 font-mono'>SKU: {item.sku}</p>}
                            {itemDiscount > 0 && (
                              <p className='text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums'>
                                Item Discount: -{currency} {itemDiscount.toFixed(2)}
                              </p>
                            )}
                            {returnedQty > 0 && (
                              <div className='flex items-center gap-1 mt-0.5'>
                                <RotateCcw size={10} className='text-rose-500' />
                                <span className='text-[10px] font-bold text-rose-600 uppercase'>
                                  {returnedQty} {unitFor(item)} returned
                                </span>
                              </div>
                            )}
                          </div>
                          <div className='col-span-2 text-right text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums'>
                            {currency} {Number(item.price).toFixed(2)}
                          </div>
                          <div className={cn("col-span-2 text-center text-xs font-bold tabular-nums", returnedQty > 0 ? "text-slate-400 line-through" : "text-slate-700 dark:text-slate-200")}>
                            {item.quantity} {unitFor(item)}
                          </div>
                          <div className='col-span-1 text-right font-bold text-slate-900 dark:text-white tabular-nums'>{netQty}</div>
                          <div className='col-span-2 text-right font-black text-slate-900 dark:text-white tabular-nums'>
                            {currency} {Number(returnedQty > 0 ? (Number(item.quantity) > 0 ? (Number(item.total) / Number(item.quantity)) * netQty : 0) : item.total).toFixed(2)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Payment, Bank Details & Financial Summary */}
              <div className='grid grid-cols-1 xl:grid-cols-2 gap-5'>
                {/* Payment & Bank Breakdown */}
                <Card className='bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200/70 dark:border-dark-border shadow-none'>
                  <CardContent className='p-5 space-y-3.5'>
                    <div className='flex items-center justify-between'>
                      <p className='text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5'>
                        <CreditCard size={14} className='text-primary' />
                        Payment & Bank Details
                      </p>
                      <span className='px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-primary/10 text-primary'>
                        {METHOD_LABELS[selectedOrderDetails.paymentMethod] || selectedOrderDetails.paymentMethod}
                      </span>
                    </div>

                    <div className='space-y-2'>
                      {paymentRows.length > 0 ? (
                        paymentRows.map((p, idx) => (
                          <div
                            key={p.id || idx}
                            className='flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white dark:bg-dark-surface border border-slate-100 dark:border-dark-border'
                          >
                            <div className='flex items-center gap-2 min-w-0'>
                              {methodIcon(p.method)}
                              <div className='min-w-0'>
                                <p className='text-xs font-bold text-slate-900 dark:text-white'>{METHOD_LABELS[p.method] || p.method}</p>
                                {p.reference && <p className='text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate'>Ref / Bank: {p.reference}</p>}
                              </div>
                            </div>
                            <span className='text-sm font-black text-slate-900 dark:text-white tabular-nums shrink-0'>
                              {currency} {Number(p.amount).toFixed(2)}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className='flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-dark-surface border border-slate-100 dark:border-dark-border'>
                          <div className='flex items-center gap-2'>
                            {methodIcon(selectedOrderDetails.paymentMethod)}
                            <span className='text-xs font-bold text-slate-900 dark:text-white'>
                              {METHOD_LABELS[selectedOrderDetails.paymentMethod] || selectedOrderDetails.paymentMethod}
                            </span>
                          </div>
                          <span className='text-sm font-black text-slate-900 dark:text-white tabular-nums'>
                            {currency} {totalTendered.toFixed(2)}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className='pt-2 border-t border-slate-200/70 dark:border-dark-border space-y-1.5 text-xs tabular-nums'>
                      <div className='flex justify-between'>
                        <span className='text-slate-500 font-semibold'>Total Paid</span>
                        <span className='font-bold text-emerald-600 dark:text-emerald-400'>
                          {currency} {totalTendered.toFixed(2)}
                        </span>
                      </div>
                      {(selectedOrderDetails.storeCreditUsed || 0) > 0 && (
                        <div className='flex justify-between'>
                          <span className='text-slate-500 font-semibold'>Store Credit Applied</span>
                          <span className='font-bold text-amber-600 dark:text-amber-400'>
                            {currency} {Number(selectedOrderDetails.storeCreditUsed).toFixed(2)}
                          </span>
                        </div>
                      )}
                      {(selectedOrderDetails.creditBalanceDue || 0) > 0 && (
                        <div className='flex justify-between'>
                          <span className='text-amber-700 dark:text-amber-400 font-bold'>Unpaid Customer Credit (Due)</span>
                          <span className='font-black text-amber-700 dark:text-amber-400'>
                            {currency} {Number(selectedOrderDetails.creditBalanceDue).toFixed(2)}
                          </span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Financial Totals Card */}
                <div className='bg-white dark:bg-dark-surface p-5 rounded-2xl border border-slate-200 dark:border-dark-border space-y-2.5 text-sm tabular-nums'>
                  <p className='text-xs font-black uppercase tracking-wider text-slate-400 mb-1'>Order Totals</p>
                  <div className='flex justify-between'>
                    <span className='text-slate-500 font-semibold'>Subtotal</span>
                    <span className='font-bold text-slate-800 dark:text-slate-200'>
                      {currency} {selectedOrderDetails.subtotal.toFixed(2)}
                    </span>
                  </div>
                  {selectedOrderDetails.discount > 0 && (
                    <div className='flex justify-between text-emerald-600 dark:text-emerald-400'>
                      <span className='font-semibold'>Discount</span>
                      <span className='font-bold'>
                        -{currency} {selectedOrderDetails.discount.toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className='flex justify-between'>
                    <span className='text-slate-500 font-semibold'>Tax</span>
                    <span className='font-bold text-slate-800 dark:text-slate-200'>
                      {currency} {selectedOrderDetails.tax.toFixed(2)}
                    </span>
                  </div>
                  {(selectedOrderDetails.storeCreditUsed || 0) > 0 && (
                    <div className='flex justify-between text-amber-600 dark:text-amber-400'>
                      <span className='font-semibold'>Store Credit Used</span>
                      <span className='font-bold'>
                        -{currency} {Number(selectedOrderDetails.storeCreditUsed).toFixed(2)}
                      </span>
                    </div>
                  )}
                  <div className='pt-2.5 border-t border-slate-100 dark:border-dark-border flex justify-between items-center'>
                    <span className='text-xs font-black uppercase text-slate-900 dark:text-white'>Order Total</span>
                    <span className='text-xl font-black text-primary'>
                      {currency} {selectedOrderDetails.total.toFixed(2)}
                    </span>
                  </div>
                  {totalCashPayouts > 0 && (
                    <div className='flex justify-between text-xs text-rose-600 dark:text-rose-400 font-bold pt-1'>
                      <span>Cash Refund Payout</span>
                      <span>
                        -{currency} {totalCashPayouts.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {totalReturnCreditIssued > 0 && (
                    <div className='flex justify-between text-xs text-amber-600 dark:text-amber-400 font-bold'>
                      <span>Return Credit Issued</span>
                      <span>
                        {currency} {totalReturnCreditIssued.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {(totalCashPayouts > 0 || totalReturnCreditIssued > 0) && (
                    <div className='pt-2 border-t border-dashed border-slate-200 dark:border-dark-border flex justify-between items-center text-sm font-black text-emerald-600 dark:text-emerald-400'>
                      <span>Net Sale (After Returns)</span>
                      <span>
                        {currency} {netOrderSale.toFixed(2)}
                      </span>
                    </div>
                  )}
                  {can("view_reports") && (
                    <div className='pt-2 border-t border-slate-100 dark:border-dark-border space-y-1 text-xs'>
                      <div className='flex justify-between text-slate-500'>
                        <span>Cost of Goods (COGS)</span>
                        <span className='font-semibold'>
                          {currency} {netOrderCost.toFixed(2)}
                        </span>
                      </div>
                      <div className={cn("flex justify-between font-black", netOrderProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                        <span>Order Profit ({netOrderMargin}%)</span>
                        <span>
                          {currency} {netOrderProfit.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Return Credit & Cash Payout History */}
              {orderReturns.length > 0 && (
                <div className='space-y-3'>
                  <h4 className='text-xs font-black uppercase tracking-widest text-rose-500 flex items-center gap-2'>
                    <RotateCcw size={14} />
                    Returns, Exchanges & Refund Payouts
                  </h4>
                  <div className='space-y-3'>
                    {orderReturns.map((ret) => {
                      const outcome = OUTCOME_LABELS[ret.balance_outcome || "none"] || OUTCOME_LABELS.none;
                      const retItems = safeParseItems(ret.items_json);
                      return (
                        <div key={ret.id} className='p-4 bg-rose-50/70 dark:bg-rose-500/5 rounded-2xl border border-rose-200/70 dark:border-rose-500/20 space-y-2.5'>
                          <div className='flex flex-wrap justify-between items-center gap-2'>
                            <div className='flex items-center gap-2'>
                              <span className={cn("px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase", outcome.className)}>{outcome.label}</span>
                              <span className='text-[11px] font-semibold text-slate-500 tabular-nums'>{format(new Date(ret.created_at), "dd MMM yyyy, hh:mm a")}</span>
                            </div>
                            <span className='text-sm font-black text-rose-600 dark:text-rose-400 tabular-nums'>
                              -{currency} {Number(ret.return_value || 0).toFixed(2)}
                            </span>
                          </div>
                          <div className='space-y-1 text-xs'>
                            {retItems.map((item: any, idx: number) => (
                              <p key={idx} className='font-medium text-slate-700 dark:text-slate-300 tabular-nums'>
                                Returned <strong>{item.quantity} {unitFor(item)}</strong> × {item.name} ({currency} {Number(item.price || 0).toFixed(2)})
                              </p>
                            ))}
                            {ret.replacement_order_id && (
                              <p className='font-bold text-indigo-600 dark:text-indigo-400'>
                                Replacement Order: <span className='font-mono'>#{String(ret.replacement_order_id).slice(0, 8)}</span>
                              </p>
                            )}
                            {(Number(ret.amount_due || 0) > 0 || Number(ret.remaining_balance || 0) > 0) && (
                              <p className='font-bold text-slate-600 dark:text-slate-300 tabular-nums'>
                                Extra Paid: {currency} {Number(ret.amount_due || 0).toFixed(2)} · Remaining Balance: {currency} {Number(ret.remaining_balance || 0).toFixed(2)}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Customer Credit Ledger entries linked to this order */}
              {selectedOrderDetails.creditLogs && selectedOrderDetails.creditLogs.length > 0 && (
                <div className='space-y-3'>
                  <h4 className='text-xs font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 flex items-center gap-2'>
                    <BadgeDollarSign size={14} />
                    Customer Credit Ledger
                  </h4>
                  <div className='rounded-2xl border border-amber-200/70 dark:border-amber-500/20 bg-amber-50/40 dark:bg-amber-500/5 divide-y divide-amber-100 dark:divide-amber-500/10'>
                    {selectedOrderDetails.creditLogs.map((cl) => (
                      <div key={cl.id} className='px-4 py-3 flex items-center justify-between gap-4 text-xs tabular-nums'>
                        <div>
                          <p className='font-bold text-slate-900 dark:text-white'>{CREDIT_SOURCE_LABELS[cl.sourceType] || cl.sourceType}</p>
                          {cl.note && <p className='text-slate-500 dark:text-slate-400 mt-0.5'>{cl.note}</p>}
                        </div>
                        <div className='text-right shrink-0'>
                          <p className={cn("font-black", cl.amount >= 0 ? "text-emerald-600" : "text-amber-700 dark:text-amber-400")}>
                            {cl.amount >= 0 ? "+" : ""}
                            {currency} {Number(cl.amount).toFixed(2)}
                          </p>
                          <p className='text-[10px] text-slate-500'>
                            Balance after: {currency} {Number(cl.balanceAfter).toFixed(2)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Shift Cash Drawer Payouts / Cash-In (when order's shift has drawer events) */}
              {shiftDrawerEvents.length > 0 && (
                <div className='space-y-3'>
                  <h4 className='text-xs font-black uppercase tracking-widest text-slate-500 flex items-center gap-2'>
                    <Wallet size={14} />
                    Shift #{selectedOrderDetails.shiftId?.slice(0, 8)} Cash Drawer Payouts & Cash-In
                  </h4>
                  <div className='rounded-2xl border border-slate-200/80 dark:border-dark-border divide-y divide-slate-100 dark:divide-slate-800'>
                    {shiftDrawerEvents.map((ev) => (
                      <div key={ev.id} className='px-4 py-2.5 flex items-center justify-between gap-3 text-xs tabular-nums'>
                        <div className='flex items-center gap-2 min-w-0'>
                          {ev.type === "cash_in" ? (
                            <ArrowDownCircle size={15} className='text-emerald-500 shrink-0' />
                          ) : (
                            <ArrowUpCircle size={15} className='text-amber-500 shrink-0' />
                          )}
                          <div className='min-w-0'>
                            <p className='font-bold text-slate-800 dark:text-slate-200'>
                              {ev.type === "cash_in" ? "Cash In" : "Cash Payout (Paid Out)"} · {ev.reason || "No note"}
                            </p>
                            <p className='text-[10px] text-slate-400'>
                              By {ev.staffName} · {format(new Date(ev.createdAt), "dd MMM, hh:mm a")}
                            </p>
                          </div>
                        </div>
                        <span className={cn("font-black shrink-0", ev.type === "cash_in" ? "text-emerald-600" : "text-amber-600")}>
                          {ev.type === "cash_in" ? "+" : "-"}
                          {currency} {Number(ev.amount).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Actions Footer */}
            <div className='p-5 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-dark-border flex gap-3'>
              {can("manage_inventory") && (
                <Button
                  onClick={() => setIsReturnModalOpen(true)}
                  className='flex-1 min-h-[48px] bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-black uppercase tracking-widest text-xs rounded-2xl gap-2 hover:bg-slate-800 dark:hover:bg-slate-100 transition-all cursor-pointer'
                >
                  <RotateCcw size={17} />
                  Initiate Return / Exchange
                </Button>
              )}
              <Button
                variant='outline'
                onClick={() => setIsReceiptOpen(true)}
                className='min-h-[48px] border-slate-200 dark:border-dark-border font-black uppercase tracking-widest text-xs rounded-2xl gap-2 px-7 cursor-pointer'
              >
                <FileText size={17} />
                Generate Invoice
              </Button>
            </div>
          </div>
        ) : (
          <div className='flex-1 flex flex-col items-center justify-center text-center p-12 opacity-40'>
            <div className='w-24 h-24 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-6'>
              <ShoppingBag size={48} />
            </div>
            <h3 className='text-2xl font-black text-slate-900 dark:text-white mb-2'>No Order Selected</h3>
            <p className='text-slate-500 max-w-sm'>Select a sale record from the left panel to view salesman, payment/bank breakdown, payouts, credit ledger, and returns.</p>
          </div>
        )}
      </div>

      {selectedOrderDetails && (
        <>
          <ReturnExchangeModal isOpen={isReturnModalOpen} onClose={() => setIsReturnModalOpen(false)} order={selectedOrderDetails} orderReturns={orderReturns} onComplete={handleReturnComplete} />
          <ReceiptModal isOpen={isReceiptOpen} onClose={() => setIsReceiptOpen(false)} order={selectedOrderDetails} />
        </>
      )}
      <ScannerModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} onScan={handleScanOrder} title='Scan Receipt QR' />
    </div>
  );
};
