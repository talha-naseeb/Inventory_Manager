export type OrderStatus = "completed" | "pending" | "refunded" | "cancelled" | "returned";
export type PaymentMethod = "cash" | "card" | "bank" | "upi" | "credit" | "mixed" | "split";

export interface ProductVariant {
  id: string;
  productId?: string;
  size?: string | null;
  color?: string | null;
  sku?: string | null;
  price: number;
  wholesalePrice: number;
  costPrice?: number;
  stock: number;
}

export interface Product {
  id: string;
  name: string;
  description?: string;
  sku: string;
  brand?: string;
  brandId?: string;
  price: number;
  wholesalePrice: number;
  costPrice?: number;
  image?: string;
  stock: number;
  track_stock?: number;
  category?: string;
  unit?: string;
  meters_per_unit?: number;
  metersPerUnit?: number;
  hsn_code?: string;
  tax_rate?: number;
  lowStockAlert?: number;
  variantCount?: number;
}

export interface Brand {
  id: string;
  name: string;
  description?: string;
  logo?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  created_at?: string;
  orderCount?: number;
  totalSpent?: number;
}

export interface OrderItem {
  id: string;
  productId?: string | null;
  variantId?: string | null;
  variantLabel?: string | null;
  isCustom?: boolean;
  name: string;
  price: number;
  costPrice?: number;
  quantity: number;
  discountAmount?: number;
  taxExempt?: boolean;
  total: number;
  unit?: string;
  priceType: "retail" | "wholesale";
}

export interface OrderPayment {
  id?: string;
  method: "cash" | "card" | "bank" | "upi" | "credit";
  amount: number;
  reference?: string | null;
}

export interface HeldCart {
  id: string;
  note: string;
  createdAt: string;
  customerId: string | null;
  customerName: string;
  discountType: "fixed" | "percent";
  discountValue: number;
  isTaxEnabled: boolean;
  items: Array<OrderItem & { wholesalePrice: number }>;
  total: number;
}

export interface Shift {
  id: string;
  storeId: string;
  staffId: string | null;
  staffName: string | null;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  expectedCash: number;
  countedCash: number | null;
  variance: number;
  status: "open" | "closed";
  notes: string;
}

export interface ShiftDrawerEvent {
  id: string;
  type: "cash_in" | "paid_out";
  amount: number;
  reason: string;
  staffName: string;
  createdAt: string;
}

export interface ShiftSummary {
  shift: Shift;
  orderCount: number;
  totalSales: number;
  totalDiscount: number;
  totalTax: number;
  creditBalanceDue: number;
  payments: {
    cash: number;
    card: number;
    bank: number;
    upi: number;
    credit: number;
  };
  cashRefunds: number;
  cashIn: number;
  paidOut: number;
  expectedCash: number;
  expectedCashMinor: number;
  events: ShiftDrawerEvent[];
}

export type ExchangeBalanceOutcome = "none" | "extra_paid" | "cash_refund" | "store_credit";

export interface ExchangeDraft {
  originalOrderId: string;
  customerId?: string | null;
  customerName?: string | null;
  returnedItems: OrderItem[];
  returnCredit: number;
}

export interface ExchangeTotals {
  returnCredit: number;
  newItemsTotal: number;
  amountDue: number;
  remainingBalance: number;
}

export interface CustomerCreditLog {
  id: string;
  customerId: string;
  sourceType: "exchange_remaining_balance" | "pos_redemption" | "partial_payment_credit";
  sourceId?: string;
  orderId?: string;
  amount: number;
  balanceAfter: number;
  note?: string;
  createdAt?: string;
}

export interface Order {
  id: string;
  customerId?: string;
  customerName?: string;
  staffId?: string | null;
  staffName?: string;
  staffRole?: string | null;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paymentMethod: string;
  payments?: OrderPayment[];
  storeCreditUsed?: number;
  creditBalanceDue?: number;
  shiftId?: string | null;
  shiftStatus?: string | null;
  shiftOpenedAt?: string | null;
  creditLogs?: Array<{ id: string; sourceType: string; amount: number; balanceAfter: number; note?: string; createdAt?: string }>;
  shiftPayouts?: ShiftDrawerEvent[];
  returnedItems?: OrderItem[];
  status: string;
  createdAt: string;
  originalOrderId?: string | null;
  replacementOrderId?: string | null;
  balanceOutcome?: ExchangeBalanceOutcome;
  amountDue?: number;
  remainingBalance?: number;
}

export type StaffRole = "owner" | "admin" | "manager" | "cashier";

export interface Staff {
  id: string;
  name: string;
  pin: string;
  role: "owner" | "admin" | "manager" | "cashier";
  permissions?: string;
  permissionSetId?: string | null;
  status: "active" | "inactive";
}

export interface PermissionRules {
  discountMaxPercent: number | null;
  discountMaxAmountMinor: number | null;
  refundMaxAmountMinor: number | null;
  canComp: boolean;
  canVoid: boolean;
  canOpenDrawer: boolean;
  canEditPrice: boolean;
  canViewCost: boolean;
  canAdjustStock: boolean;
}

export interface PermissionSet {
  id: string;
  storeId: string;
  name: string;
  rules: PermissionRules;
  isSystem: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LicenseStatus {
  status: "active" | "grace" | "expired";
  ownerOnly?: boolean;
  clockTampered?: boolean;
  tampered?: boolean;
  storeMismatch?: boolean;
  daysLeft: number | null;
  terminalFingerprint?: string | null;
  plan?: string;
  modes?: string[];
  maxStaff?: number | null;
  maxTerminals?: number | null;
  storeId?: string | null;
  keyId?: string | null;
  license: {
    key: string;
    plan: string;
    activated_at: string | null;
    expires_at: string | null;
    grace_until?: string | null;
    modes?: string[];
    max_staff?: number | null;
    max_terminals?: number | null;
  } | null;
}

export interface ActivityLog {
  id: string;
  staffId: string;
  user: string;
  action: string;
  target: string;
  timestamp: string;
  type: "order" | "stock" | "auth" | "system";
}
