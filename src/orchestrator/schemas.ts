import { z } from "zod";
import type {
  ExpenseParamName,
  ExpenseParams,
  Param,
  ParamName,
  ParamValue,
  Plan,
  PolicyKind,
  PolicyModel,
  StoreParamName,
  StoreParams,
} from "@/engine/types";
import { LlmError, type GenerateRequest, type LlmErrorKind, type LlmRole, type StructuredGenerator } from "@/llm/generate";

export const MAX_POLICY_CHARS = 8000;
/** Fixes add wording, so a patched policy may grow past the input limit. */
export const MAX_PATCHED_CHARS = 14_000;
export const MAX_PLAN_ACTIONS = 14;
export const MAX_PLANS_PER_ATTACKER = 4;

/** What the orchestrator needs from the model layer: the real generator or a scripted fake. */
export type ModelClient = Pick<StructuredGenerator, "generateStructured">;
export type { GenerateRequest, LlmRole };

export interface CompileResult {
  model: PolicyModel;
  droppedQuotes: string[];
}

// ---------- Parameter specs ----------

export type ValueSpec =
  | { type: "int"; min: number; max: number; hint: string }
  | { type: "bool"; hint: string }
  | { type: "enum"; values: readonly string[]; hint: string };

// Ranges match src/engine/params.ts (MAX_CENTS = 10,000,000).
const money = (hint: string): ValueSpec => ({ type: "int", min: 0, max: 10_000_000, hint: `${hint} (integer cents)` });
const days = (hint: string): ValueSpec => ({ type: "int", min: 0, max: 3650, hint: `${hint} (days)` });
const pct = (hint: string): ValueSpec => ({ type: "int", min: 0, max: 100, hint: `${hint} (whole percent, 15 means 15%)` });
const count = (hint: string): ValueSpec => ({ type: "int", min: 0, max: 10_000, hint });
const bool = (hint: string): ValueSpec => ({ type: "bool", hint });
const oneOf = (values: readonly string[], hint: string): ValueSpec => ({ type: "enum", values, hint });

export const STORE_PARAM_SPECS: Readonly<Record<StoreParamName, ValueSpec>> = {
  returnWindowDays: days("How long after purchase a return is accepted; 0 only when the policy accepts no returns on any item, such as all sales final"),
  returnRequiresUnused: bool("true if returned items must be unused, unworn or unopened"),
  restockingFeePct: pct("Fee kept back from a refund"),
  refundMethod: oneOf(["original", "store_credit", "customer_choice"], "How refunds are paid"),
  refundBasis: oneOf(["price_paid", "list_price"], "Refund is the price paid after discounts, or the full list price"),
  couponPct: pct("New-customer or welcome discount"),
  couponMinSpend: money("Minimum order total for the discount"),
  couponLimit: oneOf(["per_account", "per_person", "none"], "How often the discount can be used"),
  couponsStackable: bool("true if several discounts can be combined on one order"),
  couponProratedOnReturn: bool("true if the discount is recalculated or clawed back when part of an order is returned"),
  referralReward: money("Reward paid to the person who refers"),
  referralLimitPerPerson: { type: "int", min: 0, max: 1000, hint: "Maximum number of referral rewards per person" },
  referralNeedsKeptPurchase: bool("true if the reward requires the friend's purchase to be kept, not returned"),
  selfReferralBlocked: bool("true if referring yourself or your own accounts is forbidden"),
  giftWithPurchaseValue: money("Value of a free gift with purchase"),
  giftMinSpend: money("Order total needed to get the free gift"),
  giftReturnRequired: bool("true if the gift must be returned or paid for when the order is returned"),
  priceAdjustDays: days("How long after purchase a price drop is refunded"),
  priceAdjustBlocksReturn: bool("true if an item that got a price adjustment can no longer be refunded"),
};

