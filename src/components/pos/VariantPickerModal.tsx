import React, { useEffect } from "react";
import { X, Layers, Check } from "lucide-react";
import { motion } from "framer-motion";
import type { Product, ProductVariant } from "../../types";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { ProductImage } from "../ui/ProductImage";

interface VariantPickerModalProps {
  product: Product;
  variants: ProductVariant[];
  wholesaleMode?: boolean;
  onSelect: (variant: ProductVariant) => void;
  onClose: () => void;
}

export const VariantPickerModal: React.FC<VariantPickerModalProps> = ({
  product,
  variants,
  wholesaleMode = false,
  onSelect,
  onClose,
}) => {
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency;
  const tracksStock = product.track_stock !== 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className='fixed inset-0 z-[75] flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-sm'
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        onClick={(e) => e.stopPropagation()}
        role='dialog'
        aria-modal='true'
        aria-labelledby='variant-picker-title'
        className='w-full sm:max-w-xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border shadow-2xl overflow-hidden text-slate-900 dark:text-white'
      >
        <div className='flex items-center justify-between gap-4 p-5 border-b border-slate-100 dark:border-dark-border'>
          <div className='flex items-center gap-3 min-w-0'>
            <ProductImage src={product.image} name={product.name} className='w-12 h-12 rounded-xl shrink-0 border border-slate-200 dark:border-dark-border' />
            <div className='min-w-0'>
              <div className='flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-primary'>
                <Layers size={12} />
                <span>Choose Variant</span>
                {wholesaleMode && (
                  <span className='ml-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 px-2 py-0.5'>
                    Wholesale
                  </span>
                )}
              </div>
              <h3 id='variant-picker-title' className='text-base font-bold truncate'>
                {product.name}
              </h3>
            </div>
          </div>
          <button
            type='button'
            onClick={onClose}
            aria-label='Close variant picker'
            className='p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
          >
            <X size={18} />
          </button>
        </div>

        <div className='flex-1 overflow-y-auto p-5 grid grid-cols-1 sm:grid-cols-2 gap-3'>
          {variants.map((variant) => {
            const label = [variant.size, variant.color].filter(Boolean).join(" / ") || variant.sku || "Variant";
            const retailPrice = variant.price > 0 ? variant.price : product.price;
            const wholesalePrice = variant.wholesalePrice > 0 ? variant.wholesalePrice : product.wholesalePrice;
            const effectivePrice = wholesaleMode ? wholesalePrice : retailPrice;
            const outOfStock = tracksStock && variant.stock <= 0;

            return (
              <button
                key={variant.id}
                type='button'
                disabled={outOfStock}
                onClick={() => onSelect(variant)}
                className={cn(
                  "flex flex-col justify-between gap-2 p-3.5 rounded-2xl border-2 text-left transition-all",
                  outOfStock
                    ? "border-slate-100 dark:border-dark-border bg-slate-50/60 dark:bg-dark-bg/40 opacity-50 cursor-not-allowed"
                    : "border-slate-200 dark:border-dark-border bg-white dark:bg-dark-bg/60 hover:border-primary hover:shadow-md cursor-pointer active:scale-[0.98]",
                )}
              >
                <div className='flex items-start justify-between gap-2'>
                  <div className='min-w-0'>
                    <p className='font-bold text-sm truncate'>{label}</p>
                    {variant.sku && (
                      <p className='text-[11px] font-mono text-slate-400 truncate mt-0.5'>{variant.sku}</p>
                    )}
                  </div>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 tabular-nums",
                      outOfStock
                        ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400"
                        : variant.stock <= 3
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
                    )}
                  >
                    {tracksStock ? `${variant.stock} left` : "Made to order"}
                  </span>
                </div>

                <div className='flex items-center justify-between pt-1 border-t border-slate-100 dark:border-dark-border/60'>
                  <span className='text-sm font-black text-primary tabular-nums'>
                    {currency} {effectivePrice.toFixed(2)}
                  </span>
                  {!outOfStock && (
                    <span className='inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-300'>
                      <Check size={12} className='text-primary' /> Add
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
};
