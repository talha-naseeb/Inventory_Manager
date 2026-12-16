import type { BusinessType } from "./businessProfiles";

/**
 * Business-mode capability registry — the heart of the mode system.
 *
 * The app never branches on the mode NAME. It branches on CAPABILITIES:
 * about two dozen boolean flags such as `variants` or `tables`. A business
 * mode is just a named bundle of flags. Code asks `hasCapability('tables')`,
 * never `if (mode === 'restaurant')`.
 *
 * This one decision lets twelve modes, custom hybrid modes, and license
 * plans all share a single codebase. See MASTER_PLAN.md Phase 0.
 */

/** Every capability flag the app understands. */
export const CAPABILITIES = [
  "variants",
  "fabric_measurement",
  "expiry_tracking",
  "batch_tracking",
  "weight_pricing",
  "serial_tracking",
  "warranty_tracking",
  "prescription_records",
  "gold_rate_pricing",
  "making_charges",
  "tables",
  "kitchen_display",
  "modifiers",
  "split_bills",
  "qr_ordering",
  "appointments",
  "staff_commission",
  "service_packages",
  "bulk_units",
  "quotations",
  "recipes_bom",
  "barcode_labels",
  "season_collections",
  "brands",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export interface CapabilityDef {
  id: Capability;
  label: string;
  description: string;
  /** Flags that are automatically enabled alongside this one. */
  requires?: Capability[];
}

export const CAPABILITY_DEFS: Record<Capability, CapabilityDef> = {
  variants: { id: "variants", label: "Product variants", description: "Size × color matrix with per-variant stock, price and SKU." },
  fabric_measurement: { id: "fabric_measurement", label: "Fabric measurement", description: "Meters/yards units, roll tracking, suit-length pricing." },
  expiry_tracking: { id: "expiry_tracking", label: "Expiry tracking", description: "Expiry dates on products with FEFO alerts." },
  batch_tracking: { id: "batch_tracking", label: "Batch tracking", description: "Batch/lot numbers on stock and sales." },
  weight_pricing: { id: "weight_pricing", label: "Weight pricing", description: "Sell by kg/g with scale-friendly quantity entry." },
  serial_tracking: { id: "serial_tracking", label: "Serial tracking", description: "Serial / IMEI capture on every sale." },
  warranty_tracking: { id: "warranty_tracking", label: "Warranty tracking", description: "Warranty periods and claims per serial." },
  prescription_records: { id: "prescription_records", label: "Prescriptions", description: "Prescription reference recorded on medicine sales." },
  gold_rate_pricing: { id: "gold_rate_pricing", label: "Gold-rate pricing", description: "Live gold rate driving weight-based prices." },
  making_charges: { id: "making_charges", label: "Making charges", description: "Separate making-charge lines on jewelry bills.", requires: ["weight_pricing"] },
  tables: { id: "tables", label: "Tables", description: "Floor/table map with open bills per table." },
  kitchen_display: { id: "kitchen_display", label: "Kitchen display", description: "Kitchen display screen for incoming orders.", requires: ["tables"] },
  modifiers: { id: "modifiers", label: "Item modifiers", description: "Per-item options (extra cheese, spice level)." },
  split_bills: { id: "split_bills", label: "Split bills", description: "Split a table bill across guests/payments.", requires: ["tables"] },
  qr_ordering: { id: "qr_ordering", label: "QR ordering", description: "Customers order from their phone via table QR.", requires: ["tables"] },
  appointments: { id: "appointments", label: "Appointments", description: "Appointment book for services." },
  staff_commission: { id: "staff_commission", label: "Staff commission", description: "Commission per staff member per service/sale." },
  service_packages: { id: "service_packages", label: "Service packages", description: "Prepaid packages and memberships with balances." },
  bulk_units: { id: "bulk_units", label: "Bulk units", description: "Bulk/wholesale unit pricing tiers." },
  quotations: { id: "quotations", label: "Quotations", description: "Quotation builder converting to sales." },
  recipes_bom: { id: "recipes_bom", label: "Recipes / BOM", description: "Recipes and bills of material for produced items." },
  barcode_labels: { id: "barcode_labels", label: "Barcode labels", description: "Barcode/QR label printing and scanning." },
  season_collections: { id: "season_collections", label: "Seasons & collections", description: "Season/collection grouping for fashion catalogs." },
  brands: { id: "brands", label: "Brands", description: "Brand catalog attached to products." },
};

export type BusinessModeId =
  | "fashion"
  | "textile"
  | "grocery"
  | "restaurant"
  | "bakery"
  | "pharmacy"
  | "electronics"
  | "jewelry"
  | "salon"
  | "hardware"
  | "books"
  | "general";

/** A mode the buyer can select in Settings (plus the pseudo-mode "custom"). */
export type BusinessModeSelection = BusinessModeId | "custom";

export interface BusinessMode {
  id: BusinessModeId;
  label: string;
  tagline: string;
  /** Lucide icon name — mapped to a component in the UI layer (config stays UI-free). */
  icon: string;
  capabilities: Capability[];
  /** Existing businessProfiles key used for nouns, units and placeholders. */
  profileType: BusinessType;
}

export const BUSINESS_MODES: Record<BusinessModeId, BusinessMode> = {
  fashion: {
    id: "fashion",
    label: "Fashion & Apparel",
    tagline: "Clothing, shoes and boutiques",
    icon: "Shirt",
    capabilities: ["variants", "barcode_labels", "season_collections", "brands"],
    profileType: "general",
  },
  textile: {
    id: "textile",
    label: "Textile & Fabric",
    tagline: "Fabric sold by meter and roll",
    icon: "Layers",
    capabilities: ["fabric_measurement", "barcode_labels", "season_collections", "brands"],
    profileType: "textile",
  },
  grocery: {
    id: "grocery",
    label: "Grocery & Supermarket",
    tagline: "Fresh goods, expiry and weight",
    icon: "ShoppingBasket",
    capabilities: ["expiry_tracking", "weight_pricing", "batch_tracking", "barcode_labels"],
    profileType: "grocery",
  },
  restaurant: {
    id: "restaurant",
    label: "Restaurant & Café",
    tagline: "Tables, kitchen and modifiers",
    icon: "UtensilsCrossed",
    capabilities: ["tables", "kitchen_display", "modifiers", "split_bills", "qr_ordering"],
    profileType: "restaurant",
  },
  bakery: {
    id: "bakery",
    label: "Bakery & Sweets",
    tagline: "Fresh bakes, weight and combos",
    icon: "CakeSlice",
    capabilities: ["expiry_tracking", "weight_pricing", "recipes_bom"],
    profileType: "bakery",
  },
  pharmacy: {
    id: "pharmacy",
    label: "Pharmacy",
    tagline: "Medicines, batches and prescriptions",
    icon: "Pill",
    capabilities: ["expiry_tracking", "batch_tracking", "prescription_records", "barcode_labels", "brands"],
    profileType: "pharmacy",
  },
  electronics: {
    id: "electronics",
    label: "Electronics & Mobile",
    tagline: "Serials, IMEI and warranties",
    icon: "Smartphone",
    capabilities: ["serial_tracking", "warranty_tracking", "barcode_labels", "variants", "brands"],
    profileType: "electronics",
  },
  jewelry: {
    id: "jewelry",
    label: "Jewelry",
    tagline: "Gold rate, weight and making charges",
    icon: "Gem",
    capabilities: ["gold_rate_pricing", "weight_pricing", "making_charges"],
    profileType: "general",
  },
  salon: {
    id: "salon",
    label: "Salon, Spa & Services",
    tagline: "Appointments, packages and commissions",
    icon: "Scissors",
    capabilities: ["appointments", "staff_commission", "service_packages"],
    profileType: "general",
  },
  hardware: {
    id: "hardware",
    label: "Hardware & Building Material",
    tagline: "Bulk units and quotations",
    icon: "Hammer",
    capabilities: ["bulk_units", "quotations", "barcode_labels"],
    profileType: "general",
  },
  books: {
    id: "books",
    label: "Books, Stationery & Gifts",
    tagline: "Simple retail with bundles",
    icon: "BookOpen",
    capabilities: ["barcode_labels"],
    profileType: "general",
  },
  general: {
    id: "general",
    label: "General Store",
    tagline: "Standard retail, no specialization",
    icon: "ShoppingBag",
    capabilities: ["barcode_labels", "brands"],
    profileType: "general",
  },
};

export const BUSINESS_MODE_IDS: BusinessModeId[] = Object.keys(BUSINESS_MODES) as BusinessModeId[];

export function isBusinessModeId(value: unknown): value is BusinessModeId {
  return typeof value === "string" && (BUSINESS_MODE_IDS as string[]).includes(value);
}

export function isBusinessModeSelection(value: unknown): value is BusinessModeSelection {
  return isBusinessModeId(value) || value === "custom";
}

export function getBusinessMode(id: BusinessModeSelection): BusinessMode {
  if (id === "custom") {
    return {
      id: "general",
      label: "Custom",
      tagline: "Hand-picked capabilities",
      icon: "SlidersHorizontal",
      capabilities: [],
      profileType: "general",
    };
  }
  return BUSINESS_MODES[id] ?? BUSINESS_MODES.general;
}

/** Maps the legacy 8-value `business_type` setting to the new 12-mode world. */
export function modeFromLegacyType(type: BusinessType): BusinessModeId {
  switch (type) {
    case "textile":
      return "textile";
    case "grocery":
      return "grocery";
    case "icecream":
      return "bakery";
    case "electronics":
      return "electronics";
    case "pharmacy":
      return "pharmacy";
    case "bakery":
      return "bakery";
    case "restaurant":
      return "restaurant";
    case "general":
    default:
      return "general";
  }
}

/**
 * Expand a capability list with transitive `requires` dependencies
 * (e.g. `kitchen_display` implies `tables`). Result is deduplicated.
 */
export function resolveCapabilities(flags: Capability[]): Capability[] {
  const seen = new Set<Capability>();
  const visit = (flag: Capability) => {
    if (seen.has(flag)) return;
    seen.add(flag);
    for (const dep of CAPABILITY_DEFS[flag]?.requires ?? []) visit(dep);
  };
  for (const flag of flags) {
    if ((CAPABILITIES as readonly string[]).includes(flag)) visit(flag);
  }
  return [...seen];
}
