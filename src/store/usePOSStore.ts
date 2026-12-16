import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Product, ProductVariant, OrderItem, OrderPayment, HeldCart, ExchangeDraft, ExchangeTotals, ExchangeBalanceOutcome } from "../types";
import { dbService } from "../services/database";

export interface CartItem extends OrderItem {
  id: string; // unique cart item id (e.g., productId-priceType or custom-<uuid>)
  unit?: string;
  image?: string;
  wholesalePrice: number;
  discountAmount?: number;
  taxExempt?: boolean;
  isCustom?: boolean;
}

interface POSState {
  products: Product[];
  cart: CartItem[];
  heldCarts: HeldCart[];
  fetchProducts: (query?: string, category?: string, brand?: string) => Promise<void>;
  allCategories: string[];
  allBrands: string[];
  fetchFilterChips: () => Promise<void>;
  fetchTaxConfig: () => Promise<void>;
  defaultTaxRate: number;
  addItem: (product: Product, isWholesale?: boolean, variant?: ProductVariant | null) => void;
  addCustomItem: (name: string, price: number, quantity?: number) => void;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  updateItemPrice: (id: string, newPrice: number) => void;
  updateItemDiscount: (id: string, discountAmount: number) => void;
  toggleItemTaxExempt: (id: string) => void;
  reorderCart: (newCart: CartItem[]) => void;
  holdCurrentCart: (note?: string) => void;
  resumeHeldCart: (id: string) => void;
  deleteHeldCart: (id: string) => void;
  clearCart: () => void;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  isTaxEnabled: boolean;
  discountType: "fixed" | "percent";
  discountValue: number;
  customerName: string;
  customerId: string | null;
  storeCredit: number;
  returnExchangeData: OrderItem[] | null;
  exchangeDraft: ExchangeDraft | null;
  setTaxEnabled: (enabled: boolean) => void;
  setDiscount: (value: number, type: "fixed" | "percent") => void;
  setCustomerName: (name: string) => void;
  setCustomerId: (id: string | null, name: string) => void;
  setStoreCredit: (amount: number, returnedItems?: OrderItem[]) => void;
  startExchangeDraft: (draft: ExchangeDraft) => void;
  cancelExchangeDraft: () => void;
  getExchangeTotals: () => ExchangeTotals;
  completeOrder: (
    paymentMethod: string,
    options?: { balanceOutcome?: ExchangeBalanceOutcome; payments?: OrderPayment[]; overridePin?: string },
  ) => Promise<string>;
}

const lineTotal = (price: number, quantity: number, discountAmount = 0) =>
  Math.max(0, Math.round((price * quantity - Math.max(0, discountAmount)) * 100) / 100);

