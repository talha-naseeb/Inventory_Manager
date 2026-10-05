import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { X, Plus, Minus, ShoppingCart } from "lucide-react";
import type { Product } from "../../types";
import { usePOSStore } from "../../store/usePOSStore";
import { useThemeStore } from "../../store/useThemeStore";
import { cn } from "../../lib/utils";
import { ProductImage } from "../ui/ProductImage";

interface ProductDetailModalProps {
  product: Product;
  wholesaleMode?: boolean;
  onClose: () => void;
}

// Descriptions use " | " to separate sections; a "Label: value" section
// renders as a build-detail row, anything else as an intro paragraph.
function parseDescription(desc?: string) {
  const intro: string[] = [];
  const specs: { label: string; value: string }[] = [];
  if (!desc) return { intro, specs };
  for (const raw of desc.split("|")) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^([A-Za-z][A-Za-z '\-\/]{1,28}):\s*(.+)$/);
    if (m) specs.push({ label: m[1].trim(), value: m[2].trim() });
    else intro.push(part);
  }
  return { intro, specs };
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({ product, wholesaleMode = false, onClose }) => {
  const { addItem } = usePOSStore();
  const { businessDetails } = useThemeStore();
  const currency = businessDetails.currency;
  const [qty, setQty] = useState(1);
  const { intro, specs } = parseDescription(product.description);
  const price = wholesaleMode ? product.wholesalePrice : product.price;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleAdd = () => {
    for (let i = 0; i < qty; i++) addItem(product, wholesaleMode);
    onClose();
  };

  return (
    <motion.div
      className='fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-sm'
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 40, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 40, scale: 0.97 }}
        transition={{ type: "spring", damping: 28, stiffness: 320 }}
        onClick={(e) => e.stopPropagation()}
        className='relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-dark-surface shadow-2xl'
      >
        <div className='relative h-60 shrink-0'>
          <ProductImage src={product.image} name={product.name} className='w-full h-full object-cover' />
          <div className='absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent pointer-events-none' />
          <button
            onClick={onClose}
            className='absolute top-4 right-4 w-9 h-9 flex items-center justify-center rounded-full bg-black/40 text-white backdrop-blur hover:bg-black/60 transition-colors'
          >
            <X size={18} />
          </button>
          <div className='absolute bottom-4 left-5 right-5'>
            {product.category && (
              <span className='inline-block px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-widest bg-primary text-white shadow-lg shadow-primary/30 mb-2'>
                {product.category}
              </span>
            )}
            <h2 className='text-2xl font-black text-white drop-shadow-lg'>{product.name}</h2>
            <p className='text-xs font-bold text-white/70 uppercase tracking-widest mt-1'>
              {product.brand || "Salato"} · {product.sku}
            </p>
          </div>
        </div>

        <div className='p-5 sm:p-6 flex flex-col gap-5'>
          {intro.map((p, i) => (
            <p key={i} className='text-sm leading-relaxed text-slate-600 dark:text-slate-300'>
              {p}
            </p>
          ))}

          {specs.length > 0 && (
            <div className='rounded-2xl border border-slate-200/70 dark:border-dark-border overflow-hidden'>
              <div className='px-4 py-2.5 bg-slate-50 dark:bg-dark-bg/60 text-[11px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400'>
                Build details
              </div>
              {specs.map((s, i) => (
                <div key={i} className={cn("flex gap-3 px-4 py-2.5 text-sm", i % 2 === 1 && "bg-slate-50/70 dark:bg-dark-bg/30")}>
                  <span className='w-24 shrink-0 text-[11px] font-black uppercase tracking-wider text-primary pt-0.5'>{s.label}</span>
                  <span className='text-slate-700 dark:text-slate-200 leading-snug'>{s.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className='flex items-center gap-3 pt-1'>
            <div className='flex flex-col'>
              <span className='text-[10px] font-black uppercase tracking-widest text-slate-400'>Price</span>
              <span className='text-xl font-black text-slate-900 dark:text-white'>
                {currency} {price.toFixed(1)}
              </span>
            </div>
            <div className='flex items-center gap-2 ml-auto bg-slate-100 dark:bg-dark-bg rounded-full p-1'>
              <button
                onClick={() => setQty(Math.max(1, qty - 1))}
                className='w-8 h-8 flex items-center justify-center rounded-full bg-white dark:bg-dark-surface shadow-sm text-slate-600 dark:text-slate-300 hover:text-primary transition-colors'
              >
                <Minus size={14} strokeWidth={3} />
              </button>
              <span className='w-8 text-center font-black text-slate-900 dark:text-white'>{qty}</span>
              <button
                onClick={() => setQty(Math.min(99, qty + 1))}
                className='w-8 h-8 flex items-center justify-center rounded-full bg-white dark:bg-dark-surface shadow-sm text-slate-600 dark:text-slate-300 hover:text-primary transition-colors'
              >
                <Plus size={14} strokeWidth={3} />
              </button>
            </div>
          </div>

          <button
            onClick={handleAdd}
            className='w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-gradient-to-br from-primary to-primary/75 text-white font-black text-sm shadow-lg shadow-primary/30 hover:shadow-xl hover:shadow-primary/40 active:scale-[0.98] transition-all'
          >
            <ShoppingCart size={16} strokeWidth={2.5} />
            Add to Order · {currency} {(price * qty).toFixed(1)}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