export const EXPENSE_PARAM_SPECS: Readonly<Record<ExpenseParamName, ValueSpec>> = {
  receiptThreshold: money("Claims above this amount need a receipt"),
  approvalThreshold: money("Claims above this amount need manager approval"),
  splitClaimsAggregated: bool("true if several claims for one cost are added together for thresholds"),
  perDiem: money("Daily allowance for food and incidentals"),
  perDiemExcludesMealClaims: bool("true if meals cannot also be claimed on a day the per diem is paid"),
  mealCap: money("Maximum amount for one meal claim"),
  duplicateCheck: bool("true if each cost can only be reimbursed once"),
  claimWindowDays: days("How long after the cost a claim can be submitted"),
  mileageRate: count("Mileage rate in integer cents per kilometre"),
  mileageExcludesFuel: bool("true if fuel cannot also be claimed for a trip paid by mileage"),
};

function specsFor(kind: PolicyKind): Readonly<Record<string, ValueSpec>> {
  return kind === "store" ? STORE_PARAM_SPECS : EXPENSE_PARAM_SPECS;
}

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

export function isStoreParam(name: string): name is StoreParamName {
  return hasOwn(STORE_PARAM_SPECS, name);
}

export function isExpenseParam(name: string): name is ExpenseParamName {
  return hasOwn(EXPENSE_PARAM_SPECS, name);
}

export function isParamOf(kind: PolicyKind, name: string): name is ParamName {
  return kind === "store" ? isStoreParam(name) : isExpenseParam(name);
}

export function paramNamesFor(kind: PolicyKind): ParamName[] {
  return Object.keys(specsFor(kind)).filter((n): n is ParamName => isParamOf(kind, n));
}

/** Returns the checked value, `null` for silence, or `undefined` when the value is invalid. */
export function coerceValue(kind: PolicyKind, name: ParamName, raw: unknown): ParamValue | undefined {
  if (!isParamOf(kind, name)) return undefined;
  if (raw === null) return null;
  const spec = specsFor(kind)[name];
  if (spec.type === "int") {
    if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
    const n = Math.round(raw);
    return n < spec.min || n > spec.max ? undefined : n;
  }
  if (spec.type === "bool") return typeof raw === "boolean" ? raw : undefined;
  return typeof raw === "string" && spec.values.includes(raw) ? raw : undefined;
}

export function getParam(model: PolicyModel, name: ParamName): Param<ParamValue> | undefined {
  if (model.kind === "store") return isStoreParam(name) ? model.params[name] : undefined;
  return isExpenseParam(name) ? model.params[name] : undefined;
}

/** Callers must pass a value already checked with `coerceValue`. */
export function withParam(model: PolicyModel, name: ParamName, value: ParamValue, quote: string | null): PolicyModel {
  const param: Param<ParamValue> = { value, quote: value === null ? null : quote };
  if (model.kind === "store") {
    if (!isStoreParam(name)) return model;
    return { kind: "store", params: { ...model.params, [name]: param } as StoreParams };
  }
  if (!isExpenseParam(name)) return model;
  return { kind: "expense", params: { ...model.params, [name]: param } as ExpenseParams };
}

export function paramGuide(kind: PolicyKind): string {
  return Object.entries(specsFor(kind))
    .map(([name, spec]) => {
      const type = spec.type === "enum" ? spec.values.map((v) => JSON.stringify(v)).join(" | ") : spec.type === "bool" ? "boolean" : "integer";
      return `- ${name} (${type}): ${spec.hint}`;
    })
    .join("\n");
}

/** Values only. Quotes come from untrusted text, so they stay out of attacker prompts. */
export function describeValues(model: PolicyModel): string {
  return paramNamesFor(model.kind)
    .map((name) => {
      const value = getParam(model, name)?.value ?? null;
      return `- ${name}: ${value === null ? "silent (not enforced)" : JSON.stringify(value)}`;
    })
    .join("\n");
}

// ---------- Model output schemas ----------

const id = z.string().min(1).max(40);
const cents = z.number().int().min(0).max(10_000_000);
const paramValueSchema = z.union([z.number(), z.boolean(), z.string(), z.null()]);

