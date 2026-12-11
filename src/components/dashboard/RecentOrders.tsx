import React, { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Order } from "../../types";
import { cn } from "../../lib/utils";
import { dbService } from "../../services/database";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/Card";
import { Button } from "../ui/Button";
import { TableRowsSkeleton } from "../ui/Skeleton";

interface RecentOrdersProps {
  currency: string;
}

const PAGE_SIZE = 7;

function formatStatusLabel(status: string) {
  return String(status || "unknown")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getStatusBadgeClass(status: string) {
  const s = String(status || "").toLowerCase();
  if (s === "completed") {
    return "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40";
  }
  if (s.includes("partial")) {
    return "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40";
  }
  if (s.includes("return") || s.includes("refund")) {
    return "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40";
  }
  if (s.includes("exchange")) {
    return "bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/40";
  }
  if (s === "pending") {
    return "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40";
  }
  return "bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600";
}

export const RecentOrders: React.FC<RecentOrdersProps> = ({ currency }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);

  useEffect(() => {
    const loadOrders = async () => {
      try {
        const data = await dbService.getRecentOrders(100);
        setOrders(data);
      } catch (error) {
        console.error("Failed to load recent orders", error);
      } finally {
        setLoading(false);
      }
    };
    loadOrders();
  }, []);

  const totalPages = Math.max(1, Math.ceil(orders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedOrders = orders.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  return (
    <Card className='h-[460px] flex flex-col'>
      <CardHeader className='shrink-0 pb-2 flex flex-row items-center justify-between'>
        <CardTitle>Recent Orders</CardTitle>
        <span className='text-xs font-semibold text-slate-400'>{orders.length} total</span>
      </CardHeader>
      <CardContent className='flex-1 flex flex-col min-h-0 pt-0'>
        <div className='overflow-auto relative flex-1'>
          <table className='w-full text-left bg-white dark:bg-dark-surface'>
            <thead className='sticky top-0 z-10 bg-white dark:bg-dark-surface'>
              <tr className='border-b border-slate-100 dark:border-dark-border text-slate-500 text-xs font-semibold uppercase tracking-wider'>
                <th className='pb-3 pt-2 pr-3 bg-white dark:bg-dark-surface'>Order ID</th>
                <th className='pb-3 pt-2 pr-3 bg-white dark:bg-dark-surface'>Customer</th>
                <th className='pb-3 pt-2 pr-3 bg-white dark:bg-dark-surface'>Total</th>
                <th className='pb-3 pt-2 pr-3 bg-white dark:bg-dark-surface'>Status</th>
                <th className='pb-3 pt-2 bg-white dark:bg-dark-surface'>Date & Time</th>
              </tr>
            </thead>
            <tbody className='divide-y divide-slate-100 dark:divide-dark-border'>
              {loading && orders.length === 0 ? (
                <TableRowsSkeleton rows={PAGE_SIZE} cols={5} />
              ) : (
                pagedOrders.map((order) => (
                  <tr key={order.id} className='group hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors'>
                    <td className='py-3 pr-3 text-xs font-mono font-bold text-slate-900 dark:text-white select-all whitespace-nowrap'>
                      #{order.id}
                    </td>
                    <td className='py-3 pr-3 text-sm text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap'>
                      {order.customerName || "Walk-in"}
                    </td>
                    <td className='py-3 pr-3 text-sm font-bold tabular-nums whitespace-nowrap'>
                      {currency} {order.total.toFixed(2)}
                    </td>
                    <td className='py-3 pr-3 whitespace-nowrap'>
                      <span
                        className={cn(
                          "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border",
                          getStatusBadgeClass(order.status),
                        )}
                      >
                        {formatStatusLabel(order.status)}
                      </span>
                    </td>
                    <td className='py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap'>
                      {new Date(order.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))
              )}
              {!loading && orders.length === 0 && (
                <tr>
                  <td colSpan={5} className='py-8 text-center text-slate-500'>
                    No recent orders.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className='flex items-center justify-between mt-2 pt-2.5 border-t border-slate-100 dark:border-dark-border shrink-0'>
          <span className='text-xs font-medium text-slate-500 dark:text-slate-400'>
            Page {safePage + 1} of {totalPages}
          </span>
          <div className='flex items-center gap-1'>
            <Button
              variant='ghost'
              size='icon'
              className='h-7 w-7 cursor-pointer'
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              aria-label='Previous orders page'
            >
              <ChevronLeft size={15} />
            </Button>
            <Button
              variant='ghost'
              size='icon'
              className='h-7 w-7 cursor-pointer'
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              aria-label='Next orders page'
            >
              <ChevronRight size={15} />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
