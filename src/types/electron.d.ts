import type { LicenseStatus, PermissionRules, PermissionSet, Staff } from "./index";

export {};

type Result = { success: boolean; error?: string; [key: string]: unknown };
type DesktopSession = Staff & { storeId: string };
type LoginResult =
  | { success: true; session: DesktopSession }
  | { success: false; error: { code: "INVALID_PIN" | "PIN_LOCKED" | "LICENSE_EXPIRED_OWNER_ONLY"; message: string; retryAfterMs?: number; attemptsRemaining?: number } };

declare global {
  interface ElectronAPI {
    auth: {
      getBootstrapState: () => Promise<{ requiresOwnerEnrollment: boolean }>;
      login: (payload: { pin: string }) => Promise<LoginResult>;
      enrollOwner: (payload: { name: string; pin: string; confirmPin: string }) => Promise<DesktopSession>;
      getSession: () => Promise<DesktopSession>;
      logout: () => Promise<Result>;
    };
    products: {
      search: (payload: { search: string; category: string; brand?: string }) => Promise<any[]>;
      getBySku: (payload: { sku: string }) => Promise<any>;
      getRolls: (payload: { productId: string }) => Promise<Array<{ id: string; roll_number: string; current_length: number; initial_length: number; unit: string }>>;
      getVariants: (payload: { productId: string }) => Promise<Array<{ id: string; product_id: string; size: string | null; color: string | null; sku: string | null; price: number; wholesale_price: number; cost_price: number; stock: number }>>;
      list: (payload: { search?: string; brandId?: string }) => Promise<any[]>;
      upsert: (payload: { product: Record<string, unknown>; rolls: Array<Record<string, unknown>>; variants?: Array<Record<string, unknown>> }) => Promise<string>;
      delete: (payload: { id: string }) => Promise<Result>;
      bulkImport: (payload: { products: Array<Record<string, unknown>> }) => Promise<Result>;
      getFilterChips: () => Promise<{ categories: string[]; brands: string[] }>;
    };
    customers: {
      search: (payload: { search: string }) => Promise<any[]>;
      getOrders: (payload: { customerId: string }) => Promise<any[]>;
      create: (payload: { customer: Record<string, unknown> }) => Promise<string>;
      update: (payload: { id: string; customer: Record<string, unknown> }) => Promise<Result>;
      delete: (payload: { id: string }) => Promise<Result>;
    };
    brands: {
      list: () => Promise<any[]>;
      listWithCounts: () => Promise<any[]>;
      create: (payload: { name: string; description?: string | null }) => Promise<string>;
      update: (payload: { id: string; name: string; description?: string | null }) => Promise<Result>;
      delete: (payload: { id: string }) => Promise<Result>;
    };
    orders: {
      list: (payload: Record<string, unknown>) => Promise<any[]>;
      getDetails: (payload: { orderId: string }) => Promise<any>;
      getReturns: (payload: { orderId: string }) => Promise<any[]>;
      create: (payload: Record<string, unknown>) => Promise<Result>;
    };
    returns: { create: (payload: any) => Promise<Result> };
    exchanges: { finalize: (payload: any) => Promise<Result> };
    inventory: { adjustStock: (payload: { productId: string; adjustment: number; reason?: string; overridePin?: string }) => Promise<Result> };
    reports: {
      getDashboardStats: (payload: { startDate?: string; endDate?: string }) => Promise<any>;
      getSalesTrend: (payload: { startDate?: string; endDate?: string }) => Promise<any[]>;
      getSalesByBrand: (payload: { startDate?: string; endDate?: string }) => Promise<any[]>;
      getTopProducts: (payload: { limit: number; startDate?: string; endDate?: string }) => Promise<any[]>;
      getSalesSummary: (payload: { startDate?: string; endDate?: string }) => Promise<any>;
      getStaffSales: (payload: { startDate?: string; endDate?: string }) => Promise<any[]>;
    };
    activity: { list: (payload: { limit: number; offset: number }) => Promise<any[]>; count: () => Promise<number> };
    procurement: {
      listSuppliers: () => Promise<any[]>;
      upsertSupplier: (payload: Record<string, unknown>) => Promise<Result>;
      listOrders: () => Promise<any[]>;
      getItems: (payload: { purchaseOrderId: string }) => Promise<any[]>;
      saveOrder: (payload: Record<string, unknown>) => Promise<Result>;
      receiveOrder: (payload: { id: string }) => Promise<Result>;
    };
    staff: {
      list: () => Promise<Staff[]>;
      create: (payload: { name: string; pin: string; role: string; permissionSetId?: string | null }) => Promise<Result>;
      update: (payload: { id: string; name: string; pin?: string; role: string; status: string; permissionSetId?: string | null }) => Promise<Result>;
      delete: (payload: { id: string }) => Promise<Result>;
    };
    permissions: {
      getMyRules: () => Promise<{ staffId: string; role: Staff["role"]; permissionSetId: string | null; permissionSetName: string | null; rules: PermissionRules }>;
      listSets: () => Promise<PermissionSet[]>;
      updateSet: (payload: { id: string; rules: PermissionRules }) => Promise<Result>;
      createSet: (payload: { name: string; rules: PermissionRules }) => Promise<Result & { set?: PermissionSet }>;
      deleteSet: (payload: { id: string }) => Promise<Result>;
    };
    files: { selectProductImage: () => Promise<string | null> };
    database: {
      clear: (payload: { type: "inventory" | "sales" | "customers" | "full" }) => Promise<Result>;
      backup: (payload?: { password: string }) => Promise<Result>;
      restore: (payload?: { password: string }) => Promise<Result>;
    };
    settings: {
      getBusinessProfile: () => Promise<{ businessType: string; customStockUnit: string; businessMode?: string | null; customCapabilities?: string[] }>;
      setBusinessProfile: (payload: { businessType: string; customStockUnit: string; businessMode: string; customCapabilities: string[] }) => Promise<Result>;
      getTaxConfig: () => Promise<{ taxEnabled: boolean; defaultTaxRate: number }>;
      setTaxConfig: (payload: { taxEnabled: boolean; defaultTaxRate: number }) => Promise<Result>;
    };
    shifts: {
      getActive: () => Promise<any | null>;
      open: (payload: { openingCash: number; notes?: string | null }) => Promise<any>;
      addDrawerEvent: (payload: { shiftId: string; type: "cash_in" | "paid_out"; amount: number; reason?: string | null; overridePin?: string }) => Promise<any>;
      getSummary: (payload: { shiftId: string }) => Promise<any>;
      close: (payload: { shiftId: string; countedCash: number; notes?: string | null }) => Promise<any>;
      list: (payload?: { startDate?: string; endDate?: string; limit?: number }) => Promise<any[]>;
    };
    sync: {
      getStatus: () => Promise<any>;
      trigger: () => Promise<any>;
      getSettings: () => Promise<any>;
      saveSettings: (payload: { url: string; key: string }) => Promise<Result>;
      testConnection: () => Promise<Result>;
      onStatusChanged: (callback: (status: any) => void) => () => void;
      onConflictDetected: (callback: (conflict: any) => void) => () => void;
      getConflicts: () => Promise<any>;
      resolveConflict: (payload: { syncItemId: string; resolution: string; resolvedData: any }) => Promise<any>;
      autoResolveAllConflicts: () => Promise<any>;
    };
    cloud: {
      signIn: (payload: { url?: string; key?: string; email: string; password: string; storeId?: string; storeName?: string }) => Promise<{ success: boolean; storeId?: string; storeName?: string; userEmail?: string; migration?: { migrated: boolean; totalAdopted: number; queuedCount: number } | null; error?: string }>;
      signUp: (payload: { url?: string; key?: string; email: string; password: string; storeName?: string }) => Promise<{ success: boolean; requiresEmailConfirmation?: boolean; storeId?: string; storeName?: string; userEmail?: string; message?: string; migration?: { migrated: boolean; totalAdopted: number; queuedCount: number } | null; error?: string }>;
      signOut: () => Promise<Result>;
      getSession: () => Promise<any>;
    };
    system: { getInfo: () => Promise<any>; openLogFile: () => Promise<any> };
    license: {
      getStatus: () => Promise<LicenseStatus>;
      activate: (key: string) => Promise<{
        success: boolean;
        status?: string;
        plan?: string;
        modes?: string[];
        maxStaff?: number | null;
        maxTerminals?: number | null;
        storeId?: string | null;
        expiresAt?: string | null;
        keyId?: string;
        terminalFingerprint?: string;
        error?: string;
      }>;
    };
    scanner?: {
      startPhone: () => Promise<{ active: boolean; ip: string; port: number; url: string }>;
      stopPhone: () => Promise<{ active: boolean }>;
      onPhoneScan: (callback: (scan: { sku: string; qty: number }) => void) => () => void;
    };
    updates: {
      install: () => Promise<void>;
      onAvailable: (callback: (info: { version: string }) => void) => () => void;
      onProgress: (callback: (progress: { percent: number }) => void) => () => void;
      onDownloaded: (callback: (info: { version: string }) => void) => () => void;
    };
  }

  interface Window { electronAPI: ElectronAPI }
}
