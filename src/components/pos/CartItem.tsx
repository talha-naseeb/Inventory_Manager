import React, { useState } from "react";
import { Minus, Plus, Trash2, GripVertical, Eye, EyeOff, Tag } from "lucide-react";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { useBusinessProfile } from "../../hooks/useBusinessProfile";

interface CartItemProps {
  id: string;
  index?: number;
  productId?: string | null;
  isCustom?: boolean;
  name: string;
  price: number;
  wholesalePrice: number;
  quantity: number;
  discountAmount?: number;
  taxExempt?: boolean;
  total: number;
  priceType?: "retail" | "wholesale";
  unit?: string;
  isReturn?: boolean;
  onUpdateQty: (qty: number) => void;
  onUpdatePrice?: (newPrice: number) => void;
  onUpdateDiscount?: (discountAmount: number) => void;
  onToggleTaxExempt?: () => void;
}

export const CartItem: React.FC<CartItemProps> = ({
  index,
  isCustom,
  name,
  price,
  wholesalePrice,
  quantity,
  discountAmount = 0,
  taxExempt = false,
  total,
  priceType,
  unit,
  isReturn,
  onUpdateQty,
  onUpdatePrice,
  onUpdateDiscount,
  onToggleTaxExempt,
}) => {
  const { businessDetails } = useThemeStore();
  const profile = useBusinessProfile();
  const currency = businessDetails.currency;
  const normalizedUnit = unit?.trim();
  const usesProfileUnit =
    !normalizedUnit || normalizedUnit === "item" || normalizedUnit === profile.stockUnit.singular || normalizedUnit === profile.stockUnit.plural || normalizedUnit === profile.stockUnit.abbr;
  const displayUnit = usesProfileUnit ? profile.stockUnitAbbr : normalizedUnit;
  const quantityStep = normalizedUnit === "suit" ? 4 : 1;

  const [showPrice, setShowPrice] = useState(true);
  const [showDiscountInput, setShowDiscountInput] = useState(false);

  const handlePriceUpdate = (valStr: string) => {
    const val = parseFloat(valStr);
    if (!isNaN(val) && onUpdatePrice) {
      onUpdatePrice(val);
    }
  };

  const handleQtyUpdate = (valStr: string) => {
    const val = parseFloat(valStr);
    if (!isNaN(val)) {
      onUpdateQty(val);
    }
  };

  const handleDiscountUpdate = (valStr: string) => {
    const val = parseFloat(valStr);
    if (onUpdateDiscount) {
      onUpdateDiscount(isNaN(val) ? 0 : Math.max(0, val));
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-3 p-4 rounded-2xl transition-all duration-200 group border-2",
        isReturn
          ? "bg-rose-50/50 dark:bg-rose-500/5 border-dashed border-rose-300 dark:border-rose-500/30"
          : "bg-white dark:bg-dark-surface border-slate-200/70 dark:border-dark-border border-l-4 border-l-primary shadow-md hover:shadow-xl hover:-translate-y-0.5",
      )}
    >
      {/* Row 1: Header (Number + Name + Badges + Actions) */}
      <div className='flex items-center justify-between gap-2'>
        <div className='flex items-center gap-2 min-w-0'>
          {index != null && (
            <div className='flex items-center justify-center w-7 h-7 rounded-full bg-gradient-to-br from-primary to-primary/70 text-white text-xs font-black shrink-0 shadow-md shadow-primary/40 ring-2 ring-primary/25'>
              {index}
            </div>
          )}
          {!isReturn && (
            <div className='text-slate-300 group-hover:text-slate-400 cursor-grab active:cursor-grabbing'>
              <GripVertical size={14} />
            </div>
          )}
          <h5 title={name} className='font-bold text-sm truncate text-slate-900 dark:text-white'>{name}</h5>
          {isCustom && <span className='px-1.5 py-0.5 bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[9px] font-black uppercase rounded shrink-0'>Custom</span>}
          {isReturn && <span className='px-1.5 py-0.5 bg-rose-100 text-rose-600 text-[9px] font-black uppercase rounded shrink-0'>Return</span>}
          {priceType === "wholesale" && <span className='px-1.5 py-0.5 bg-amber-100 text-amber-600 text-[9px] font-black uppercase rounded shrink-0'>WS</span>}
          {taxExempt && <span className='px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-black uppercase rounded shrink-0'>No Tax</span>}
        </div>
        {!isReturn && (
          <div className='flex items-center gap-1 shrink-0'>
            {onUpdateDiscount && (
              <button
                type='button'
                onClick={() => setShowDiscountInput((v) => !v)}
                aria-label='Item discount and tax'
                title='Item discount / tax exempt'
                className={cn(
                  "p-1.5 rounded-lg transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-primary",
                  discountAmount > 0 || showDiscountInput ? "text-emerald-600 bg-emerald-500/10" : "text-slate-400 hover:text-primary",
                )}
              >
                <Tag size={14} />
              </button>
            )}
            <button
              type='button'
              onClick={() => onUpdateQty(0)}
              aria-label='Remove item'
              className='p-1.5 text-slate-300 hover:text-rose-500 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-rose-500 rounded-lg'
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Row 2: Controls (Price + Qty) */}
      <div className='flex items-center gap-4 bg-slate-50 dark:bg-dark-bg/50 p-2 rounded-xl border border-slate-100/50 dark:border-dark-border/50'>
        {/* Price Input Area */}
        <div className='flex items-center gap-1.5 flex-1'>
          {!showPrice ? (
            <div className='text-xs font-black tracking-[0.2em] text-slate-300 flex-1'>****</div>
          ) : (
            <div className='flex items-center gap-1 bg-white dark:bg-dark-surface px-2 py-1 rounded-lg shadow-sm border border-slate-100 dark:border-dark-border'>
              <span className='text-[10px] font-bold text-slate-400'>{currency}</span>
              <input
                type='number'
                step='0.01'
                value={price}
                onChange={(e) => handlePriceUpdate(e.target.value)}
                disabled={isReturn}
                className={cn(
                  "w-20 px-0 py-0 text-xs font-black tabular-nums bg-transparent border-none focus:ring-0 text-slate-700 dark:text-slate-300",
                  !isCustom && price < wholesalePrice && !isReturn && "text-rose-500",
                )}
              />
            </div>
          )}
          <button type='button' onClick={() => setShowPrice(!showPrice)} aria-label={showPrice ? "Hide price" : "Show price"} className='p-1 text-slate-300 hover:text-primary transition-all cursor-pointer'>
            {showPrice ? <Eye size={12} /> : <EyeOff size={12} />}
          </button>
        </div>

        <div className='text-slate-300 font-bold'>×</div>

        {/* Qty Controls Area */}
        <div className='flex items-center bg-white dark:bg-dark-surface rounded-lg px-2 py-1 shadow-sm border border-slate-100 dark:border-dark-border'>
          {isReturn ? (
            <span className='text-xs font-bold tabular-nums text-slate-500'>
              {quantity} {displayUnit}
            </span>
          ) : (
            <div className='flex items-center gap-1.5'>
              <button type='button' aria-label='Decrease quantity' onClick={() => onUpdateQty(quantity - quantityStep)} className='p-1 text-slate-400 hover:text-rose-500 cursor-pointer'>
                <Minus size={12} strokeWidth={3} />
              </button>
              <div className='flex items-center'>
                <input
                  type='number'
                  step='0.01'
                  value={quantity}
                  onChange={(e) => handleQtyUpdate(e.target.value)}
                  className='w-12 text-center text-xs font-black tabular-nums bg-transparent border-none focus:ring-0 p-0 text-primary'
                />
                <span className='text-[9px] font-black uppercase text-slate-400 ml-0.5'>{displayUnit}</span>
              </div>
              <button type='button' aria-label='Increase quantity' onClick={() => onUpdateQty(quantity + quantityStep)} className='p-1 text-slate-400 hover:text-primary cursor-pointer'>
                <Plus size={12} strokeWidth={3} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Optional Row: Line-item discount & tax exempt */}
      {!isReturn && showDiscountInput && onUpdateDiscount && (
        <div className='flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20'>
          <div className='flex items-center gap-1.5'>
            <span className='text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300'>Item Off ({currency})</span>
            <input
              type='number'
              min='0'
              step='0.01'
              value={discountAmount || ""}
              placeholder='0.00'
              onChange={(e) => handleDiscountUpdate(e.target.value)}
              className='w-20 px-2 py-1 text-xs font-bold tabular-nums rounded-lg bg-white dark:bg-dark-surface border border-emerald-200 dark:border-emerald-500/30 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40'
            />
          </div>
          {onToggleTaxExempt && (
            <label className='flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none'>
              <input
                type='checkbox'
                checked={taxExempt}
                onChange={onToggleTaxExempt}
                className='rounded border-slate-300 text-primary focus:ring-primary'
              />
              <span>Tax Exempt</span>
            </label>
          )}
        </div>
      )}

      {/* Row 3: Totals (Dedicated Line) */}
      <div className='flex items-center justify-between pt-2 border-t border-slate-50 dark:border-dark-border'>
        <div className='flex flex-col'>
          <span className='text-[9px] font-black uppercase text-slate-400 tracking-[0.15em]'>Item Price</span>
          <span className='text-[11px] font-bold tabular-nums text-slate-500'>{`${quantity}${displayUnit} × ${currency} ${price.toFixed(2)}`}</span>
          {discountAmount > 0 && (
            <span className='text-[10px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400'>
              - {currency} {discountAmount.toFixed(2)} item discount
            </span>
          )}
        </div>
        <div className='flex flex-col items-end'>
          <span className='text-[9px] font-black uppercase text-slate-400 tracking-[0.15em]'>Line Total</span>
          <span className={cn("font-black text-sm tabular-nums rounded-lg px-2.5 py-1", isReturn ? "text-rose-600 bg-rose-500/10" : "text-primary bg-primary/10")}>
            {isReturn ? "-" : ""}
            {currency} {total.toFixed(2)}
          </span>
        </div>
      </div>
    </div>
  );
};
