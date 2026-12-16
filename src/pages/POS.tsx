import React, { useState, useEffect, useRef } from "react";
import {
  Search,
  ShoppingCart,
  Trash2,
  User,
  Zap,
  ZapOff,
  ArrowRightLeft,
  X,
  UserCheck,
  ShoppingBag,
  PauseCircle,
  Play,
  PlusCircle,
  Wallet,
} from "lucide-react";
import { motion, Reorder } from "framer-motion";
import { ProductCard } from "../components/pos/ProductCard";
import { CartItem } from "../components/pos/CartItem";
import type { OrderItem, Product, ProductVariant, Shift } from "../types";
import { VariantPickerModal } from "../components/pos/VariantPickerModal";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { Card, CardHeader, CardTitle, CardContent } from "../components/ui/Card";
import { CheckoutModal } from "../components/pos/CheckoutModal";
import { ShiftModal } from "../components/pos/ShiftModal";
import { usePOSStore } from "../store/usePOSStore";
import { useThemeStore } from "../store/useThemeStore";
import { cn } from "../lib/utils";
import { ScannerModal } from "../components/ui/ScannerModal";
import { useBusinessProfile } from "../hooks/useBusinessProfile";
import { useBusinessMode } from "../hooks/useBusinessMode";
import { CAPABILITY_DEFS } from "../config/businessModes";
import { ModeIcon } from "../components/businessMode/ModeIcon";
import { dbService } from "../services/database";

