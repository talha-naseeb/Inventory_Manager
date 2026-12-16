import type { ActivityLog, Customer, Order } from "../types";

type CustomerInput = { name: string; phone: string; email: string; address: string };
type DateRange = { startDate?: string; endDate?: string };

function requireApi() {
  if (!window.electronAPI) throw new Error("Desktop application API is unavailable");
  return window.electronAPI;
}

function mapOrder(order: Record<string, any>): Order {
  return {
    id: order.id,
    customerId: order.customerId ?? order.customer_id,
    customerName: order.customerName ?? order.customer_name,
    staffId: order.staffId ?? order.staff_id ?? null,
    staffName: order.staffName ?? order.staff_name ?? undefined,
    staffRole: order.staffRole ?? order.staff_role ?? null,
    items: order.items || Array.from({ length: Number(order.itemCount ?? order.item_count ?? 0) }, () => ({} as Order["items"][number])),
    subtotal: Number(order.subtotal ?? 0),
    discount: Number(order.discount ?? 0),
    tax: Number(order.tax ?? 0),
    total: Number(order.total ?? 0),
    paymentMethod: order.paymentMethod ?? order.payment_method ?? "cash",
    payments: order.payments,
    storeCreditUsed: Number(order.storeCreditUsed ?? order.store_credit_used ?? 0),
    creditBalanceDue: Number(order.creditBalanceDue ?? order.credit_balance_due ?? 0),
    shiftId: order.shiftId ?? order.shift_id ?? null,
    shiftStatus: order.shiftStatus ?? null,
    shiftOpenedAt: order.shiftOpenedAt ?? null,
    creditLogs: order.creditLogs,
    shiftPayouts: order.shiftPayouts,
    status: order.status ?? "completed",
    createdAt: order.createdAt ?? order.created_at ?? new Date().toISOString(),
    originalOrderId: order.originalOrderId ?? order.original_order_id ?? null,
    returnedItems: order.returnedItems,
  };
}

export interface BusinessProfileSettingsDTO {
  businessType: string;
  customStockUnit: string;
  businessMode?: string | null;
  customCapabilities?: string[] | null;
}

