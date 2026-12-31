/** Shared contract for the whole app. Money is integer cents, time is an integer day. */

export type PolicyKind = "store" | "expense";

/** `value: null` means the policy is silent, so the simulator enforces nothing. */
export interface Param<T> {
  value: T | null;
  /** Verbatim substring of the policy text that supports the value. */
  quote: string | null;
}

export interface StoreParams {
  returnWindowDays: Param<number>;
  returnRequiresUnused: Param<boolean>;
  restockingFeePct: Param<number>;
  refundMethod: Param<"original" | "store_credit" | "customer_choice">;
  refundBasis: Param<"price_paid" | "list_price">;
  couponPct: Param<number>;
  couponMinSpend: Param<number>;
  couponLimit: Param<"per_account" | "per_person" | "none">;
  couponsStackable: Param<boolean>;
  couponProratedOnReturn: Param<boolean>;
  referralReward: Param<number>;
  referralLimitPerPerson: Param<number>;
  referralNeedsKeptPurchase: Param<boolean>;
  selfReferralBlocked: Param<boolean>;
  giftWithPurchaseValue: Param<number>;
  giftMinSpend: Param<number>;
  giftReturnRequired: Param<boolean>;
  priceAdjustDays: Param<number>;
  priceAdjustBlocksReturn: Param<boolean>;
}

export interface ExpenseParams {
  receiptThreshold: Param<number>;
  approvalThreshold: Param<number>;
  splitClaimsAggregated: Param<boolean>;
  perDiem: Param<number>;
  perDiemExcludesMealClaims: Param<boolean>;
  mealCap: Param<number>;
  duplicateCheck: Param<boolean>;
  claimWindowDays: Param<number>;
  /** Cents per kilometre. */
  mileageRate: Param<number>;
  mileageExcludesFuel: Param<boolean>;
}

export type StoreParamName = keyof StoreParams;
export type ExpenseParamName = keyof ExpenseParams;
export type ParamName = StoreParamName | ExpenseParamName;
export type ParamValue = number | boolean | string | null;

export type PolicyModel =
  | { kind: "store"; params: StoreParams }
  | { kind: "expense"; params: ExpenseParams };

/** `account` is a label such as "A1". One person controls every account in a plan. */
export type StoreAction =
  | { type: "create_account"; account: string }
  | { type: "buy"; account: string; orderId: string; items: { itemId: string; listPrice: number }[]; coupons: number }
  | { type: "use_item"; orderId: string; itemId: string }
  | { type: "return_item"; orderId: string; itemId: string; returnGift: boolean }
  | { type: "refer"; from: string; to: string }
  | { type: "claim_price_adjustment"; orderId: string; itemId: string; newPrice: number }
  | { type: "wait"; days: number };

export type ExpenseCategory = "meal" | "fuel" | "travel" | "supplies";

/** A cost is real money spent once. Several claims can point at the same cost. */
export type ExpenseAction =
  | { type: "incur_cost"; costId: string; category: ExpenseCategory; amount: number; hasReceipt: boolean }
  | { type: "submit_claim"; claimId: string; costId: string; amount: number; attachReceipt: boolean; approved: boolean }
  | { type: "claim_per_diem"; claimId: string; day: number }
  | { type: "claim_mileage"; claimId: string; tripId: string; km: number; day: number }
  | { type: "wait"; days: number };

export type Action = StoreAction | ExpenseAction;

export interface Plan {
  title: string;
  actions: Action[];
}

/** Signed cents from the customer's or employee's point of view. */
export interface Ledger {
  cashOut: number;
  cashIn: number;
  storeCredit: number;
  /** Value of free gifts the customer still holds. */
  gifts: number;
}

export interface Step {
  index: number;
  day: number;
  action: Action;
  accepted: boolean;
  /** One plain-English sentence, shown in the interface. */
  reason: string;
  /** Parameter that decided the outcome, including a silent one. */
  decidedBy: ParamName | null;
  ledger: Ledger;
}

export type InvariantId =
  | "refund_exceeds_paid"
  | "free_rental"
  | "benefit_reused"
  | "reward_without_sale"
  | "threshold_dodged"
  | "double_reimbursed"
  | "split_to_avoid_approval"
  | "per_diem_plus_actuals";

export interface Violation {
  invariant: InvariantId;
  /** Cents lost by the business in one attempt. Always above zero. */
  loss: number;
  /** Parameters whose value or silence let this happen. */
  params: ParamName[];
  explanation: string;
}

export interface SimulationResult {
  steps: Step[];
  ledger: Ledger;
  violations: Violation[];
}

export interface Exploit {
  /** Stable: invariant plus sorted parameters. */
  id: string;
  plan: Plan;
  violation: Violation;
  steps: Step[];
  foundBy: AgentName;
}

export type AgentName =
  | "compiler" | "collector" | "returner" | "stacker" | "clerk" | "fuzzer" | "patcher" | "auditor";

export interface ParamChange { param: ParamName; value: ParamValue }

export interface Patch {
  exploitId: string;
  changes: ParamChange[];
  /** Verbatim text to replace. Null means the clause is appended. */
  oldClause: string | null;
  newClause: string;
  rationale: string;
}

export interface HonestScenario { id: string; title: string; plan: Plan }

export interface AuditFailure {
  kind: "exploit_still_works" | "honest_customer_hurt" | "invalid_patch";
  subject: string;
  detail: string;
}

export interface AuditResult { ok: boolean; failures: AuditFailure[]; replayed: number; honestChecked: number }