export const POS: React.FC = () => {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedBrand, setSelectedBrand] = useState("All");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "price_asc" | "price_desc" | "stock_desc">("name");
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [wholesaleMode, setWholesaleMode] = useState(false);
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<"cash" | "card" | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [lastScannedItemId, setLastScannedItemId] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const scanBufferRef = useRef<{ code: string; lastTime: number }>({ code: "", lastTime: 0 });
  const scanNoticeTimerRef = useRef<number | null>(null);

  // Hold cart & Custom item popovers
  const [showHeldMenu, setShowHeldMenu] = useState(false);
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customQty, setCustomQty] = useState("1");

  // Shift state (optional with header badge)
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [variantModalData, setVariantModalData] = useState<{ product: Product; variants: ProductVariant[] } | null>(null);

  // Customer picker state
  const [customerResults, setCustomerResults] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [selectedCustomerName, setSelectedCustomerName] = useState("");
  const [manualName, setManualName] = useState("Cash Customer");
  const [saveAsCustomer, setSaveAsCustomer] = useState(false);
  const customerPickerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const {
    products,
    fetchProducts,
    allCategories,
    allBrands,
    fetchFilterChips,
    fetchTaxConfig,
    cart,
    heldCarts,
    addCustomItem,
    updateQuantity,
    updateItemPrice,
    updateItemDiscount,
    toggleItemTaxExempt,
    reorderCart,
    holdCurrentCart,
    resumeHeldCart,
    deleteHeldCart,
    clearCart,
    subtotal,
    tax,
    discount,
    total,
    discountType,
    discountValue,
    setDiscount,
    customerId,
    setCustomerId,
    storeCredit,
    returnExchangeData,
    exchangeDraft,
    getExchangeTotals,
    cancelExchangeDraft,
  } = usePOSStore();
  const { businessDetails } = useThemeStore();
  const profile = useBusinessProfile();
  const { mode, capabilities, hasCapability } = useBusinessMode();
  const showBrands = hasCapability("brands");
  const showBarcodeLabels = hasCapability("barcode_labels");
  const showVariants = hasCapability("variants");
  const capabilityLabels =
    capabilities.length > 0 ? capabilities.map((flag) => CAPABILITY_DEFS[flag].label).join(", ") : "standard retail";
  const currency = businessDetails.currency;
  const unitFor = (item: OrderItem) => {
    const normalizedUnit = item.unit?.trim();
    return !normalizedUnit || normalizedUnit === "item" || normalizedUnit === profile.stockUnit.singular || normalizedUnit === profile.stockUnit.plural || normalizedUnit === profile.stockUnit.abbr
      ? profile.stockUnitAbbr
      : normalizedUnit;
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchProducts(search, selectedCategory);
    }, search ? 150 : 0);
    return () => window.clearTimeout(timer);
  }, [search, selectedCategory, fetchProducts]);

  useEffect(() => {
    fetchFilterChips();
    fetchTaxConfig();
    dbService.getActiveShift().then((sh) => setActiveShift(sh || null)).catch(() => setActiveShift(null));
  }, [fetchFilterChips, fetchTaxConfig]);

  useEffect(() => {
    if (!showBrands && selectedBrand !== "All") {
      setSelectedBrand("All");
    }
  }, [showBrands, selectedBrand]);

  // Counter keyboard shortcuts: F2 search, F4 hold cart, F8 checkout
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isCheckoutOpen || isShiftModalOpen || isScannerOpen || showCustomModal) return;
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "F4" && cart.length > 0) {
        e.preventDefault();
        holdCurrentCart();
      } else if (e.key === "F8" && cart.length > 0) {
        e.preventDefault();
        setIsCheckoutOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cart.length, holdCurrentCart, isCheckoutOpen, isShiftModalOpen, isScannerOpen, showCustomModal]);

  // Search customers as user types (single input drives both name + search)
  useEffect(() => {
    if (!manualName.trim() || manualName.trim().toLowerCase() === "cash customer") {
      setCustomerResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const results = await dbService.searchCustomers(manualName);
        setCustomerResults(results.slice(0, 6).map((customer) => ({ id: customer.id, name: customer.name, phone: customer.phone || null })));
      } catch {
        setCustomerResults([]);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [manualName]);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (customerPickerRef.current && !customerPickerRef.current.contains(e.target as Node)) {
        setShowCustomerDropdown(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const selectCustomer = (c: { id: string; name: string; phone: string | null }) => {
    setCustomerId(c.id, c.name);
    setSelectedCustomerName(c.name);
    setManualName(c.name);
    setSaveAsCustomer(false);
    setCustomerResults([]);
    setShowCustomerDropdown(false);
  };

  const clearCustomer = () => {
    setCustomerId(null, "Cash Customer");
    setSelectedCustomerName("");
    setManualName("Cash Customer");
    setSaveAsCustomer(false);
    setCustomerResults([]);
  };

  const handleAddCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const price = parseFloat(customPrice);
    const qty = parseFloat(customQty || "1");
    if (!customName.trim() || !Number.isFinite(price) || price < 0 || !Number.isFinite(qty) || qty <= 0) return;
    addCustomItem(customName.trim(), price, qty);
    setCustomName("");
    setCustomPrice("");
    setCustomQty("1");
    setShowCustomModal(false);
  };

  const categoryChips = ["All", ...(allCategories.length > 0 ? allCategories : [...new Set(products.map((p) => p.category).filter(Boolean))])];
  const brandOptions = allBrands.length > 0 ? allBrands : [...new Set(products.map((p) => p.brand).filter(Boolean))];
  const visibleProducts = [...products]
    .filter((p) => (selectedBrand === "All" ? true : p.brand === selectedBrand))
    .filter((p) => (!inStockOnly ? true : p.track_stock === 0 || Number(p.stock || 0) > 0))
    .sort((a, b) => {
      if (sortBy === "price_asc") return (wholesaleMode ? a.wholesalePrice : a.price) - (wholesaleMode ? b.wholesalePrice : b.price);
      if (sortBy === "price_desc") return (wholesaleMode ? b.wholesalePrice : b.price) - (wholesaleMode ? a.wholesalePrice : a.price);
      if (sortBy === "stock_desc") return Number(b.stock || 0) - Number(a.stock || 0);
      return a.name.localeCompare(b.name);
    });
  const hasActiveFilters = selectedCategory !== "All" || selectedBrand !== "All" || inStockOnly || sortBy !== "name" || Boolean(search.trim());
  const exchangeTotals = getExchangeTotals();

  const handleOpenCheckout = (method: "cash" | "card" | null = null) => {
    if (!customerId && manualName.trim() && manualName.trim().toLowerCase() !== "cash customer" && saveAsCustomer) {
      dbService.createCustomer({ name: manualName.trim(), phone: "", email: "", address: "" }).then((newId) => {
        setCustomerId(String(newId), manualName.trim());
        setSelectedCustomerName(manualName.trim());
        setSaveAsCustomer(false);
        setInitialPaymentMethod(method);
        setIsCheckoutOpen(true);
      });
      return;
    }
    if (!customerId && manualName.trim()) {
      setCustomerId(null, manualName.trim());
    }
    setInitialPaymentMethod(method);
    setIsCheckoutOpen(true);
  };

  const showScanNotice = (type: "ok" | "error", text: string) => {
    setScanNotice({ type, text });
    if (scanNoticeTimerRef.current) window.clearTimeout(scanNoticeTimerRef.current);
    scanNoticeTimerRef.current = window.setTimeout(() => setScanNotice(null), 3200);
  };

  const handleScan = async (rawInput: string, silentIfMissing = false): Promise<boolean> => {
    const trimmed = rawInput.trim();
    if (!trimmed) return false;
    // Support optional quantity multiplier prefix: e.g. "3*GUL-001" or "3xGUL-001"
    const multMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*[*xX]\s*(.+)$/);
    const scanQty = multMatch ? Math.max(1, parseFloat(multMatch[1])) : 1;
    const sku = (multMatch ? multMatch[2] : trimmed).trim();
    const skuLower = sku.toLowerCase();

    try {
      let product = products.find((p) => (p.sku || "").toLowerCase() === skuLower);
      let matchedVariant: ProductVariant | null = null;
      if (!product) {
        const p = await dbService.getProductBySku(sku);
        if (p) {
          product = {
            id: p.id,
            name: p.name,
            sku: p.sku,
            price: p.price,
            wholesalePrice: p.wholesale_price,
            costPrice: p.cost_price,
            stock: p.stock,
            image: p.image,
            unit: p.unit || "item",
            track_stock: p.track_stock,
          };
          if (p.matchedVariant) {
            matchedVariant = {
              id: p.matchedVariant.id,
              productId: p.matchedVariant.product_id,
              size: p.matchedVariant.size,
              color: p.matchedVariant.color,
              sku: p.matchedVariant.sku,
              price: p.matchedVariant.price,
              wholesalePrice: p.matchedVariant.wholesale_price,
              costPrice: p.matchedVariant.cost_price,
              stock: p.matchedVariant.stock,
            };
          }
        }
      }

      if (!product) {
        if (!silentIfMissing) showScanNotice("error", `Barcode "${sku}" not found in inventory`);
        return false;
      }

      const store = usePOSStore.getState();
      const matchCartLine = (c: { productId?: string | null; variantId?: string | null; isCustom?: boolean }) =>
        c.productId === product!.id && !c.isCustom && (matchedVariant ? c.variantId === matchedVariant.id : !c.variantId);
      const existingBefore = store.cart.find(matchCartLine);
      store.addItem(product, wholesaleMode, matchedVariant);
      const updatedItem = usePOSStore.getState().cart.find(matchCartLine);
      if (updatedItem) {
        if (scanQty > 1) {
          const targetQty = existingBefore ? existingBefore.quantity + scanQty : scanQty;
          usePOSStore.getState().updateQuantity(updatedItem.id, targetQty);
        }
        setLastScannedItemId(null);
        requestAnimationFrame(() => setLastScannedItemId(updatedItem.id));
      }
      const scannedLabel = matchedVariant
        ? `${product.name} (${[matchedVariant.size, matchedVariant.color].filter(Boolean).join(" / ") || matchedVariant.sku})`
        : product.name;
      showScanNotice("ok", `Scanned: ${scannedLabel} — type qty & press Enter`);
      return true;
    } catch (error) {
      console.error("Scan error:", error);
      if (!silentIfMissing) showScanNotice("error", `Failed to scan "${sku}"`);
      return false;
    }
  };

  // Always-on USB / Bluetooth hardware barcode gun listener (keyboard wedge)
  useEffect(() => {
    const onHardwareScan = (e: KeyboardEvent) => {
      if (isCheckoutOpen || isShiftModalOpen || isScannerOpen || showCustomModal) return;
      const target = e.target as HTMLElement | null;
      const isEditable = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (isEditable) return;

      const now = Date.now();
      if (e.key === "Enter") {
        const code = scanBufferRef.current.code;
        scanBufferRef.current = { code: "", lastTime: 0 };
        if (code.length >= 3) {
          e.preventDefault();
          void handleScan(code);
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const gap = now - scanBufferRef.current.lastTime;
        scanBufferRef.current = {
          code: gap > 80 ? e.key : scanBufferRef.current.code + e.key,
          lastTime: now,
        };
      }
    };
    window.addEventListener("keydown", onHardwareScan);
    return () => window.removeEventListener("keydown", onHardwareScan);
  });

  // Subscribe to wireless scans coming from connected mobile phone over Shop Wi-Fi
  useEffect(() => {
    const unsubscribe = window.electronAPI?.scanner?.onPhoneScan?.(({ sku, qty }) => {
      const input = qty > 1 ? `${qty}*${sku}` : sku;
      void handleScan(input);
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  });

  return (
    <div className='flex flex-col lg:flex-row h-full gap-4 lg:gap-6 max-w-400 mx-auto overflow-hidden text-slate-900 dark:text-white'>
      {/* Product Grid Section */}
      <div className='flex-1 flex flex-col min-w-0 min-h-0 h-[45vh] lg:h-full'>
        <div className='mb-3 flex flex-col sm:flex-row gap-2.5 items-center'>
          <div className='relative flex-1 w-full'>
            <Search className='absolute left-4 top-1/2 -translate-y-1/2 text-slate-400' size={18} />
            <Input
              ref={searchInputRef}
              placeholder='Search or scan barcode... (F2)'
              className='pl-11 h-12'
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === "Enter" && search.trim()) {
                  const matched = await handleScan(search.trim(), true);
                  if (matched) {
                    e.preventDefault();
                    setSearch("");
                  }
                }
              }}
            />
          </div>
          <div className='flex gap-2 w-full sm:w-auto items-center'>
            <Button
              variant='outline'
              size='icon'
              className={cn("h-12 w-12 rounded-xl transition-all cursor-pointer", wholesaleMode ? "bg-amber-500 text-white border-amber-600 shadow-lg shadow-amber-500/20" : "")}
              onClick={() => setWholesaleMode(!wholesaleMode)}
              title={wholesaleMode ? "Switch to Retail" : "Switch to Wholesale"}
              aria-label={wholesaleMode ? "Switch to Retail pricing" : "Switch to Wholesale pricing"}
            >
              {wholesaleMode ? <Zap size={20} /> : <ZapOff size={20} />}
            </Button>
            {showBarcodeLabels && (
              <Button
                variant='outline'
                size='icon'
                className='h-12 w-12 rounded-xl bg-white dark:bg-dark-surface border-slate-200 dark:border-dark-border text-primary shadow-sm hover:shadow-md transition-all cursor-pointer'
                onClick={() => setIsScannerOpen(true)}
                title='Scan Barcode / QR'
                aria-label='Scan Barcode or QR Code'
              >
                <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' className='lucide lucide-qr-code'>
                  <rect width='5' height='5' x='3' y='3' rx='1' />
                  <rect width='5' height='5' x='16' y='3' rx='1' />
                  <rect width='5' height='5' x='3' y='16' rx='1' />
                  <path d='M21 16h-3a2 2 0 0 0-2 2v3' />
                  <path d='M21 21v.01' />
                  <path d='M12 7v3' />
                  <path d='M7 12h3' />
                  <path d='M12 12h.01' />
                  <path d='M16 7h3' />
                  <path d='M21 12h.01' />
                  <path d='M12 16v.01' />
                  <path d='M16 12h.01' />
                  <path d='M21 7v.01' />
                  <path d='M17 21h.01' />
                  <path d='M12 21h.01' />
                </svg>
              </Button>
            )}
            <Button
              variant='outline'
              className='h-12 px-3 rounded-xl gap-1.5 bg-white dark:bg-dark-surface border-slate-200 dark:border-dark-border text-slate-700 dark:text-slate-200 hover:border-primary/60 hover:text-primary cursor-pointer'
              onClick={() => setShowCustomModal(true)}
              title='Quick Custom Amount Sale'
            >
              <PlusCircle size={17} />
              <span className='hidden xl:inline text-xs font-bold'>Custom</span>
            </Button>
            <button
              type='button'
              onClick={() => setIsShiftModalOpen(true)}
              className={cn(
                "h-12 px-3 rounded-xl border flex items-center gap-2 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-primary",
                activeShift
                  ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300",
              )}
              title={activeShift ? "Manage active cash drawer shift" : "No shift open — click to open shift"}
            >
              <Wallet size={15} />
              <span>{activeShift ? "Shift Open" : "Open Shift"}</span>
            </button>
            <div
              className='hidden 2xl:flex h-12 items-center gap-2 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface px-3 shadow-sm'
              title={`Business mode: ${mode.label} — ${capabilityLabels}`}
            >
              <ModeIcon name={mode.icon} size={16} className='text-primary' />
              <span className='text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap'>{mode.label}</span>
            </div>
          </div>
        </div>

        {scanNotice && (
          <div
            className={cn(
              "mb-2 px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center justify-between",
              scanNotice.type === "ok"
                ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                : "bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300",
            )}
          >
            <span>{scanNotice.text}</span>
            <button type='button' onClick={() => setScanNotice(null)} className='opacity-70 hover:opacity-100 cursor-pointer ml-2'>
              <X size={14} />
            </button>
          </div>
        )}

        <div className='flex flex-wrap items-center gap-2 pb-2.5'>
          <div className='flex gap-2 overflow-x-auto scrollbar-hide flex-1 min-w-0 py-0.5'>
            {categoryChips.map((chip) => (
              <button
                key={chip}
                type='button'
                onClick={() => setSelectedCategory(chip || "All")}
                className={cn(
                  "px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap border cursor-pointer",
                  selectedCategory === chip
                    ? "bg-gradient-to-br from-primary to-primary/75 text-white border-primary shadow-md shadow-primary/25"
                    : "bg-white dark:bg-dark-surface text-slate-600 dark:text-slate-300 border-slate-200 dark:border-dark-border hover:border-primary/60 hover:text-primary",
                )}
              >
                {chip}
              </button>
            ))}
          </div>
          <div className='flex items-center gap-2 shrink-0'>
            {showBrands && brandOptions.length > 0 && (
              <select
                aria-label='Filter by brand'
                value={selectedBrand}
                onChange={(e) => setSelectedBrand(e.target.value)}
                className='h-9 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer'
              >
                <option value='All'>All Brands</option>
                {brandOptions.map((b) => (
                  <option key={b} value={b as string}>
                    {b}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label='Sort products'
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className='h-9 px-3 rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer'
            >
              <option value='name'>Sort: A–Z</option>
              <option value='price_asc'>Price: Low–High</option>
              <option value='price_desc'>Price: High–Low</option>
              <option value='stock_desc'>Stock: High–Low</option>
            </select>
            <button
              type='button'
              onClick={() => setInStockOnly((v) => !v)}
              className={cn(
                "h-9 px-3 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors cursor-pointer",
                inStockOnly
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                  : "bg-white dark:bg-dark-surface border-slate-200 dark:border-dark-border text-slate-600 dark:text-slate-300",
              )}
            >
              In Stock
            </button>
            {hasActiveFilters && (
              <button
                type='button'
                onClick={() => {
                  setSearch("");
                  setSelectedCategory("All");
                  setSelectedBrand("All");
                  setInStockOnly(false);
                  setSortBy("name");
                }}
                className='h-9 px-2.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer'
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className='flex-1 overflow-y-auto pr-2 flex flex-wrap align-content-start content-start gap-4 pb-8 scrollbar-hide'>
          {visibleProducts.length === 0 ? (
            <div className='w-full py-16 text-center text-slate-400 text-sm'>No matching suits found. Try clearing filters.</div>
          ) : (
            visibleProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                wholesaleMode={wholesaleMode}
                showVariantsBadge={showVariants}
                onPickVariant={async (target) => {
                  try {
                    const rows = await dbService.getProductVariants(target.id);
                    if (!rows || rows.length === 0) {
                      usePOSStore.getState().addItem(target, wholesaleMode);
                      return;
                    }
                    setVariantModalData({
                      product: target,
                      variants: rows.map((v) => ({
                        id: v.id,
                        productId: v.product_id,
                        size: v.size,
                        color: v.color,
                        sku: v.sku,
                        price: v.price,
                        wholesalePrice: v.wholesale_price,
                        costPrice: v.cost_price,
                        stock: v.stock,
                      })),
                    });
                  } catch {
                    usePOSStore.getState().addItem(target, wholesaleMode);
                  }
                }}
              />
            ))
          )}
        </div>
      </div>

      {/* Cart Sidebar Section */}
      <div className='w-full lg:w-112.5 xl:w-137.5 flex flex-col h-[55vh] lg:h-full shrink-0 border-t lg:border-l border-slate-100 dark:border-dark-border lg:pl-6'>
        <Card className='flex-1 flex flex-col overflow-hidden border-none shadow-xl dark:shadow-none bg-white dark:bg-dark-surface'>
          <CardHeader className='relative flex flex-row items-center justify-between py-3 px-4 border-b border-slate-50 dark:border-dark-border'>
            <div className='flex items-center gap-2'>
              <ShoppingCart size={18} className='text-primary' />
              <CardTitle className='text-base'>Current Order</CardTitle>
              <div className='bg-primary text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-md shadow-primary/25 tabular-nums'>
                {cart.length} {cart.length === 1 ? "item" : "items"}
              </div>
            </div>
            <div className='flex items-center gap-1.5'>
              {cart.length > 0 && (
                <button
                  type='button'
                  onClick={() => holdCurrentCart()}
                  title='Park / Hold Cart (F4)'
                  className='inline-flex items-center gap-1 px-2.5 h-9 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors cursor-pointer'
                >
                  <PauseCircle size={15} />
                  <span>Hold</span>
                </button>
              )}
              {heldCarts.length > 0 && (
                <button
                  type='button'
                  onClick={() => setShowHeldMenu((v) => !v)}
                  className='inline-flex items-center gap-1 px-2.5 h-9 rounded-lg text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 transition-colors cursor-pointer tabular-nums'
                >
                  <Play size={13} />
                  <span>Held ({heldCarts.length})</span>
                </button>
              )}
              <Button variant='ghost' size='icon' onClick={clearCart} disabled={cart.length === 0} aria-label='Clear cart' className='h-9 w-9 text-slate-400 hover:text-danger cursor-pointer'>
                <Trash2 size={16} />
              </Button>
            </div>

            {showHeldMenu && heldCarts.length > 0 && (
              <div className='absolute right-4 top-14 w-72 bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border rounded-xl shadow-2xl z-40 p-2 space-y-1.5'>
                <div className='flex items-center justify-between px-2 py-1'>
                  <span className='text-[10px] font-black uppercase tracking-wider text-slate-400'>Held Carts</span>
                  <button type='button' onClick={() => setShowHeldMenu(false)} className='text-slate-400 hover:text-slate-600 cursor-pointer'>
                    <X size={14} />
                  </button>
                </div>
                {heldCarts.map((hc) => (
                  <div key={hc.id} className='flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-dark-bg/60'>
                    <div className='min-w-0'>
                      <p className='text-xs font-bold truncate text-slate-900 dark:text-white'>{hc.note}</p>
                      <p className='text-[10px] text-slate-400 tabular-nums'>
                        {hc.items.length} items · {currency} {hc.total.toFixed(2)}
                      </p>
                    </div>
                    <div className='flex items-center gap-1 shrink-0'>
                      <button
                        type='button'
                        onClick={() => {
                          resumeHeldCart(hc.id);
                          setShowHeldMenu(false);
                        }}
                        className='px-2.5 py-1 rounded-md bg-primary text-white text-[11px] font-bold hover:bg-primary/90 cursor-pointer'
                      >
                        Resume
                      </button>
                      <button
                        type='button'
                        aria-label='Discard held cart'
                        onClick={() => deleteHeldCart(hc.id)}
                        className='p-1 text-slate-400 hover:text-rose-500 cursor-pointer'
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardHeader>

          {exchangeDraft && (
            <div className='mx-4 mt-4 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-3 animate-in slide-in-from-top-2'>
              <div className='flex items-center justify-between gap-3'>
                <div className='flex items-center gap-3'>
                  <div className='p-2 bg-amber-500 text-white rounded-lg'>
                    <ArrowRightLeft size={16} />
                  </div>
                  <div>
                    <p className='text-[10px] font-black uppercase text-amber-600 tracking-wider'>Exchange Active</p>
                    <p className='text-xs font-bold text-amber-700'>Original Order #{exchangeDraft.originalOrderId.slice(0, 8)}</p>
                  </div>
                </div>
                <Button variant='ghost' size='sm' onClick={cancelExchangeDraft} className='text-amber-700 hover:bg-amber-500/20 cursor-pointer'>
                  Cancel
                </Button>
              </div>

              <div className='grid grid-cols-2 gap-2 text-xs tabular-nums'>
                <div className='font-bold text-slate-600 dark:text-slate-300'>
                  Credit: {currency} {exchangeTotals.returnCredit.toFixed(2)}
                </div>
                <div className='font-bold text-slate-600 dark:text-slate-300'>
                  New Total: {currency} {exchangeTotals.newItemsTotal.toFixed(2)}
                </div>
                <div className='font-bold text-emerald-600'>
                  Amount Due: {currency} {exchangeTotals.amountDue.toFixed(2)}
                </div>
                <div className='font-bold text-amber-600'>
                  Remaining: {currency} {exchangeTotals.remainingBalance.toFixed(2)}
                </div>
              </div>
              <div className='space-y-1 border-t border-amber-500/10 pt-2'>
                {exchangeDraft.returnedItems.map((item) => (
                  <div key={item.id} className='flex justify-between text-[11px] font-semibold text-amber-700'>
                    <span className='truncate'>{item.name}</span>
                    <span>{`${item.quantity}${unitFor(item)} x ${currency} ${item.price.toFixed(2)}`}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <CardContent className='flex-1 overflow-y-auto p-4 space-y-1 scrollbar-hide'>
            {cart.length === 0 ? (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className='h-full flex flex-col items-center justify-center text-slate-400 space-y-4 py-12'>
                <div className='w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-200 dark:text-slate-700'>
                  <ShoppingCart size={32} />
                </div>
                <p className='font-medium text-sm text-center'>Your cart is empty.</p>
              </motion.div>
            ) : (
              <Reorder.Group axis='y' values={cart} onReorder={reorderCart} className='space-y-1 text-slate-900 dark:text-white'>
                {returnExchangeData &&
                  returnExchangeData.map((item: OrderItem) => (
                    <div key={`ret-${item.id}`} className='mb-1 text-slate-900 dark:text-white'>
                      <CartItem {...item} wholesalePrice={0} isReturn onUpdateQty={() => {}} />
                    </div>
                  ))}
                {cart.map((item, i) => (
                  <Reorder.Item key={item.id} value={item} className='cursor-grab active:cursor-grabbing text-slate-900 dark:text-white'>
                    <CartItem
                      {...item}
                      image={item.image || products.find((p) => p.id === item.productId)?.image}
                      index={i + 1}
                      wholesalePrice={item.wholesalePrice}
                      onUpdateQty={(qty) => updateQuantity(item.id, qty)}
                      onUpdatePrice={(newPrice) => updateItemPrice(item.id, newPrice)}
                      onUpdateDiscount={(amt) => updateItemDiscount(item.id, amt)}
                      onToggleTaxExempt={() => toggleItemTaxExempt(item.id)}
                      autoFocusQty={lastScannedItemId === item.id}
                      onQtyEnter={() => setLastScannedItemId(null)}
                    />
                  </Reorder.Item>
                ))}
              </Reorder.Group>
            )}
          </CardContent>

          {/* Pricing Summary */}
          <div className='p-4 lg:p-5 bg-slate-50/50 dark:bg-dark-bg/50 border-t border-slate-100 dark:border-dark-border space-y-4'>
            <div className='space-y-3'>
              {/* Customer Section */}
              <div ref={customerPickerRef} className='relative space-y-2'>
                {customerId ? (
                  <div className='flex items-center gap-2 px-3 py-2 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-xl'>
                    <UserCheck size={14} className='text-emerald-600 shrink-0' />
                    <span className='flex-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400 truncate'>{selectedCustomerName}</span>
                    <button type='button' aria-label='Clear customer' onClick={clearCustomer} className='text-emerald-500 hover:text-emerald-700 transition-colors cursor-pointer'>
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <div className='space-y-2'>
                    <div className='relative'>
                      <User className='absolute left-3 top-1/2 -translate-y-1/2 text-slate-400' size={14} />
                      <input
                        type='text'
                        value={manualName}
                        onChange={(e) => {
                          setManualName(e.target.value);
                          setShowCustomerDropdown(true);
                          setSaveAsCustomer(false);
                        }}
                        onFocus={(e) => {
                          e.target.select();
                          setShowCustomerDropdown(true);
                        }}
                        placeholder='Cash Customer'
                        className='w-full pl-9 pr-3 py-2 h-10 text-xs rounded-xl border border-slate-200 dark:border-dark-border bg-white dark:bg-dark-surface text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/40'
                      />
                    </div>

                    {manualName.trim() && manualName.trim().toLowerCase() !== "cash customer" && (
                      <label className='flex items-center gap-2 cursor-pointer select-none group'>
                        <div
                          onClick={() => setSaveAsCustomer((v) => !v)}
                          className={`w-4 h-4 rounded border-2 flex items-center justify-center transition-all ${
                            saveAsCustomer ? "bg-primary border-primary" : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                          }`}
                        >
                          {saveAsCustomer && (
                            <svg width='9' height='7' viewBox='0 0 9 7' fill='none'>
                              <path d='M1 3.5L3.5 6L8 1' stroke='white' strokeWidth='1.5' strokeLinecap='round' strokeLinejoin='round' />
                            </svg>
                          )}
                        </div>
                        <span className='text-xs text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300 transition-colors'>Save as new customer</span>
                      </label>
                    )}
                  </div>
                )}

                {showCustomerDropdown && customerResults.length > 0 && !customerId && (
                  <div className='absolute top-10 left-0 right-0 mt-1 bg-white dark:bg-dark-surface border border-slate-200 dark:border-dark-border rounded-xl shadow-xl z-50 overflow-hidden'>
                    {customerResults.map((c) => (
                      <button
                        key={c.id}
                        type='button'
                        onMouseDown={() => selectCustomer(c)}
                        className='w-full flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-left cursor-pointer'
                      >
                        <div className='w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0'>{c.name[0].toUpperCase()}</div>
                        <div>
                          <p className='text-sm font-semibold text-slate-900 dark:text-white'>{c.name}</p>
                          {c.phone && <p className='text-xs text-slate-400'>{c.phone}</p>}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className='flex justify-between items-center text-slate-500'>
                <span className='text-xs font-bold uppercase'>Subtotal</span>
                <span className='font-bold text-sm tabular-nums'>
                  {currency} {subtotal.toFixed(2)}
                </span>
              </div>
              <div className='flex justify-between items-center text-slate-500'>
                <span className='text-xs font-bold uppercase'>Discount</span>
                <span className='font-bold text-sm text-danger tabular-nums'>
                  - {currency} {discount.toFixed(2)}
                </span>
              </div>
              {tax > 0 && (
                <div className='flex justify-between items-center text-slate-500'>
                  <span className='text-xs font-bold uppercase'>Tax</span>
                  <span className='font-bold text-sm tabular-nums'>
                    {currency} {tax.toFixed(2)}
                  </span>
                </div>
              )}

              <div className='flex items-center gap-3 bg-white dark:bg-dark-surface p-2 rounded-xl border border-slate-200 dark:border-dark-border'>
                <div className='flex bg-slate-100 dark:bg-dark-bg rounded-lg p-0.5'>
                  <button
                    type='button'
                    onClick={() => setDiscount(discountValue, "fixed")}
                    className={cn(
                      "w-7 h-7 flex items-center justify-center text-[10px] font-bold rounded-md transition-all cursor-pointer",
                      discountType === "fixed" ? "bg-white dark:bg-dark-surface text-primary shadow-sm" : "text-slate-400",
                    )}
                  >
                    {currency}
                  </button>
                  <button
                    type='button'
                    onClick={() => setDiscount(discountValue, "percent")}
                    className={cn(
                      "w-7 h-7 flex items-center justify-center text-[10px] font-bold rounded-md transition-all cursor-pointer",
                      discountType === "percent" ? "bg-white dark:bg-dark-surface text-primary shadow-sm" : "text-slate-400",
                    )}
                  >
                    %
                  </button>
                </div>
                <Input
                  type='number'
                  className='h-8 text-right font-bold tabular-nums border-none bg-transparent focus-visible:ring-0 px-0'
                  placeholder='Cart Discount'
                  min={0}
                  value={discountValue || ""}
                  onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)), discountType)}
                />
              </div>

              <div className='pt-3 border-t border-slate-200 dark:border-dark-border flex justify-between items-center'>
                <span className='font-bold text-sm uppercase tracking-tight'>Payable</span>
                <div className='text-right'>
                  <span className='block text-xl font-black text-primary font-display leading-none tabular-nums'>
                    {currency} {total.toFixed(2)}
                  </span>
                  <div className='flex flex-col items-end gap-1 mt-1'>
                    {discount > 0 && (
                      <span className='text-[10px] text-emerald-500 font-bold uppercase tracking-widest leading-none tabular-nums'>
                        - Saved {currency} {discount.toFixed(2)}
                      </span>
                    )}
                    {storeCredit > 0 && (
                      <span className='text-[10px] text-amber-500 font-bold uppercase tracking-widest leading-none tabular-nums'>
                        - Credit {currency} {storeCredit.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <Button className='w-full min-h-[48px] gap-2 bg-primary hover:bg-primary/90 text-white shadow-lg shadow-primary/20 cursor-pointer' disabled={cart.length === 0} onClick={() => handleOpenCheckout(null)}>
              <ShoppingBag size={18} />
              <span className='font-bold uppercase tracking-widest text-xs'>Proceed to Checkout (F8)</span>
            </Button>
          </div>
        </Card>
      </div>

      {/* Quick Custom Amount Modal */}
      {showCustomModal && (
        <div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm'>
          <form
            onSubmit={handleAddCustomSubmit}
            className='bg-white dark:bg-dark-surface w-full max-w-sm rounded-2xl p-6 shadow-2xl border border-slate-200 dark:border-dark-border space-y-4'
          >
            <div className='flex items-center justify-between'>
              <h3 className='text-base font-bold font-display'>Quick Custom Item</h3>
              <button type='button' onClick={() => setShowCustomModal(false)} className='p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'>
                <X size={18} />
              </button>
            </div>
            <div className='space-y-3'>
              <Input placeholder='Item description (e.g. Tailoring / Delivery)' value={customName} onChange={(e) => setCustomName(e.target.value)} required autoFocus />
              <div className='grid grid-cols-2 gap-2.5'>
                <Input type='number' min='0' step='0.01' placeholder={`Price (${currency})`} value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} required />
                <Input type='number' min='0.01' step='0.01' placeholder='Qty' value={customQty} onChange={(e) => setCustomQty(e.target.value)} required />
              </div>
            </div>
            <div className='flex justify-end gap-2 pt-1'>
              <Button type='button' variant='outline' className='min-h-[44px] cursor-pointer' onClick={() => setShowCustomModal(false)}>
                Cancel
              </Button>
              <Button type='submit' className='min-h-[44px] cursor-pointer'>
                Add to Cart
              </Button>
            </div>
          </form>
        </div>
      )}

      <CheckoutModal isOpen={isCheckoutOpen} onClose={() => setIsCheckoutOpen(false)} onSuccess={() => setIsCheckoutOpen(false)} initialPaymentMethod={initialPaymentMethod} />
      <ShiftModal isOpen={isShiftModalOpen} onClose={() => setIsShiftModalOpen(false)} activeShift={activeShift} onShiftChanged={setActiveShift} />
      <ScannerModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} onScan={handleScan} title='Scan Product SKU' />
      {variantModalData && (
        <VariantPickerModal
          product={variantModalData.product}
          variants={variantModalData.variants}
          wholesaleMode={wholesaleMode}
          onSelect={(variant) => {
            usePOSStore.getState().addItem(variantModalData.product, wholesaleMode, variant);
            setVariantModalData(null);
          }}
          onClose={() => setVariantModalData(null)}
        />
      )}
    </div>
  );
};
