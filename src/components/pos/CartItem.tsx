import React, { useEffect, useRef, useState } from "react";
import { Minus, Plus, Trash2, Tag } from "lucide-react";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { useBusinessProfile } from "../../hooks/useBusinessProfile";
import { ProductImage } from "../ui/ProductImage";

interface CartItemProps {
  id: string;
  index?: number;
  productId?: string | null;
  isCustom?: boolean;
  image?: string;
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
  autoFocusQty?: boolean;
  onQtyEnter?: () => void;
}

export const CartItem: React.FC<CartItemProps> = ({
  isCustom,
  image,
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
  autoFocusQty = false,
  onQtyEnter,
}) => {
  const { businessDetails } = useThemeStore();
  const profile = useBusinessProfile();
  const currency = businessDetails.currency;
  const normalizedUnit = unit?.trim();
  const usesProfileUnit =
    !normalizedUnit ||
    normalizedUnit === "item" ||
    normalizedUnit === profile.stockUnit.singular ||
    normalizedUnit === profile.stockUnit.plural ||
    normalizedUnit === profile.stockUnit.abbr;
  const displayUnit = usesProfileUnit ? profile.stockUnitAbbr : normalizedUnit;
  const quantityStep = normalizedUnit === "suit" ? 1 : 1;

  const [showDiscountInput, setShowDiscountInput] = useState(false);
  const qtyInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocusQty && !isReturn && qtyInputRef.current) {
      qtyInputRef.current.focus();
      qtyInputRef.current.select();
    }
  }, [autoFocusQty, isReturn]);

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
        "p-3 rounded-2xl border transition-all duration-150 group",
        isReturn
          ? "bg-rose-50/50 dark:bg-rose-500/5 border-dashed border-rose-300 dark:border-rose-500/30"
          : autoFocusQty
            ? "bg-primary/5 dark:bg-primary/10 border-primary ring-2 ring-primary/40"
            : "bg-slate-50/70 dark:bg-dark-bg/50 border-slate-200/70 dark:border-dark-border hover:border-primary/40 hover:bg-white dark:hover:bg-dark-surface",
      )}
    >
      <div className='flex items-center gap-3'>
        {/* Product Thumbnail */}
        <ProductImage
          src={image}
          name={name}
          className='w-12 h-12 rounded-xl border border-slate-200/70 dark:border-dark-border shrink-0 text-xs'
        />

        {/* Content */}
        <div className='flex-1 min-w-0 space-y-1.5'>
          {/* Line 1: Name + Badges + Line Total */}
          <div className='flex items-start justify-between gap-2'>
            <div className='flex items-center gap-1.5 min-w-0'>
              <h5 title={name} className='font-semibold text-sm truncate text-slate-900 dark:text-white'>
                {name}
              </h5>
              {isCustom && (
                <span className='px-1.5 py-0.5 bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold uppercase rounded shrink-0'>
                  Custom
                </span>
              )}
              {isReturn && (
                <span className='px-1.5 py-0.5 bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-[9px] font-bold uppercase rounded shrink-0'>
                  Return
                </span>
              )}
              {priceType === "wholesale" && (
                <span className='px-1.5 py-0.5 bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[9px] font-bold uppercase rounded shrink-0'>
                  WS
                </span>
              )}
              {taxExempt && (
                <span className='px-1.5 py-0.5 bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[9px] font-bold uppercase rounded shrink-0'>
                  No Tax
                </span>
              )}
            </div>
            <span
              className={cn(
                "font-bold text-sm tabular-nums whitespace-nowrap shrink-0",
                isReturn ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white",
              )}
            >
              {isReturn ? "-" : ""}
              {currency} {total.toFixed(2)}
            </span>
          </div>

          {/* Line 2: Compact Price × Qty Stepper + Discount & Remove */}
          <div className='flex items-center justify-between gap-2'>
            <div className='flex items-center gap-1.5 min-w-0'>
              <div className='inline-flex items-center gap-1 bg-white dark:bg-dark-surface px-2 py-0.5 rounded-lg border border-slate-200/80 dark:border-dark-border'>
                <span className='text-[10px] font-semibold text-slate-400'>{currency}</span>
                <input
                  type='number'
                  step='0.01'
                  aria-label={`Unit price for ${name}`}
                  value={price}
                  onChange={(e) => handlePriceUpdate(e.target.value)}
                  disabled={isReturn}
                  className={cn(
                    "w-16 px-0 py-0 text-xs font-bold tabular-nums bg-transparent border-none focus:outline-none text-slate-700 dark:text-slate-200",
                    !isCustom && price < wholesalePrice && !isReturn && "text-rose-500",
                  )}
                />
              </div>

              {discountAmount > 0 && (
                <span className='text-[10px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap'>
                  -{currency} {discountAmount.toFixed(0)}
                </span>
              )}
            </div>

            <div className='flex items-center gap-1.5 shrink-0'>
              {isReturn ? (
                <span className='text-xs font-semibold tabular-nums text-slate-500'>
                  {quantity} {displayUnit}
                </span>
              ) : (
                <div className='inline-flex items-center bg-white dark:bg-dark-surface rounded-lg border border-slate-200/80 dark:border-dark-border px-1 py-0.5'>
                  <button
                    type='button'
                    aria-label='Decrease quantity'
                    onClick={() => onUpdateQty(quantity - quantityStep)}
                    className='w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                  >
                    <Minus size={12} strokeWidth={2.5} />
                  </button>
                  <input
                    ref={qtyInputRef}
                    type='number'
                    step='0.01'
                    aria-label={`Quantity for ${name}`}
                    value={quantity}
                    onChange={(e) => handleQtyUpdate(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.currentTarget.blur();
                        onQtyEnter?.();
                      }
                    }}
                    className='w-9 text-center text-xs font-bold tabular-nums bg-transparent border-none focus:outline-none text-primary'
                  />
                  <button
                    type='button'
                    aria-label='Increase quantity'
                    onClick={() => onUpdateQty(quantity + quantityStep)}
                    className='w-6 h-6 flex items-center justify-center rounded text-slate-500 hover:text-primary hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                  >
                    <Plus size={12} strokeWidth={2.5} />
                  </button>
                </div>
              )}

              {!isReturn && onUpdateDiscount && (
                <button
                  type='button'
                  onClick={() => setShowDiscountInput((v) => !v)}
                  aria-label='Item discount and tax'
                  title='Item discount / tax exempt'
                  className={cn(
                    "w-7 h-7 flex items-center justify-center rounded-lg transition-colors cursor-pointer",
                    discountAmount > 0 || showDiscountInput
                      ? "text-emerald-600 bg-emerald-500/10"
                      : "text-slate-400 hover:text-primary hover:bg-slate-200/60 dark:hover:bg-slate-800",
                  )}
                >
                  <Tag size={13} />
                </button>
              )}
              {!isReturn && (
                <button
                  type='button'
                  onClick={() => onUpdateQty(0)}
                  aria-label='Remove item'
                  className='w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer'
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Expandable item discount & tax exempt bar */}
      {!isReturn && showDiscountInput && onUpdateDiscount && (
        <div className='mt-2.5 pt-2.5 border-t border-slate-200/70 dark:border-dark-border flex items-center justify-between gap-2'>
          <div className='flex items-center gap-1.5'>
            <span className='text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300'>Off ({currency})</span>
            <input
              type='number'
              min='0'
              step='0.01'
              value={discountAmount || ""}
              placeholder='0.00'
              onChange={(e) => handleDiscountUpdate(e.target.value)}
              className='w-20 px-2 py-1 text-xs font-bold tabular-nums rounded-lg bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40'
            />
          </div>
          {onToggleTaxExempt && (
            <label className='flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none'>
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
    </div>
  );
};
