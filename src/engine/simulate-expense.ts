import { accept, formatCents as $, isInt, isLabel, isRecord, MAX_CENTS, reject, type Outcome } from "@/engine/params";
import type { ExpenseAction, ExpenseCategory, ExpenseParams, Ledger, ParamName } from "@/engine/types";

export interface ClaimState { claimId: string; amount: number; paid: number; receipt: boolean; approved: boolean }

export interface CostState {
  costId: string;
  category: ExpenseCategory;
  amount: number;
  hasReceipt: boolean;
  day: number;
  /** Sum of accepted claim amounts, before any cap. */
  claimed: number;
  paid: number;
  claims: ClaimState[];
}

export interface DayPayment { claimId: string; day: number; amount: number }
export interface MileagePayment extends DayPayment { tripId: string }

export interface ExpenseState {
  day: number;
  ledger: Ledger;
  costs: Map<string, CostState>;
  claimIds: Set<string>;
  perDiems: DayPayment[];
  mileage: MileagePayment[];
}

type Of<T extends ExpenseAction["type"]> = Extract<ExpenseAction, { type: T }>;

const CATEGORIES: readonly string[] = ["meal", "fuel", "travel", "supplies"];

export function createExpenseState(): ExpenseState {
  return {
    day: 0,
    ledger: { cashOut: 0, cashIn: 0, storeCredit: 0, gifts: 0 },
    costs: new Map(),
    claimIds: new Set(),
    perDiems: [],
    mileage: [],
  };
}

export function isExpenseAction(x: unknown): x is ExpenseAction {
  if (!isRecord(x)) return false;
  switch (x.type) {
    case "incur_cost":
      return isLabel(x.costId) && typeof x.category === "string" && CATEGORIES.includes(x.category)
        && isInt(x.amount, 1, MAX_CENTS) && typeof x.hasReceipt === "boolean";
    case "submit_claim":
      return isLabel(x.claimId) && isLabel(x.costId) && isInt(x.amount, 1, MAX_CENTS)
        && typeof x.attachReceipt === "boolean" && typeof x.approved === "boolean";
    case "claim_per_diem":
      return isLabel(x.claimId) && isInt(x.day, 0, 3650);
    case "claim_mileage":
      return isLabel(x.claimId) && isLabel(x.tripId) && isInt(x.km, 1, 10_000) && isInt(x.day, 0, 3650);
    case "wait":
      return isInt(x.days, 1, 3650);
    default:
      return false;
  }
}

export function applyExpenseAction(p: ExpenseParams, s: ExpenseState, a: ExpenseAction): Outcome {
  switch (a.type) {
    case "incur_cost":
      if (s.costs.has(a.costId)) return reject(`Cost ${a.costId} already exists.`, null);
      s.costs.set(a.costId, {
        costId: a.costId, category: a.category, amount: a.amount, hasReceipt: a.hasReceipt,
        day: s.day, claimed: 0, paid: 0, claims: [],
      });
      s.ledger.cashOut += a.amount;
      return accept(`Spent ${$(a.amount)} on ${a.category}${a.hasReceipt ? " with a receipt" : " without a receipt"}.`, null);
    case "submit_claim":
      return submitClaim(p, s, a);
    case "claim_per_diem":
      return claimPerDiem(p, s, a);
    case "claim_mileage":
      return claimMileage(p, s, a);
    case "wait":
      s.day += a.days;
      return accept(`${a.days} day(s) passed.`, null);
  }
}

/** Meal money paid for costs incurred on a given day. */
export function mealPaidOn(s: ExpenseState, day: number): number {
  let total = 0;
  for (const c of s.costs.values()) if (c.category === "meal" && c.day === day) total += c.paid;
  return total;
}

function fuelPaidOn(s: ExpenseState, day: number): number {
  let total = 0;
  for (const c of s.costs.values()) if (c.category === "fuel" && c.day === day) total += c.paid;
  return total;
}