export const compilerOutputSchema = z.object({
  params: z
    .array(z.object({ name: z.string(), value: paramValueSchema, quote: z.string().nullable() }))
    .max(40),
});
export type CompilerOutput = z.infer<typeof compilerOutputSchema>;

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create_account"), account: id }),
  z.object({
    type: z.literal("buy"),
    account: id,
    orderId: id,
    items: z.array(z.object({ itemId: id, listPrice: cents.min(1) })).min(1).max(10),
    coupons: z.number().int().min(0).max(5),
  }),
  z.object({ type: z.literal("use_item"), orderId: id, itemId: id }),
  z.object({ type: z.literal("return_item"), orderId: id, itemId: id, returnGift: z.boolean() }),
  z.object({ type: z.literal("refer"), from: id, to: id }),
  z.object({ type: z.literal("claim_price_adjustment"), orderId: id, itemId: id, newPrice: cents }),
  z.object({ type: z.literal("wait"), days: z.number().int().min(1).max(3650) }),
  z.object({
    type: z.literal("incur_cost"),
    costId: id,
    category: z.enum(["meal", "fuel", "travel", "supplies"]),
    amount: cents,
    hasReceipt: z.boolean(),
  }),
  z.object({
    type: z.literal("submit_claim"),
    claimId: id,
    costId: id,
    amount: cents,
    attachReceipt: z.boolean(),
    approved: z.boolean(),
  }),
  z.object({ type: z.literal("claim_per_diem"), claimId: id, day: z.number().int().min(0).max(400) }),
  z.object({
    type: z.literal("claim_mileage"),
    claimId: id,
    tripId: id,
    km: z.number().int().min(0).max(5000),
    day: z.number().int().min(0).max(400),
  }),
]);

export const planSchema = z.object({
  title: z.string().min(1).max(160),
  actions: z.array(actionSchema).min(1).max(MAX_PLAN_ACTIONS),
});

export const attackerOutputSchema = z.object({
  plans: z.array(planSchema).max(MAX_PLANS_PER_ATTACKER),
});
export type AttackerOutput = z.infer<typeof attackerOutputSchema>;

const ID_MAX = 40;

/** Returns `base` or the first `base-2`, `base-3`, ... not in `used`, at most 40 characters. */
function freshId(base: string, used: ReadonlySet<string>): string {
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, ID_MAX - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

/**
 * Also proves at compile time that the schema output fits the engine's Plan type.
 * A repeated claimId is renamed, because the simulator refuses a reused claim id and the
 * model rarely means the same claim twice.
 */
export function toPlan(plan: z.infer<typeof planSchema>): Plan {
  const used = new Set<string>();
  const actions = plan.actions.map((action) => {
    if (action.type !== "submit_claim" && action.type !== "claim_per_diem" && action.type !== "claim_mileage") return action;
    const claimId = freshId(action.claimId, used);
    used.add(claimId);
    return claimId === action.claimId ? action : { ...action, claimId };
  });
  return { title: plan.title, actions };
}

/** Same cap as a new clause. Longer replacements can silently drop unrelated terms. */
export const MAX_CLAUSE_CHARS = 1200;

export const patcherOutputSchema = z.object({
  changes: z.array(z.object({ param: z.string(), value: paramValueSchema })).min(1).max(5),
  oldClause: z.string().max(MAX_CLAUSE_CHARS).nullable(),
  newClause: z.string().min(1).max(MAX_CLAUSE_CHARS),
  rationale: z.string().max(600),
});
export type PatcherOutput = z.infer<typeof patcherOutputSchema>;

/** Full detail for server logs only. Provider messages never contain keys, but can name hosts and status codes. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.slice(0, 200);
  return String(err).slice(0, 200);
}

/** Thrown when model output parses but fails our own checks. */
export class UnusableOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnusableOutputError";
  }
}

const LLM_ERROR_REASONS: Readonly<Record<LlmErrorKind, string>> = {
  timeout: "the model took too long to answer",
  rate_limited: "the model provider is limiting requests",
  http: "the model provider returned an error",
  network: "the model provider could not be reached",
  bad_response: "the model provider sent an unreadable reply",
  schema: "the model's answer was not in the expected format",
  invalid_schema: "the model's answer was not in the expected format",
  circuit_open: "the model is paused after repeated failures",
  aborted: "the request was cancelled",
};

/** Fixed wording per error kind, safe to stream and store. Details go to `errorMessage` and the server log. */
export function publicReason(err: unknown): string {
  if (err instanceof LlmError) return LLM_ERROR_REASONS[err.kind];
  if (err instanceof UnusableOutputError) return "the model's answer failed our checks";
  if (err instanceof z.ZodError) return "the model's answer was not in the expected format";
  return "an unexpected error";
}
