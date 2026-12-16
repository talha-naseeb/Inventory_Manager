import React, { useState } from "react";
import type { Product } from "../../types";
import { Card } from "../ui/Card";
import { Plus, Minus } from "lucide-react";
import { usePOSStore } from "../../store/usePOSStore";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { ProductImage } from "../ui/ProductImage";
import { ProductDetailModal } from "./ProductDetailModal";

interface ProductCardProps {
  product: Product;
  wholesaleMode?: boolean;
  showVariantsBadge?: boolean;
  onPickVariant?: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  wholesaleMode = false,
  showVariantsBadge = false,
  onPickVariant,
}) => {
  const { cart, addItem, updateQuantity } = usePOSStore();
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency;

  const hasVariants = showVariantsBadge && (product.variantCount || 0) > 0;
  const priceType: "retail" | "wholesale" = wholesaleMode ? "wholesale" : "retail";
  const itemId = `${product.id}-${priceType}`;
  const cartItem = cart.find((item) => item.id === itemId);
  const quantity = hasVariants
    ? cart.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.quantity, 0)
    : cartItem?.quantity || 0;
  const [showDetail, setShowDetail] = useState(false);
  const unitSize = product.meters_per_unit && product.meters_per_unit > 1 ? product.meters_per_unit : 1;
  const displayQuantity = quantity > 0 ? quantity / unitSize : 0;

  const handleIncrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasVariants && onPickVariant) {
      onPickVariant(product);
      return;
    }
    addItem(product, wholesaleMode);
  };

  const handleDecrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasVariants && onPickVariant) {
      onPickVariant(product);
      return;
    }
    if (quantity > 0) {
      updateQuantity(itemId, Math.max(0, quantity - unitSize));
    }
  };

  return (
    <>
    <Card
      onClick={() => {
        if (hasVariants && onPickVariant) {
          onPickVariant(product);
          return;
        }
        setShowDetail(true);
      }}
      className={cn(
        "group flex flex-col overflow-hidden transition-all duration-200 border-2 border-slate-200/70 dark:border-dark-border bg-white dark:bg-dark-surface shadow-md hover:shadow-xl hover:-translate-y-1 hover:border-primary/50 hover:shadow-primary/10 cursor-pointer p-5 h-[fit-content] gap-4 flex-[1_1_220px] min-w-[220px] max-w-[270px]",
        quantity > 0 && (wholesaleMode ? "border-amber-400 ring-2 ring-amber-200 dark:ring-amber-900/30 shadow-lg" : "border-primary/60 ring-2 ring-primary/25 shadow-lg shadow-primary/10"),
      )}
    >
      {/* Top Section: Image + Info */}
      <div className='flex gap-4'>
        {/* Product Image */}
        <ProductImage src={product.image} name={product.name} className='w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-xl border-2 border-slate-100 dark:border-dark-border shadow-md group-hover:shadow-lg transition-shadow' />

        {/* Product Info */}
        <div className='flex-1 min-w-0 flex flex-col justify-center'>
          <h4 title={product.name} className='font-bold text-sm text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug min-h-[2.6rem]'>{product.name}</h4>
          <p className='text-[11px] text-slate-400 dark:text-slate-500 line-clamp-2 leading-tight mt-1'>{product.description || "Fresh quality item."}</p>
          <div className='flex items-center gap-1.5 mt-1'>
            <span className='text-[8px] font-bold text-slate-300 dark:text-slate-600 uppercase tracking-widest'>{product.brand || "Standard"}</span>
            {hasVariants && (
              <span className='px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300'>
                {product.variantCount} sizes
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Section: Price Left, Controls Right */}
      <div className='flex items-center justify-between mt-auto pt-1'>
        {/* Price Left */}
        <div className='flex flex-col'>
          <div className={cn("flex items-baseline gap-0.5 rounded-lg px-2.5 py-1.5", wholesaleMode ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-primary/10 text-primary dark:text-white")}>
            <span className='text-[10px] font-black'>{currency}</span>
            <span className='text-base sm:text-lg font-black leading-none'>{(wholesaleMode ? product.wholesalePrice : product.price).toFixed(1)}</span>
          </div>
          {wholesaleMode && <span className='text-[8px] font-black uppercase text-amber-500 tracking-tighter'>Wholesale Tier</span>}
        </div>

        {/* Quantity Controls Right */}
        <div className='flex items-center bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-dark-border rounded-full p-0.5 shadow-inner'>
          <button
            onClick={handleDecrement}
            disabled={quantity === 0}
            className={cn(
              "w-7 h-7 flex items-center justify-center rounded-full transition-all",
              quantity > 0 ? "text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-dark-surface shadow-sm" : "text-slate-200 dark:text-slate-700 cursor-not-allowed",
            )}
          >
            <Minus size={14} strokeWidth={3} />
          </button>

          <span className={cn("w-6 text-center text-[10px] sm:text-xs font-black transition-all", quantity === 0 ? "text-slate-300 dark:text-slate-600" : "text-slate-900 dark:text-white")}>
            {displayQuantity}
          </span>

          <button
            onClick={handleIncrement}
            className={cn(
              "w-7 h-7 flex items-center justify-center text-white rounded-full shadow-md transition-all active:scale-90",
              wholesaleMode ? "bg-amber-500 hover:bg-amber-600 shadow-amber-500/20" : "bg-primary hover:bg-primary/90 shadow-primary/20",
            )}
          >
            <Plus size={14} strokeWidth={3} />
          </button>
        </div>
      </div>
    </Card>
    {showDetail && <ProductDetailModal product={product} wholesaleMode={wholesaleMode} onClose={() => setShowDetail(false)} />}
    </>
  );
};