export const usePOSStore = create<POSState>()(
  persist(
    (set, get) => {
      const calculateTotals = (
        cart: CartItem[],
        isTaxEnabled: boolean,
        defaultTaxRate: number,
        discountValue: number,
        discountType: "fixed" | "percent",
        storeCredit: number,
      ) => {
        const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const itemDiscounts = cart.reduce((sum, item) => sum + Math.min(item.price * item.quantity, Math.max(0, item.discountAmount || 0)), 0);
        const netAfterItemDiscounts = Math.max(0, subtotal - itemDiscounts);

        const cartDiscount =
          discountType === "percent"
            ? netAfterItemDiscounts * (Math.min(100, Math.max(0, discountValue)) / 100)
            : Math.min(netAfterItemDiscounts, Math.max(0, discountValue));

        const discount = itemDiscounts + cartDiscount;
        const subtotalAfterDiscount = Math.max(0, subtotal - discount);

        let tax = 0;
        if (isTaxEnabled && defaultTaxRate > 0 && netAfterItemDiscounts > 0) {
          for (const item of cart) {
            if (item.taxExempt) continue;
            const gross = item.price * item.quantity;
            const itemDisc = Math.min(gross, Math.max(0, item.discountAmount || 0));
            const lineNet = Math.max(0, gross - itemDisc);
            const cartShare = cartDiscount * (lineNet / netAfterItemDiscounts);
            const taxable = Math.max(0, lineNet - cartShare);
            tax += taxable * (defaultTaxRate / 100);
          }
          tax = Math.round(tax * 100) / 100;
        }

        const total = Math.max(0, Math.round((subtotalAfterDiscount + tax - storeCredit) * 100) / 100);
        return {
          subtotal: Math.round(subtotal * 100) / 100,
          tax,
          discount: Math.round(discount * 100) / 100,
          total,
        };
      };

      const recompute = (overrides?: Partial<Pick<POSState, "cart" | "isTaxEnabled" | "defaultTaxRate" | "discountValue" | "discountType" | "storeCredit">>) => {
        const s = get();
        const cart = overrides?.cart ?? s.cart;
        const isTaxEnabled = overrides?.isTaxEnabled ?? s.isTaxEnabled;
        const defaultTaxRate = overrides?.defaultTaxRate ?? s.defaultTaxRate;
        const discountValue = overrides?.discountValue ?? s.discountValue;
        const discountType = overrides?.discountType ?? s.discountType;
        const storeCredit = overrides?.storeCredit ?? s.storeCredit;
        return calculateTotals(cart, isTaxEnabled, defaultTaxRate, discountValue, discountType, storeCredit);
      };

      return {
        products: [],
        cart: [],
        heldCarts: [],
        subtotal: 0,
        tax: 0,
        discount: 0,
        total: 0,
        isTaxEnabled: false,
        defaultTaxRate: 0,
        discountType: "fixed",
        discountValue: 0,
        customerName: "Cash Customer",
        customerId: null,
        storeCredit: 0,
        returnExchangeData: null,
        exchangeDraft: null,
        allCategories: [],
        allBrands: [],

        fetchTaxConfig: async () => {
          try {
            const cfg = await dbService.getTaxConfig();
            const isTaxEnabled = Boolean(cfg?.taxEnabled);
            const defaultTaxRate = Number(cfg?.defaultTaxRate || 0);
            set({
              isTaxEnabled,
              defaultTaxRate,
              ...recompute({ isTaxEnabled, defaultTaxRate }),
            });
          } catch {
            // Non-fatal: keep existing local tax state.
          }
        },

        fetchFilterChips: async () => {
          try {
            const res = await dbService.getFilterChips();
            set({
              allCategories: Array.isArray(res?.categories) ? res.categories : [],
              allBrands: Array.isArray(res?.brands) ? res.brands : [],
            });
          } catch {
            // Non-fatal: chips fall back to per-product derivation in POS.
          }
        },

        fetchProducts: async (search = "", category = "All", brand = "All") => {
          try {
            const res = await dbService.searchProducts(search, category, brand);

            set({
              products: res.map((p: any) => ({
                id: p.id,
                name: p.name,
                sku: p.sku,
                price: p.price,
                wholesalePrice: p.wholesale_price,
                costPrice: p.cost_price,
                stock: p.stock,
                brand: p.brand,
                category: p.category,
                image: p.image,
                description: p.description,
                unit: p.unit || "item",
                meters_per_unit: p.meters_per_unit,
                track_stock: p.track_stock,
                variantCount: Number(p.variant_count || 0),
              })),
            });
          } catch (error) {
            console.error("Failed to fetch products:", error);
          }
        },

        setCustomerName: (name: string) => set({ customerName: name }),

        setCustomerId: (id: string | null, name: string) => set({ customerId: id, customerName: name }),

        setStoreCredit: (amount: number, returnedItems?: OrderItem[]) => {
          set({
            storeCredit: amount,
            returnExchangeData: returnedItems || null,
            ...recompute({ storeCredit: amount }),
          });
        },

        startExchangeDraft: (draft) => {
          set({
            exchangeDraft: draft,
            storeCredit: draft.returnCredit,
            returnExchangeData: draft.returnedItems,
            customerId: draft.customerId || null,
            customerName: draft.customerName || "Cash Customer",
            ...recompute({ storeCredit: draft.returnCredit }),
          });
        },

        cancelExchangeDraft: () => {
          set({
            exchangeDraft: null,
            storeCredit: 0,
            returnExchangeData: null,
            ...recompute({ storeCredit: 0 }),
          });
        },

        getExchangeTotals: () => {
          const { exchangeDraft, subtotal, discount, tax } = get();
          const returnCredit = exchangeDraft?.returnCredit || 0;
          const newItemsTotal = Math.max(0, subtotal - discount + tax);
          return {
            returnCredit,
            newItemsTotal,
            amountDue: Math.max(0, newItemsTotal - returnCredit),
            remainingBalance: Math.max(0, returnCredit - newItemsTotal),
          };
        },

        completeOrder: async (paymentMethod: string, options?: { balanceOutcome?: ExchangeBalanceOutcome; payments?: OrderPayment[]; overridePin?: string }) => {
          const { cart, customerName, customerId, storeCredit, exchangeDraft, discountType, discountValue, isTaxEnabled } = get();
          const orderId = crypto.randomUUID();

          if (exchangeDraft) {
            const totals = get().getExchangeTotals();
            const result = await dbService.finalizeExchange({
              requestId: crypto.randomUUID(),
              returnId: crypto.randomUUID(),
              replacementOrderId: orderId,
              originalOrderId: exchangeDraft.originalOrderId,
              returnedItems: exchangeDraft.returnedItems,
              replacementItems: cart,
              paymentMethod,
              balanceOutcome: options?.balanceOutcome || (totals.amountDue > 0 ? "extra_paid" : "none"),
              discountType,
              discountValue,
              taxEnabled: isTaxEnabled,
              ...(options?.overridePin ? { overridePin: options.overridePin } : {}),
            });
            if (!result?.success) throw new Error(result?.error || "Exchange finalization failed");
            get().clearCart();
            set({ exchangeDraft: null, storeCredit: 0, returnExchangeData: null });
            return orderId;
          }

          const orderData: Record<string, unknown> = {
            requestId: crypto.randomUUID(),
            orderId,
            customerId,
            customerName,
            paymentMethod,
            discountType,
            discountValue,
            taxEnabled: isTaxEnabled,
            storeCreditUsed: storeCredit,
            items: cart,
            ...(options?.payments && options.payments.length > 0 ? { payments: options.payments } : {}),
            ...(options?.overridePin ? { overridePin: options.overridePin } : {}),
          };

          await dbService.createOrder(orderData);

          get().clearCart();
          set({ storeCredit: 0, returnExchangeData: null });

          return orderId;
        },

        setTaxEnabled: (enabled: boolean) => {
          set({ isTaxEnabled: enabled, ...recompute({ isTaxEnabled: enabled }) });
        },

        setDiscount: (value: number, type: "fixed" | "percent") => {
          const clampedValue = Math.max(0, value);
          set({ discountValue: clampedValue, discountType: type, ...recompute({ discountValue: clampedValue, discountType: type }) });
        },

        addItem: (product: Product, isWholesale = false, variant: ProductVariant | null = null) => {
          const { cart } = get();
          const priceType: "retail" | "wholesale" = isWholesale ? "wholesale" : "retail";
          const variantLabel = variant
            ? [variant.size, variant.color].filter(Boolean).join(" / ") || variant.sku || "Variant"
            : null;
          const retailPrice = variant && variant.price > 0 ? variant.price : product.price;
          const wholesalePrice = variant && variant.wholesalePrice > 0 ? variant.wholesalePrice : product.wholesalePrice;
          const priceToUse = isWholesale ? wholesalePrice : retailPrice;
          const itemId = variant ? `${product.id}-${variant.id}-${priceType}` : `${product.id}-${priceType}`;
          const displayName = variantLabel ? `${product.name} (${variantLabel})` : product.name;

          const existingItem = cart.find((item) => item.id === itemId);
          const defaultQty = product.meters_per_unit && product.meters_per_unit > 1 ? product.meters_per_unit : 1;

          let newCart: CartItem[];
          if (existingItem) {
            const nextQty = existingItem.quantity + defaultQty;
            newCart = cart.map((item) =>
              item.id === itemId ? { ...item, quantity: nextQty, total: lineTotal(item.price, nextQty, item.discountAmount) } : item,
            );
          } else {
            newCart = [
              ...cart,
              {
                id: itemId,
                productId: product.id,
                variantId: variant?.id ?? null,
                variantLabel,
                isCustom: false,
                name: displayName,
                quantity: defaultQty,
                price: priceToUse,
                discountAmount: 0,
                taxExempt: false,
                total: lineTotal(priceToUse, defaultQty, 0),
                priceType,
                unit: product.unit || "item",
                image: product.image,
                wholesalePrice,
              },
            ];
          }

          set({ cart: newCart, ...recompute({ cart: newCart }) });
        },

        addCustomItem: (name: string, price: number, quantity = 1) => {
          const trimmed = name.trim();
          if (!trimmed || !Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity <= 0) return;
          const { cart } = get();
          const newItem: CartItem = {
            id: `custom-${crypto.randomUUID()}`,
            productId: null,
            isCustom: true,
            name: trimmed,
            price,
            quantity,
            discountAmount: 0,
            taxExempt: false,
            total: lineTotal(price, quantity, 0),
            priceType: "retail",
            unit: "item",
            wholesalePrice: 0,
          };
          const newCart = [...cart, newItem];
          set({ cart: newCart, ...recompute({ cart: newCart }) });
        },

        removeItem: (id: string) => {
          const newCart = get().cart.filter((item) => item.id !== id);
          set({ cart: newCart, ...recompute({ cart: newCart }) });
        },

        updateQuantity: (id: string, quantity: number) => {
          if (quantity <= 0) {
            get().removeItem(id);
            return;
          }
          const newCart = get().cart.map((item) =>
            item.id === id ? { ...item, quantity, total: lineTotal(item.price, quantity, item.discountAmount) } : item,
          );
          set({ cart: newCart, ...recompute({ cart: newCart }) });
        },

        updateItemPrice: (id: string, newPrice: number) => {
          const safePrice = Math.max(0, newPrice);
          const updatedCart = get().cart.map((item) =>
            item.id === id ? { ...item, price: safePrice, total: lineTotal(safePrice, item.quantity, item.discountAmount) } : item,
          );
          set({ cart: updatedCart, ...recompute({ cart: updatedCart }) });
        },

        updateItemDiscount: (id: string, discountAmount: number) => {
          const updatedCart = get().cart.map((item) => {
            if (item.id !== id) return item;
            const clamped = Math.min(item.price * item.quantity, Math.max(0, discountAmount));
            return { ...item, discountAmount: clamped, total: lineTotal(item.price, item.quantity, clamped) };
          });
          set({ cart: updatedCart, ...recompute({ cart: updatedCart }) });
        },

        toggleItemTaxExempt: (id: string) => {
          const updatedCart = get().cart.map((item) =>
            item.id === id ? { ...item, taxExempt: !item.taxExempt } : item,
          );
          set({ cart: updatedCart, ...recompute({ cart: updatedCart }) });
        },

        reorderCart: (newCart: CartItem[]) => {
          set({ cart: newCart });
        },

        holdCurrentCart: (note = "") => {
          const { cart, heldCarts, customerId, customerName, discountType, discountValue, isTaxEnabled, total } = get();
          if (cart.length === 0) return;
          const entry: HeldCart = {
            id: crypto.randomUUID(),
            note: note.trim() || customerName || `Cart #${heldCarts.length + 1}`,
            createdAt: new Date().toISOString(),
            customerId,
            customerName,
            discountType,
            discountValue,
            isTaxEnabled,
            items: cart.map((item) => ({ ...item })),
            total,
          };
          set({
            heldCarts: [entry, ...heldCarts],
            cart: [],
            subtotal: 0,
            tax: 0,
            discount: 0,
            discountValue: 0,
            discountType: "fixed",
            total: 0,
            customerId: null,
            customerName: "Cash Customer",
            storeCredit: 0,
            returnExchangeData: null,
            exchangeDraft: null,
          });
        },

        resumeHeldCart: (id: string) => {
          const { heldCarts, cart } = get();
          const target = heldCarts.find((h) => h.id === id);
          if (!target) return;
          // Auto-park current active cart so resuming never discards live items
          let remainingHeld = heldCarts.filter((h) => h.id !== id);
          if (cart.length > 0) {
            const { customerId, customerName, discountType, discountValue, isTaxEnabled, total } = get();
            remainingHeld = [
              {
                id: crypto.randomUUID(),
                note: customerName || "Auto-held cart",
                createdAt: new Date().toISOString(),
                customerId,
                customerName,
                discountType,
                discountValue,
                isTaxEnabled,
                items: cart.map((item) => ({ ...item })),
                total,
              },
              ...remainingHeld,
            ];
          }
          const restoredCart: CartItem[] = target.items.map((item) => ({
            ...item,
            wholesalePrice: item.wholesalePrice ?? 0,
          }));
          set({
            heldCarts: remainingHeld,
            cart: restoredCart,
            customerId: target.customerId,
            customerName: target.customerName,
            discountType: target.discountType,
            discountValue: target.discountValue,
            isTaxEnabled: target.isTaxEnabled,
            storeCredit: 0,
            returnExchangeData: null,
            exchangeDraft: null,
            ...recompute({
              cart: restoredCart,
              discountType: target.discountType,
              discountValue: target.discountValue,
              isTaxEnabled: target.isTaxEnabled,
              storeCredit: 0,
            }),
          });
        },

        deleteHeldCart: (id: string) => {
          set({ heldCarts: get().heldCarts.filter((h) => h.id !== id) });
        },

        clearCart: () =>
          set({
            cart: [],
            subtotal: 0,
            tax: 0,
            discount: 0,
            discountValue: 0,
            discountType: "fixed",
            total: 0,
            customerId: null,
            customerName: "Cash Customer",
            storeCredit: 0,
            returnExchangeData: null,
            exchangeDraft: null,
          }),
      };
    },
    {
      name: "pos-cart-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        cart: state.cart,
        heldCarts: state.heldCarts,
        subtotal: state.subtotal,
        tax: state.tax,
        discount: state.discount,
        total: state.total,
        isTaxEnabled: state.isTaxEnabled,
        defaultTaxRate: state.defaultTaxRate,
        discountType: state.discountType,
        discountValue: state.discountValue,
        customerName: state.customerName,
        customerId: state.customerId,
        storeCredit: state.storeCredit,
        returnExchangeData: state.returnExchangeData,
        exchangeDraft: state.exchangeDraft,
      }),
    },
  ),
);
