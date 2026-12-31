import type {
  ExpenseParamName,
  ExpenseParams,
  Param,
  ParamName,
  ParamValue,
  PolicyKind,
  PolicyModel,
  StoreParamName,
  StoreParams,
} from "@/engine/types";

export type ValueSpec =
  | { type: "int"; min: number; max: number }
  | { type: "bool" }
  | { type: "enum"; values: readonly string[] };

/** Upper bound for any single amount, so products of cents stay exact in a double. */
export const MAX_CENTS = 10_000_000;

const money: ValueSpec = { type: "int", min: 0, max: MAX_CENTS };
const days: ValueSpec = { type: "int", min: 0, max: 3650 };
const pct: ValueSpec = { type: "int", min: 0, max: 100 };
const bool: ValueSpec = { type: "bool" };

export const STORE_PARAM_SPECS: Record<StoreParamName, ValueSpec> = {
  returnWindowDays: days,
  returnRequiresUnused: bool,
  restockingFeePct: pct,
  refundMethod: { type: "enum", values: ["original", "store_credit", "customer_choice"] },
  refundBasis: { type: "enum", values: ["price_paid", "list_price"] },
  couponPct: pct,
  couponMinSpend: money,
  couponLimit: { type: "enum", values: ["per_account", "per_person", "none"] },
  couponsStackable: bool,
  couponProratedOnReturn: bool,
  referralReward: money,
  referralLimitPerPerson: { type: "int", min: 0, max: 1000 },
  referralNeedsKeptPurchase: bool,
  selfReferralBlocked: bool,
  giftWithPurchaseValue: money,
  giftMinSpend: money,
  giftReturnRequired: bool,
  priceAdjustDays: days,
  priceAdjustBlocksReturn: bool,
};

export const EXPENSE_PARAM_SPECS: Record<ExpenseParamName, ValueSpec> = {
  receiptThreshold: money,
  approvalThreshold: money,
  splitClaimsAggregated: bool,
  perDiem: money,
  perDiemExcludesMealClaims: bool,
  mealCap: money,
  duplicateCheck: bool,
  claimWindowDays: days,
  mileageRate: { type: "int", min: 0, max: 10_000 },
  mileageExcludesFuel: bool,
};

export const STORE_PARAM_NAMES = Object.keys(STORE_PARAM_SPECS) as StoreParamName[];
export const EXPENSE_PARAM_NAMES = Object.keys(EXPENSE_PARAM_SPECS) as ExpenseParamName[];

export const PARAM_LABELS: Record<ParamName, string> = {
  returnWindowDays: "How many days a customer has to return an item",
  returnRequiresUnused: "Whether returned items must be unused",
  restockingFeePct: "Percentage kept back from a refund as a restocking fee",
  refundMethod: "How refunds are paid: original payment, store credit or customer's choice",
  refundBasis: "Whether a refund is the price paid or the shelf price",
  couponPct: "Percentage off given by the welcome coupon",
  couponMinSpend: "Minimum order total before the coupon applies",
  couponLimit: "How often the coupon can be used: per account, per person or without limit",
  couponsStackable: "Whether several coupons can be used on one order",
  couponProratedOnReturn: "Whether the discount is taken back when a return drops an order below the minimum",
  referralReward: "Reward paid for referring a new customer",
  referralLimitPerPerson: "Most referral rewards one person can earn",
  referralNeedsKeptPurchase: "Whether the reward is taken back if the referred purchase is returned",
  selfReferralBlocked: "Whether referring your own second account is blocked",
  giftWithPurchaseValue: "Value of the free gift given with a purchase",
  giftMinSpend: "Minimum order total to get the free gift",
  giftReturnRequired: "Whether the free gift must come back when the order is returned",
  priceAdjustDays: "Days after purchase in which a price drop is refunded",
  priceAdjustBlocksReturn: "Whether an item that had a price adjustment can no longer be returned",
  receiptThreshold: "Claim amount above which a receipt is required",
  approvalThreshold: "Claim amount above which a manager must approve",
  splitClaimsAggregated: "Whether several claims for one cost are added up against the thresholds",
  perDiem: "Fixed daily allowance for meals",
  perDiemExcludesMealClaims: "Whether a day with per diem rules out claiming actual meals",
  mealCap: "Most that is paid for one meal",
  duplicateCheck: "Whether a cost or day that was already paid is rejected",
  claimWindowDays: "Days after a cost in which it can be claimed",
  mileageRate: "Cents paid per kilometre driven",
  mileageExcludesFuel: "Whether a day with mileage rules out claiming fuel",
};

export function paramNames(kind: PolicyKind): ParamName[] {
  return kind === "store" ? STORE_PARAM_NAMES : EXPENSE_PARAM_NAMES;
}

function specFor(kind: PolicyKind, name: string): ValueSpec | undefined {
  const specs: Record<string, ValueSpec> = kind === "store" ? STORE_PARAM_SPECS : EXPENSE_PARAM_SPECS;
  return Object.hasOwn(specs, name) ? specs[name] : undefined;
}