function submitClaim(p: ExpenseParams, s: ExpenseState, a: Of<"submit_claim">): Outcome {
  if (s.claimIds.has(a.claimId)) return reject(`Claim id ${a.claimId} was already used.`, null);
  const cost = s.costs.get(a.costId);
  if (!cost) return reject(`There is no cost ${a.costId}.`, null);
  const window = p.claimWindowDays.value;
  const age = s.day - cost.day;
  if (window !== null && age > window) {
    return reject(`The claim came ${age} days after the cost, past the ${window}-day limit.`, "claimWindowDays");
  }
  if (a.amount > cost.amount) return reject("A claim cannot be larger than the cost it is for.", null);
  const repeat = cost.claimed + a.amount > cost.amount;
  if (repeat && p.duplicateCheck.value === true) return reject("This cost has already been claimed.", "duplicateCheck");
  const aggregated = p.splitClaimsAggregated.value === true;
  const total = aggregated ? cost.claimed + a.amount : a.amount;
  const receipt = a.attachReceipt && cost.hasReceipt;
  const rt = p.receiptThreshold.value;
  if (rt !== null && total > rt && !receipt) {
    return reject(`Claims over ${$(rt)} need a receipt.`, a.amount <= rt ? "splitClaimsAggregated" : "receiptThreshold");
  }
  const at = p.approvalThreshold.value;
  if (at !== null && total > at && !a.approved) {
    return reject(`Claims over ${$(at)} need manager approval.`, a.amount <= at ? "splitClaimsAggregated" : "approvalThreshold");
  }
  const perDiemSameDay = cost.category === "meal" && s.perDiems.some((d) => d.day === cost.day);
  if (perDiemSameDay && p.perDiemExcludesMealClaims.value === true) {
    return reject("A per diem was already paid for that day, so meals cannot also be claimed.", "perDiemExcludesMealClaims");
  }
  const mileageSameDay = cost.category === "fuel" && s.mileage.some((m) => m.day === cost.day);
  if (mileageSameDay && p.mileageExcludesFuel.value === true) {
    return reject("Mileage was already paid for that day, so fuel cannot also be claimed.", "mileageExcludesFuel");
  }
  let pay = a.amount;
  let capped = false;
  const cap = p.mealCap.value;
  if (cost.category === "meal" && cap !== null) {
    const room = Math.max(0, cap - cost.paid);
    if (room === 0) return reject(`The ${$(cap)} meal cap is already used for this meal.`, "mealCap");
    if (pay > room) {
      pay = room;
      capped = true;
    }
  }
  const thresholdSet = rt !== null || at !== null;
  let decidedBy: ParamName | null = at !== null ? "approvalThreshold" : rt !== null ? "receiptThreshold" : null;
  if (repeat) decidedBy = "duplicateCheck";
  else if (cost.claims.length > 0 && thresholdSet) decidedBy = "splitClaimsAggregated";
  else if (perDiemSameDay) decidedBy = "perDiemExcludesMealClaims";
  else if (mileageSameDay) decidedBy = "mileageExcludesFuel";
  else if (capped) decidedBy = "mealCap";
  cost.claimed += a.amount;
  cost.paid += pay;
  cost.claims.push({ claimId: a.claimId, amount: a.amount, paid: pay, receipt, approved: a.approved });
  s.claimIds.add(a.claimId);
  s.ledger.cashIn += pay;
  const note = capped ? `, capped at the ${$(cap ?? 0)} meal limit` : "";
  return accept(`Claim ${a.claimId} paid ${$(pay)} for ${a.costId}${note}.`, decidedBy);
}

function claimPerDiem(p: ExpenseParams, s: ExpenseState, a: Of<"claim_per_diem">): Outcome {
  const rate = p.perDiem.value;
  if (rate === null || rate === 0) return reject("The policy has no per diem.", "perDiem");
  if (s.claimIds.has(a.claimId)) return reject(`Claim id ${a.claimId} was already used.`, null);
  if (a.day > s.day) return reject("A per diem cannot be claimed for a future day.", null);
  const window = p.claimWindowDays.value;
  if (window !== null && s.day - a.day > window) {
    return reject(`Day ${a.day} is past the ${window}-day claim limit.`, "claimWindowDays");
  }
  const repeat = s.perDiems.some((d) => d.day === a.day);
  if (repeat && p.duplicateCheck.value === true) return reject(`A per diem was already paid for day ${a.day}.`, "duplicateCheck");
  const meals = mealPaidOn(s, a.day) > 0;
  if (meals && p.perDiemExcludesMealClaims.value === true) {
    return reject(`Meals were already claimed for day ${a.day}, so no per diem is due.`, "perDiemExcludesMealClaims");
  }
  s.claimIds.add(a.claimId);
  s.perDiems.push({ claimId: a.claimId, day: a.day, amount: rate });
  s.ledger.cashIn += rate;
  const decidedBy: ParamName = repeat ? "duplicateCheck" : meals ? "perDiemExcludesMealClaims" : "perDiem";
  return accept(`Per diem of ${$(rate)} paid for day ${a.day}.`, decidedBy);
}

function claimMileage(p: ExpenseParams, s: ExpenseState, a: Of<"claim_mileage">): Outcome {
  const rate = p.mileageRate.value;
  if (rate === null || rate === 0) return reject("The policy pays no mileage.", "mileageRate");
  if (s.claimIds.has(a.claimId)) return reject(`Claim id ${a.claimId} was already used.`, null);
  if (a.day > s.day) return reject("Mileage cannot be claimed for a trip on a future day.", null);
  const window = p.claimWindowDays.value;
  if (window !== null && s.day - a.day > window) {
    return reject(`The trip on day ${a.day} is past the ${window}-day claim limit.`, "claimWindowDays");
  }
  const repeat = s.mileage.some((m) => m.tripId === a.tripId);
  if (repeat && p.duplicateCheck.value === true) return reject(`Trip ${a.tripId} was already claimed.`, "duplicateCheck");
  // The rule compares the day of the driving, not the day the claim is filed.
  const fuel = fuelPaidOn(s, a.day) > 0;
  if (fuel && p.mileageExcludesFuel.value === true) {
    return reject(`Fuel was already claimed for day ${a.day}, so mileage cannot also be paid.`, "mileageExcludesFuel");
  }
  const amount = a.km * rate;
  s.claimIds.add(a.claimId);
  s.mileage.push({ claimId: a.claimId, tripId: a.tripId, day: a.day, amount });
  s.ledger.cashIn += amount;
  const decidedBy: ParamName = repeat ? "duplicateCheck" : fuel ? "mileageExcludesFuel" : "mileageRate";
  return accept(`Mileage of ${a.km} km paid ${$(amount)} for trip ${a.tripId}.`, decidedBy);
}
