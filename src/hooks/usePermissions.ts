import { useAuthStore } from "../store/useAuthStore";
import type { PermissionRules, StaffRole } from "../types";

export type PermissionAction =
  | "manage_inventory"
  | "delete_product"
  | "view_reports"
  | "edit_settings"
  | "process_refund"
  | "manage_staff";

export type BooleanPermissionRule =
  | "canComp"
  | "canVoid"
  | "canOpenDrawer"
  | "canEditPrice"
  | "canViewCost"
  | "canAdjustStock";

const DEFAULT_RULES_BY_ROLE: Record<StaffRole, PermissionRules> = {
  owner: {
    discountMaxPercent: null,
    discountMaxAmountMinor: null,
    refundMaxAmountMinor: null,
    canComp: true,
    canVoid: true,
    canOpenDrawer: true,
    canEditPrice: true,
    canViewCost: true,
    canAdjustStock: true,
  },
  admin: {
    discountMaxPercent: null,
    discountMaxAmountMinor: null,
    refundMaxAmountMinor: null,
    canComp: true,
    canVoid: true,
    canOpenDrawer: true,
    canEditPrice: true,
    canViewCost: true,
    canAdjustStock: true,
  },
  manager: {
    discountMaxPercent: 25,
    discountMaxAmountMinor: null,
    refundMaxAmountMinor: null,
    canComp: true,
    canVoid: true,
    canOpenDrawer: true,
    canEditPrice: true,
    canViewCost: true,
    canAdjustStock: true,
  },
  cashier: {
    discountMaxPercent: 10,
    discountMaxAmountMinor: null,
    refundMaxAmountMinor: 0,
    canComp: false,
    canVoid: false,
    canOpenDrawer: false,
    canEditPrice: false,
    canViewCost: false,
    canAdjustStock: false,
  },
};

export const usePermissions = () => {
  const { currentStaff, permissionRules } = useAuthStore();

  const role = currentStaff?.role;
  const rules: PermissionRules = permissionRules || (role ? DEFAULT_RULES_BY_ROLE[role] : DEFAULT_RULES_BY_ROLE.cashier);

  const can = (action: PermissionAction): boolean => {
    if (!role) return false;

    // Owners and Admins can do everything
    if (role === "owner" || role === "admin") return true;

    switch (action) {
      case "manage_inventory":
        return role === "manager";
      case "delete_product":
        return false; // Only Owner/Admin can delete products
      case "view_reports":
        return role === "manager";
      case "process_refund":
        return role === "manager";
      case "manage_staff":
        return false; // Only Owner/Admin can manage staff
      case "edit_settings":
        return false; // Only Owner/Admin can edit settings
      default:
        return false;
    }
  };

  const canRule = (rule: BooleanPermissionRule): boolean => {
    if (!role) return false;
    return Boolean(rules[rule]);
  };

  return {
    can,
    canRule,
    rules,
    discountMaxPercent: rules.discountMaxPercent,
    discountMaxAmountMinor: rules.discountMaxAmountMinor,
    refundMaxAmountMinor: rules.refundMaxAmountMinor,
    role,
    isOwner: role === "owner",
    isAdmin: role === "admin",
    isManager: role === "manager",
    isCashier: role === "cashier",
  };
};