export function isParamName(kind: PolicyKind, name: string): name is ParamName {
  return specFor(kind, name) !== undefined;
}

/** Returns an error sentence, or null when the value is acceptable. `null` (silence) is always acceptable. */
export function validateParamValue(kind: PolicyKind, name: string, value: unknown): string | null {
  const spec = specFor(kind, name);
  if (!spec) return `${name} is not a ${kind} parameter.`;
  if (value === null) return null;
  switch (spec.type) {
    case "int":
      return isInt(value, spec.min, spec.max)
        ? null
        : `${name} must be a whole number from ${spec.min} to ${spec.max}.`;
    case "bool":
      return typeof value === "boolean" ? null : `${name} must be true or false.`;
    case "enum":
      return typeof value === "string" && spec.values.includes(value)
        ? null
        : `${name} must be one of ${spec.values.join(", ")}.`;
  }
}

/** Checks the whole model at runtime, because it may come from a model or a request body. */
export function validatePolicy(policy: unknown): string[] {
  if (!isRecord(policy)) return ["The policy must be an object."];
  const kind = policy.kind;
  if (kind !== "store" && kind !== "expense") return ["The policy kind must be store or expense."];
  const params = policy.params;
  if (!isRecord(params)) return ["The policy has no parameters."];
  const errors: string[] = [];
  for (const name of paramNames(kind)) {
    const p = params[name];
    if (!isRecord(p)) {
      errors.push(`${name} is missing.`);
      continue;
    }
    const error = validateParamValue(kind, name, p.value);
    if (error) errors.push(error);
    if (p.quote !== null && typeof p.quote !== "string") errors.push(`${name} has an invalid quote.`);
  }
  return errors;
}

function silent<T>(): Param<T> {
  return { value: null, quote: null };
}

function emptyStoreParams(): StoreParams {
  return {
    returnWindowDays: silent(),
    returnRequiresUnused: silent(),
    restockingFeePct: silent(),
    refundMethod: silent(),
    refundBasis: silent(),
    couponPct: silent(),
    couponMinSpend: silent(),
    couponLimit: silent(),
    couponsStackable: silent(),
    couponProratedOnReturn: silent(),
    referralReward: silent(),
    referralLimitPerPerson: silent(),
    referralNeedsKeptPurchase: silent(),
    selfReferralBlocked: silent(),
    giftWithPurchaseValue: silent(),
    giftMinSpend: silent(),
    giftReturnRequired: silent(),
    priceAdjustDays: silent(),
    priceAdjustBlocksReturn: silent(),
  };
}

function emptyExpenseParams(): ExpenseParams {
  return {
    receiptThreshold: silent(),
    approvalThreshold: silent(),
    splitClaimsAggregated: silent(),
    perDiem: silent(),
    perDiemExcludesMealClaims: silent(),
    mealCap: silent(),
    duplicateCheck: silent(),
    claimWindowDays: silent(),
    mileageRate: silent(),
    mileageExcludesFuel: silent(),
  };
}

/** A policy that says nothing: every parameter is silent. */
export function emptyPolicy(kind: PolicyKind): PolicyModel {
  return kind === "store"
    ? { kind: "store", params: emptyStoreParams() }
    : { kind: "expense", params: emptyExpenseParams() };
}

type LooseParams = Record<string, Param<ParamValue>>;

function loose(policy: PolicyModel): LooseParams {
  return policy.params as unknown as LooseParams;
}

export function getParamValue(policy: PolicyModel, name: ParamName): ParamValue {
  const p = loose(policy)[name];
  return p ? p.value : null;
}

/** Returns a copy with one parameter replaced. The caller is responsible for validating the value. */
export function withParam(policy: PolicyModel, name: ParamName, value: ParamValue, quote: string | null): PolicyModel {
  const params: LooseParams = { ...loose(policy), [name]: { value, quote } };
  return { kind: policy.kind, params } as unknown as PolicyModel;
}

/** Builds a policy from plain values, mostly for samples and tests. Values are not validated. */
export function policyWith(kind: PolicyKind, values: Partial<Record<ParamName, ParamValue>>): PolicyModel {
  let policy = emptyPolicy(kind);
  for (const name of paramNames(kind)) {
    const value = values[name];
    if (value !== undefined) policy = withParam(policy, name, value, null);
  }
  return policy;
}

// Small helpers shared by the simulators.

export interface Outcome {
  accepted: boolean;
  reason: string;
  decidedBy: ParamName | null;
}

export function accept(reason: string, decidedBy: ParamName | null): Outcome {
  return { accepted: true, reason, decidedBy };
}

export function reject(reason: string, decidedBy: ParamName | null): Outcome {
  return { accepted: false, reason, decidedBy };
}

export function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export function isInt(x: unknown, min: number, max: number): x is number {
  return typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
}

export function isLabel(x: unknown): x is string {
  return typeof x === "string" && x.length > 0 && x.length <= 40;
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}