export const dbService = {
  async getBusinessProfileSettings(): Promise<BusinessProfileSettingsDTO> {
    return requireApi().settings.getBusinessProfile();
  },

  async saveBusinessProfileSettings(settings: {
    businessType: string;
    customStockUnit: string;
    businessMode: string;
    customCapabilities: string[];
  }) {
    return requireApi().settings.setBusinessProfile(settings);
  },

  async getTaxConfig(): Promise<{ taxEnabled: boolean; defaultTaxRate: number }> {
    return requireApi().settings.getTaxConfig();
  },

  async setTaxConfig(config: { taxEnabled: boolean; defaultTaxRate: number }) {
    return requireApi().settings.setTaxConfig(config);
  },

  async getActiveShift() {
    return requireApi().shifts.getActive();
  },

  async openShift(openingCash: number, notes?: string) {
    return requireApi().shifts.open({ openingCash, notes: notes || null });
  },

  async addShiftDrawerEvent(shiftId: string, type: "cash_in" | "paid_out", amount: number, reason?: string, overridePin?: string) {
    return requireApi().shifts.addDrawerEvent({ shiftId, type, amount, reason: reason || null, ...(overridePin ? { overridePin } : {}) });
  },

  async getShiftSummary(shiftId: string) {
    return requireApi().shifts.getSummary({ shiftId });
  },

  async closeShift(shiftId: string, countedCash: number, notes?: string) {
    return requireApi().shifts.close({ shiftId, countedCash, notes: notes || null });
  },

  async listShifts(filters: { startDate?: string; endDate?: string; limit?: number } = {}) {
    return requireApi().shifts.list(filters);
  },

  async searchProducts(search: string, category: string, brand = "All") {
    return requireApi().products.search({
      search,
      category,
      ...(brand && brand !== "All" ? { brand } : {}),
    });
  },

  async getFilterChips(): Promise<{ categories: string[]; brands: string[] }> {
    return requireApi().products.getFilterChips();
  },

  async getProductBySku(sku: string) {
    return requireApi().products.getBySku({ sku });
  },

  async getProductRolls(productId: string) {
    return requireApi().products.getRolls({ productId });
  },

  async getProductVariants(productId: string) {
    return requireApi().products.getVariants({ productId });
  },

  async listProducts(filters: { search?: string; brandId?: string } = {}) {
    return requireApi().products.list(filters);
  },

  async upsertProduct(
    product: Record<string, unknown>,
    rolls: Array<Record<string, unknown>> = [],
    variants?: Array<Record<string, unknown>>,
  ) {
    return requireApi().products.upsert({
      product,
      rolls,
      ...(variants !== undefined ? { variants } : {}),
    });
  },

  async deleteProduct(id: string) {
    return requireApi().products.delete({ id });
  },

  async bulkImportProducts(products: Array<Record<string, unknown>>) {
    return requireApi().products.bulkImport({ products });
  },

  async searchCustomers(search: string): Promise<Customer[]> {
    return requireApi().customers.search({ search }) as Promise<Customer[]>;
  },

  async getCustomerOrders(customerId: string) {
    return requireApi().customers.getOrders({ customerId });
  },

  async createCustomer(customer: Record<string, unknown>) {
    return requireApi().customers.create({ customer });
  },

  async updateCustomer(id: string, customer: CustomerInput) {
    return requireApi().customers.update({ id, customer });
  },

  async deleteCustomer(id: string) {
    return requireApi().customers.delete({ id });
  },

  async getAllStaff() {
    return requireApi().staff.list();
  },

  async getBrands() {
    return requireApi().brands.list();
  },

  async getBrandsWithCounts() {
    return requireApi().brands.listWithCounts();
  },

  async createBrand(name: string, description?: string | null) {
    return requireApi().brands.create({ name, description: description || null });
  },

  async updateBrand(id: string, data: { name: string; description?: string | null }) {
    return requireApi().brands.update({ id, name: data.name, description: data.description || null });
  },

  async deleteBrand(id: string) {
    return requireApi().brands.delete({ id });
  },

  async adjustStock(productId: string, adjustment: number, reason?: string, overridePin?: string) {
    return requireApi().inventory.adjustStock({ productId, adjustment, reason, ...(overridePin ? { overridePin } : {}) });
  },

  async createOrder(orderData: Record<string, unknown>) {
    return requireApi().orders.create(orderData);
  },

  async recordReturn(returnData: { requestId: string; returnId: string; orderId: string; balanceOutcome: "cash_refund" | "store_credit"; items: Array<Record<string, unknown>>; overridePin?: string }) {
    return requireApi().returns.create(returnData);
  },

  async finalizeExchange(exchangeData: Record<string, unknown>) {
    return requireApi().exchanges.finalize(exchangeData);
  },

  async getOrders(filters: Record<string, unknown> = {}, limit = 50, offset = 0): Promise<Order[]> {
    const rows = await requireApi().orders.list({ ...filters, limit, offset });
    return rows.map(mapOrder);
  },

  async getRecentOrders(limit = 10) {
    return this.getOrders({}, limit, 0);
  },

  async getOrderDetails(orderId: string): Promise<Order | null> {
    const order = await requireApi().orders.getDetails({ orderId });
    return order ? mapOrder(order) : null;
  },

  async getOrderReturns(orderId: string) {
    return requireApi().orders.getReturns({ orderId });
  },

  async getDashboardStats(startDate?: string, endDate?: string) {
    return requireApi().reports.getDashboardStats({ startDate, endDate });
  },

  async getSalesTrend(startDate?: string, endDate?: string) {
    return requireApi().reports.getSalesTrend({ startDate, endDate });
  },

  async getSalesByBrand(startDate?: string, endDate?: string) {
    return requireApi().reports.getSalesByBrand({ startDate, endDate });
  },

  async getTopProducts(limit = 10, startDate?: string, endDate?: string) {
    return requireApi().reports.getTopProducts({ limit, startDate, endDate });
  },

  async getSalesSummary(startDate?: string, endDate?: string) {
    return requireApi().reports.getSalesSummary({ startDate, endDate });
  },

  async getStaffSales(startDate?: string, endDate?: string) {
    return requireApi().reports.getStaffSales({ startDate, endDate });
  },

  async getRecentActivity(limit = 10): Promise<ActivityLog[]> {
    return this.getAllActivity(limit, 0);
  },

  async getAllActivity(limit = 100, offset = 0): Promise<ActivityLog[]> {
    return requireApi().activity.list({ limit, offset }) as Promise<ActivityLog[]>;
  },

  async getActivityCount(): Promise<number> {
    return requireApi().activity.count();
  },

  async listSuppliers() {
    return requireApi().procurement.listSuppliers();
  },

  async upsertSupplier(supplier: Record<string, unknown>) {
    return requireApi().procurement.upsertSupplier(supplier);
  },

  async listPurchaseOrders() {
    return requireApi().procurement.listOrders();
  },

  async getPurchaseOrderItems(purchaseOrderId: string) {
    return requireApi().procurement.getItems({ purchaseOrderId });
  },

  async savePurchaseOrder(order: Record<string, unknown>) {
    return requireApi().procurement.saveOrder(order);
  },

  async receivePurchaseOrder(id: string) {
    return requireApi().procurement.receiveOrder({ id });
  },

  async clearInventory() { return requireApi().database.clear({ type: "inventory" }); },
  async clearSales() { return requireApi().database.clear({ type: "sales" }); },
  async clearCustomers() { return requireApi().database.clear({ type: "customers" }); },
  async factoryReset() { return requireApi().database.clear({ type: "full" }); },
  async backup(password: string) { return requireApi().database.backup({ password }); },
  async restore(password: string) { return requireApi().database.restore({ password }); },
};

export type { DateRange };
