import type { AgentName, InvariantId, Ledger, ParamName, Step } from "@/engine/types";
import { countExploits, type RunView } from "@/lib/run-state";
import type { Transport } from "@/lib/use-run";
import { NO_RULES_MESSAGE, type Phase } from "@/orchestrator/events";

const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const plain = new Intl.NumberFormat("en-US");

export function money(amount: number): string {
  return cents.format(amount / 100);
}

export function wholeMoney(amount: number): string {
  return dollars.format(Math.round(amount / 100));
}

export function signedMoney(amount: number): string {
  if (amount === 0) return money(0);
  return `${amount > 0 ? "+" : "\u2212"}${money(Math.abs(amount))}`;
}

export function count(n: number): string {
  return plain.format(n);
}

export function plural(n: number, one: string, many: string): string {
  return `${count(n)} ${n === 1 ? one : many}`;
}

export const PARAM_LABELS: Record<ParamName, string> = {
  returnWindowDays: "return window",
  returnRequiresUnused: "rule that returns must be unused",
  restockingFeePct: "restocking fee",
  refundMethod: "how refunds are paid",
  refundBasis: "amount a refund is based on",
  couponPct: "coupon discount",
  couponMinSpend: "coupon minimum spend",
  couponLimit: "coupon limit",
  couponsStackable: "rule on combining coupons",
  couponProratedOnReturn: "coupon on partial returns",
  referralReward: "referral reward",
  referralLimitPerPerson: "referral limit per person",
  referralNeedsKeptPurchase: "rule that referrals need a kept purchase",
  selfReferralBlocked: "rule against referring yourself",
  giftWithPurchaseValue: "free gift",
  giftMinSpend: "free gift minimum spend",
  giftReturnRequired: "rule that the gift comes back with a return",
  priceAdjustDays: "price adjustment window",
  priceAdjustBlocksReturn: "rule on returns after a price adjustment",
  receiptThreshold: "receipt threshold",
  approvalThreshold: "approval threshold",
  splitClaimsAggregated: "rule on split claims",
  perDiem: "daily allowance",
  perDiemExcludesMealClaims: "rule on daily allowance and meal claims",
  mealCap: "meal cap",
  duplicateCheck: "duplicate claim check",
  claimWindowDays: "claim deadline",
  mileageRate: "mileage rate",
  mileageExcludesFuel: "rule on mileage and fuel claims",
};

export const INVARIANT_LABELS: Record<InvariantId, string> = {
  refund_exceeds_paid: "Refund larger than what was paid",
  free_rental: "Used, then refunded in full",
  benefit_reused: "New-customer offer used more than once",
  reward_without_sale: "Reward kept after the sale was refunded",
  threshold_dodged: "Minimum spend dodged with a return",
  double_reimbursed: "One cost paid back twice",
  split_to_avoid_approval: "Claim split to stay under approval",
  per_diem_plus_actuals: "Daily allowance and meals paid for one day",
};

export const AGENTS: Record<AgentName, { name: string; role: string }> = {
  compiler: { name: "Compiler", role: "reads the policy into rules" },
  collector: { name: "Collector", role: "opens many accounts" },
  returner: { name: "Returner", role: "plays with refund timing" },
  stacker: { name: "Stacker", role: "combines benefits" },
  clerk: { name: "Clerk", role: "files expense claims" },
  fuzzer: { name: "Fuzzer", role: "searches combinations without a model" },
  patcher: { name: "Patcher", role: "rewrites clauses" },
  auditor: { name: "Auditor", role: "replays tricks and honest customers" },
};

/** What the person gained so far: money, credit and gifts received minus money paid. */
export function netGain(ledger: Ledger): number {
  // Runs saved before gifts were tracked have no gifts field.
  return ledger.cashIn + ledger.storeCredit + (ledger.gifts ?? 0) - ledger.cashOut;
}

export interface ReceiptLine {
  step: Step;
  /** Cents the person paid in this step. */
  pays: number;
  /** Cents, credit and gift value the person received in this step. */
  gets: number;
  balance: number;
}

const EMPTY_LEDGER: Ledger = { cashOut: 0, cashIn: 0, storeCredit: 0, gifts: 0 };

export function receiptLines(steps: Step[]): ReceiptLine[] {
  let prev = EMPTY_LEDGER;
  return steps.map((step) => {
    const dOut = step.ledger.cashOut - prev.cashOut;
    const dIn = step.ledger.cashIn - prev.cashIn;
    const dCredit = step.ledger.storeCredit - prev.storeCredit;
    const dGifts = (step.ledger.gifts ?? 0) - (prev.gifts ?? 0);
    prev = step.ledger;
    return {
      step,
      pays: Math.max(0, dOut) + Math.max(0, -dIn) + Math.max(0, -dCredit) + Math.max(0, -dGifts),
      gets: Math.max(0, dIn) + Math.max(0, dCredit) + Math.max(0, dGifts) + Math.max(0, -dOut),
      balance: netGain(step.ledger),
    };
  });
}

const PHASE_TEXT: Record<Phase, string> = {
  compiling: "Reading the policy",
  attacking: "Trying to game the policy",
  patching: "Writing fixes for what was found",
  verifying: "Replaying every exploit and honest customer against the fix",
  done: "Finished",
  failed: "Stopped",
};

/** One plain closing sentence once the check has ended, such as "Found 5 loopholes and closed all 5." */
/** The text held no rule the compiler knows, so the check never started. */
export const isUnreadable = (view: RunView): boolean => view.status === "failed" && view.error === NO_RULES_MESSAGE;

export function outcomeSentence(view: RunView, transport: Transport): string | null {
  const ended = view.status === "done" || view.status === "failed" || transport === "cancelled" || transport === "error";
  if (!ended || view.runId === null) return null;
  if (isUnreadable(view)) return "This text could not be checked.";
  const tally = countExploits(view);
  const found = view.status === "done" ? (view.found ?? tally.found) : tally.found;
  const closed = view.status === "done" ? (view.closed ?? tally.closed) : tally.closed;
  if (found === 0) return view.status === "done" ? "No loopholes found." : "No loopholes found before the check ended.";
  const what = `Found ${plural(found, "loophole", "loopholes")}`;
  if (closed === 0) return `${what}. None were closed.`;
  if (closed >= found) return found === 1 ? `${what} and closed it.` : `${what} and closed all ${count(found)}.`;
  const left = found - closed;
  return `${what} and closed ${count(closed)}. ${count(left)} ${left === 1 ? "is" : "are"} still open.`;
}

export function statusSentence(view: RunView, transport: Transport): string {
  const { found, closed } = countExploits(view);
  const tally = found === 0 ? "No loopholes proven" : `${plural(found, "loophole", "loopholes")} proven, ${count(closed)} closed`;
  if (transport === "connecting") return "Sending the policy.";
  if (view.status === "done") return `Finished. ${tally}.`;
  if (view.status === "failed") return `The check stopped early. ${tally}.`;
  if (transport === "cancelled") return `You stopped the check. ${tally} so far.`;
  if (transport === "error" && view.runId) return `The check did not finish. ${tally} so far.`;
  if (view.status === "idle" || !view.phase) return transport === "streaming" ? "Starting the check." : "";
  const round = view.phase === "attacking" && view.round > 0 ? `, round ${view.round}` : "";
  return `${PHASE_TEXT[view.phase]}${round}.`;
}
