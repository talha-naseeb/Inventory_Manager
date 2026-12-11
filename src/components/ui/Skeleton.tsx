import React from "react";
import { cn } from "../../lib/utils";

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn("animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-800/80", className)} />
);

export const TableRowsSkeleton: React.FC<{ rows?: number; cols?: number }> = ({ rows = 6, cols = 5 }) => (
  <>
    {Array.from({ length: rows }).map((_, r) => (
      <tr key={r} className='border-b border-slate-100 dark:border-dark-border'>
        {Array.from({ length: cols }).map((__, c) => (
          <td key={c} className='py-3.5 pr-3'>
            <Skeleton className={cn("h-4", c === 0 ? "w-28" : c === cols - 1 ? "w-20" : "w-24")} />
          </td>
        ))}
      </tr>
    ))}
  </>
);

export const ListSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className='space-y-3 pt-1'>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className='flex items-center gap-3 p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40'>
        <Skeleton className='w-8 h-8 rounded-full shrink-0' />
        <div className='flex-1 space-y-1.5'>
          <Skeleton className='h-3.5 w-3/5' />
          <Skeleton className='h-3 w-2/5' />
        </div>
        <Skeleton className='h-4 w-16 shrink-0' />
      </div>
    ))}
  </div>
);

export const StatsSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className='grid grid-cols-2 md:grid-cols-4 gap-4'>
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className='bg-white dark:bg-dark-surface rounded-2xl border border-slate-200 dark:border-dark-border p-5 space-y-3'>
        <Skeleton className='w-10 h-10 rounded-xl' />
        <Skeleton className='h-3.5 w-24' />
        <Skeleton className='h-7 w-32' />
      </div>
    ))}
  </div>
);
