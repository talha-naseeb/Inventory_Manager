"use strict";

/**
 * Permission sets with limits (S1 Slice 1).
 * Pure logic only — no DB access here. Enforcement lives in applicationIpc.cjs
 * (main process), which resolves a staff member's effective rules and calls
 * the check* functions below. A denial is structured so the UI (Slice 2) can
 * prompt for a manager override PIN.
 *
 * Rules shape:
 * {
 *   discountMaxPercent: number|null,   // null = unlimited
 *   discountMaxAmountMinor: number|null,
 *   refundMaxAmountMinor: number|null, // 0 = refunds blocked
 *   canComp, canVoid, canOpenDrawer, canEditPrice, canViewCost, canAdjustStock: boolean
 * }
 */

const BOOLEAN_RULES = ["canComp", "canVoid", "canOpenDrawer", "canEditPrice", "canViewCost", "canAdjustStock"];
const LIMIT_RULES = ["discountMaxPercent", "discountMaxAmountMinor", "refundMaxAmountMinor"];
const ALL_RULES = [...LIMIT_RULES, ...BOOLEAN_RULES];

const UNLIMITED_RULES = Object.freeze({
  discountMaxPercent: null,
  discountMaxAmountMinor: null,
  refundMaxAmountMinor: null,
  canComp: true,
  canVoid: true,
  canOpenDrawer: true,
  canEditPrice: true,
  canViewCost: true,
  canAdjustStock: true,
});

const DEFAULT_RULES_BY_ROLE = Object.freeze({
  owner: UNLIMITED_RULES,
  admin: UNLIMITED_RULES,
  manager: Object.freeze({
    discountMaxPercent: 25,
    discountMaxAmountMinor: null,
    refundMaxAmountMinor: null,
    canComp: true,
    canVoid: true,
    canOpenDrawer: true,
    canEditPrice: true,
    canViewCost: true,
    canAdjustStock: true,
  }),
  cashier: Object.freeze({
    discountMaxPercent: 10,
    discountMaxAmountMinor: null,
    refundMaxAmountMinor: 0,
    canComp: false,
    canVoid: false,
    canOpenDrawer: false,
    canEditPrice: false,
    canViewCost: false,
    canAdjustStock: false,
  }),
});

/** System sets seeded by migration 019 (per store). */
const SYSTEM_PERMISSION_SETS = Object.freeze([
  Object.freeze({ key: "owner", name: "Owner", role: "owner" }),
  Object.freeze({ key: "manager", name: "Manager", role: "manager" }),
  Object.freeze({ key: "cashier", name: "Cashier", role: "cashier" }),
]);

function systemSetId(storeId, key) {
  return `permset-${storeId}-${key}`;
}

function defaultRulesForRole(role) {
  return { ...(DEFAULT_RULES_BY_ROLE[role] || DEFAULT_RULES_BY_ROLE.cashier) };
}

class PermissionRuleError extends Error {
  constructor(message) {
    super(message);
    this.name = "PermissionRuleError";
    this.code = "INVALID_PERMISSION_RULES";
  }
}

/**
 * Validate + normalize a rules object. Missing keys fall back to `fallback`
 * (defaults to cashier rules — fail closed). Unknown keys are rejected.
 */
function normalizeRules(input, fallback = DEFAULT_RULES_BY_ROLE.cashier) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new PermissionRuleError("Permission rules must be an object");
  }
  for (const key of Object.keys(input)) {
    if (!ALL_RULES.includes(key)) throw new PermissionRuleError(`Unknown permission rule '${key}'`);
  }
  const rules = {};
  for (const key of LIMIT_RULES) {
    const value = input[key] === undefined ? fallback[key] : input[key];
    if (value === null) {
      rules[key] = null;
    } else if (key === "discountMaxPercent") {
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        throw new PermissionRuleError("discountMaxPercent must be null (unlimited) or a number between 0 and 100");
      }
      rules[key] = value;
    } else {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new PermissionRuleError(`${key} must be null (unlimited) or a non-negative integer (minor units)`);
      }
      rules[key] = value;
    }
  }
  for (const key of BOOLEAN_RULES) {
    const value = input[key] === undefined ? fallback[key] : input[key];
    if (typeof value !== "boolean") throw new PermissionRuleError(`${key} must be a boolean`);
    rules[key] = value;
  }
  return rules;
}

/**
 * Effective rules for a staff row: assigned permission set wins, otherwise
 * the role default. `setRow` is a permission_sets row (or null).
 */
function resolveRules(staff, setRow) {
  const fallback = defaultRulesForRole(staff?.role);
  if (staff?.permission_set_id && setRow && setRow.id === staff.permission_set_id) {
    try {
      const parsed = typeof setRow.rules_json === "string" ? JSON.parse(setRow.rules_json) : setRow.rules_json;
      return normalizeRules(parsed, fallback);
    } catch {
      return fallback; // corrupt set data must never widen access
    }
  }
  return fallback;
}

function denial(action, message, details = {}) {
  return { allowed: false, code: "PERMISSION_LIMIT", action, message, ...details };
}

function checkDiscount(rules, { discountMinor = 0, subtotalMinor = 0 } = {}) {
  const discount = Math.max(0, Math.round(Number(discountMinor) || 0));
  const subtotal = Math.max(0, Math.round(Number(subtotalMinor) || 0));
  if (discount <= 0) return { allowed: true };
  const percent = subtotal > 0 ? (discount / subtotal) * 100 : 100;
  if (rules.discountMaxPercent !== null && percent > rules.discountMaxPercent + 1e-9) {
    return denial("discount", `Discount of ${percent.toFixed(1)}% exceeds the ${rules.discountMaxPercent}% limit`, {
      limitPercent: rules.discountMaxPercent,
      requestedPercent: Math.round(percent * 100) / 100,
      discountMinor: discount,
      subtotalMinor: subtotal,
    });
  }
  if (rules.discountMaxAmountMinor !== null && discount > rules.discountMaxAmountMinor) {
    return denial("discount", "Discount amount exceeds the permitted limit", {
      limitAmountMinor: rules.discountMaxAmountMinor,
      discountMinor: discount,
      subtotalMinor: subtotal,
    });
  }
  return { allowed: true };
}

function checkRefund(rules, { amountMinor = 0 } = {}) {
  const amount = Math.max(0, Math.round(Number(amountMinor) || 0));
  if (amount <= 0) return { allowed: true };
  if (rules.refundMaxAmountMinor !== null && amount > rules.refundMaxAmountMinor) {
    return denial("refund", rules.refundMaxAmountMinor === 0
      ? "Refunds are not permitted for this staff member"
      : "Refund amount exceeds the permitted limit", {
      limitAmountMinor: rules.refundMaxAmountMinor,
      amountMinor: amount,
    });
  }
  return { allowed: true };
}

function checkDrawer(rules) {
  if (rules.canOpenDrawer) return { allowed: true };
  return denial("drawer", "Opening the cash drawer is not permitted for this staff member");
}

function checkBoolean(rules, rule, action) {
  if (rules[rule]) return { allowed: true };
  return denial(action, `Action '${action}' is not permitted for this staff member`);
}

module.exports = {
  ALL_RULES,
  BOOLEAN_RULES,
  LIMIT_RULES,
  UNLIMITED_RULES,
  DEFAULT_RULES_BY_ROLE,
  SYSTEM_PERMISSION_SETS,
  PermissionRuleError,
  systemSetId,
  defaultRulesForRole,
  normalizeRules,
  resolveRules,
  checkDiscount,
  checkRefund,
  checkDrawer,
  checkBoolean,
};
