import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { DateRangePicker } from "react-date-range";
import type { RangeKeyDict, Range } from "react-date-range";
import { Calendar as CalendarIcon, X, ChevronDown } from "lucide-react";
import { Button } from "../ui/Button";
import { format, subDays } from "date-fns";
import "react-date-range/dist/styles.css";
import "react-date-range/dist/theme/default.css";
import { cn } from "../../lib/utils";

interface DateRangeFilterProps {
  onRangeChange: (range: Range) => void;
}

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({ onRangeChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [state, setState] = useState<Range[]>([
    {
      startDate: subDays(new Date(), 7),
      endDate: new Date(),
      key: "selection",
    },
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const handleSelect = (ranges: RangeKeyDict) => {
    const selection = ranges.selection;
    setState([selection]);
    onRangeChange(selection);
  };

  return (
    <div className='relative'>
      <Button
        variant='outline'
        className='flex items-center gap-2.5 px-3.5 h-10 bg-white dark:bg-dark-surface border-slate-200 dark:border-dark-border rounded-xl shadow-sm hover:shadow-md transition-all cursor-pointer'
        onClick={() => setIsOpen(true)}
      >
        <CalendarIcon size={16} className='text-primary shrink-0' />
        <span className='font-bold text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap tabular-nums'>
          {format(state[0].startDate!, "MMM dd")} - {format(state[0].endDate!, "MMM dd, yyyy")}
        </span>
        <ChevronDown size={14} className={cn("text-slate-400 transition-transform shrink-0", isOpen && "rotate-180")} />
      </Button>

      {isOpen &&
        createPortal(
          <div
            className='fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs'
            onClick={() => setIsOpen(false)}
          >
            <div
              role='dialog'
              aria-modal='true'
              aria-label='Select date range'
              onClick={(e) => e.stopPropagation()}
              className='w-full max-w-[600px] max-h-[90vh] overflow-auto bg-white dark:bg-dark-surface rounded-2xl shadow-2xl border border-slate-200 dark:border-dark-border text-slate-900 dark:text-white'
            >
              <div className='flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-dark-border'>
                <div className='flex items-center gap-2'>
                  <CalendarIcon size={16} className='text-primary' />
                  <h3 className='text-sm font-bold font-display'>Select Date Range</h3>
                </div>
                <button
                  type='button'
                  aria-label='Close date picker'
                  onClick={() => setIsOpen(false)}
                  className='p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-slate-500 cursor-pointer'
                >
                  <X size={16} />
                </button>
              </div>

              <div className='p-3 flex justify-center overflow-x-auto'>
                <DateRangePicker
                  onChange={handleSelect}
                  moveRangeOnFirstSelection={false}
                  months={1}
                  ranges={state}
                  direction='horizontal'
                  rangeColors={["#2563eb"]}
                  className='rounded-xl overflow-hidden'
                />
              </div>

              <div className='flex justify-end px-5 py-3 border-t border-slate-100 dark:border-dark-border bg-slate-50/70 dark:bg-dark-bg/50'>
                <Button size='sm' className='min-h-[40px] px-6 cursor-pointer' onClick={() => setIsOpen(false)}>
                  Apply
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
