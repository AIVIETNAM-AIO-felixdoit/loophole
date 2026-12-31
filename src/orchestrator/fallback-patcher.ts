import type { AuditFailure, Exploit, InvariantId, ParamName, ParamValue, Patch, PolicyModel } from "@/engine/types";
import { sentencesAround } from "@/orchestrator/policy-text";
import { getParam, isParamOf } from "@/orchestrator/schemas";

interface Fix {
  value: ParamValue;
  clause: string;
  /** "silent": only fill a gap. "lower": only when the current number is higher. Default: any other value. */
  mode?: "silent" | "lower";
  /** Rewords a sentence that would contradict the new rule. Returns it unchanged when nothing matches. */
  rewrite?: (sentence: string) => string;
}

function fixApplies(fix: Fix, current: ParamValue): boolean {
  if (current === fix.value) return false;
  if (fix.mode === "silent") return current === null;
  if (fix.mode === "lower") return current === null || (typeof current === "number" && typeof fix.value === "number" && current > fix.value);
  return true;
}

/** One tightening per parameter, worded so honest customers keep what they had. */
const FIXES: Partial<Record<ParamName, Fix>> = {
  returnWindowDays: { value: 30, mode: "silent", clause: "Returns are accepted within 30 days of purchase." },
  returnRequiresUnused: {
    value: true,
    clause: "Returned items must be unused and in their original condition, with tags and packaging.",
    rewrite: (s) =>
      /\b(opened|used|worn|washed|tried)\b/i.test(s)
        ? "Returned items must be unused and in their original condition, with all accessories and packaging."
        : s,
  },
  refundBasis: {
    value: "price_paid",
    clause: "Refunds are for the amount actually paid for the item, after any discount.",
    rewrite: (s) =>
      s.replace(/\b(?:(?:the |each |an )?item's |the |its )?(?:full )?(?:original|list|listed|full|ticket|retail|regular|sticker) price\b/i, "the price you paid after any discount"),
  },
  couponLimit: {
    value: "per_person",
    clause: "Welcome offers are limited to one per person, however many accounts they hold.",
    rewrite: (s) => s.replace(/\bper (?:customer )?account\b/i, "per person, however many accounts they hold,").replace(/,(?=[.!?]|$)/, ""),
  },
  couponsStackable: { value: false, clause: "Only one discount can be used per order." },
  couponProratedOnReturn: {
    value: true,
    clause:
      "If part of a discounted order is returned and the rest no longer meets the minimum spend, the discount is deducted from the refund.",
  },
  referralLimitPerPerson: {
    value: 5,
    mode: "lower",
    clause: "Each customer can earn referral rewards for up to 5 friends.",
    rewrite: (s) => s.replace(/\b(up to|maximum of|limit of|at most)\s+\d+/i, (_m, lead: string) => `${lead} 5`),
  },
  referralNeedsKeptPurchase: {
    value: true,
    clause: "Referral rewards are paid once the friend's first order has passed the return window without being returned.",
  },
  selfReferralBlocked: {
    value: true,
    clause: "You cannot refer yourself or another account you own or control.",
  },
  giftReturnRequired: {
    value: true,
    clause: "If a return takes an order below the free-gift minimum, the gift must be returned or its value is deducted from the refund.",
  },
  priceAdjustBlocksReturn: {
    value: true,
    clause: "Items that received a price adjustment can be exchanged but not refunded.",
  },
  receiptThreshold: {
    value: 2500,
    mode: "lower",
    clause: "Every expense over $25 needs an itemised receipt.",
    // A function replacement, so "$2" is not read as a capture group.
    rewrite: (s) => s.replace(/[$£€]\s?\d[\d,]*(?:\.\d{1,2})?/, () => "$25"),
  },
  splitClaimsAggregated: {
    value: true,
    clause: "Claims for the same cost, vendor or trip are added together when checking approval and receipt limits.",
  },
  perDiemExcludesMealClaims: {
    value: true,
    clause: "On a day you claim the daily allowance, meals for that day cannot also be claimed.",
  },
  duplicateCheck: {
    value: true,
    clause: "Each cost can be reimbursed once; claims are matched against earlier claims before payment.",
  },
  claimWindowDays: { value: 60, mode: "silent", clause: "Claims must be submitted within 60 days of the expense." },
  mileageExcludesFuel: {
    value: true,
    clause: "The mileage rate covers fuel and all running costs, so fuel for the same trip cannot be claimed.",
  },
};

/** Parameters to try, most likely cause first. */
export const INVARIANT_PARAMS: Readonly<Record<InvariantId, readonly ParamName[]>> = {
  refund_exceeds_paid: ["refundBasis", "priceAdjustBlocksReturn", "couponProratedOnReturn"],
  free_rental: ["returnRequiresUnused", "returnWindowDays"],
  benefit_reused: ["couponLimit", "selfReferralBlocked", "referralLimitPerPerson", "couponsStackable"],
  reward_without_sale: ["referralNeedsKeptPurchase", "giftReturnRequired", "selfReferralBlocked"],
  threshold_dodged: ["couponProratedOnReturn", "giftReturnRequired"],
  double_reimbursed: ["duplicateCheck", "mileageExcludesFuel", "perDiemExcludesMealClaims", "receiptThreshold"],
  split_to_avoid_approval: ["splitClaimsAggregated"],
  per_diem_plus_actuals: ["perDiemExcludesMealClaims"],
};

/** The only parameters a patch for `exploit` may change: those the violation names, then the invariant's candidates. */
export function allowedPatchParams(exploit: Exploit): ParamName[] {
  return [...new Set<ParamName>([...exploit.violation.params, ...INVARIANT_PARAMS[exploit.violation.invariant]])];
}

export interface TemplatePatchInput {
  exploit: Exploit;
  policy: PolicyModel;
  policyText: string;
  /** 1-based. */
  attempt: number;
  lastFailures: AuditFailure[];
}

/**
 * Picks parameters to tighten. Attempt n widens the patch to the first n candidates,
 * except after an honest customer was hurt, when it swaps to the n-th candidate alone.
 * Returns null when nothing is left to tighten.
 */
export function templatePatch({ exploit, policy, policyText, attempt, lastFailures }: TemplatePatchInput): Patch | null {
  const ordered = allowedPatchParams(exploit);
  const candidates = ordered.filter((p) => {
    const fix = FIXES[p];
    return fix !== undefined && isParamOf(policy.kind, p) && fixApplies(fix, getParam(policy, p)?.value ?? null);
  });
  if (candidates.length === 0) return null;

  const hurt = lastFailures.some((f) => f.kind === "honest_customer_hurt");
  const n = Math.max(1, attempt);
  const chosen = hurt ? candidates.slice(n - 1, n) : candidates.slice(0, Math.min(n, candidates.length));
  if (chosen.length === 0) return null;

  const fixes = chosen.map((p) => ({ param: p, fix: FIXES[p] })).filter((x): x is { param: ParamName; fix: Fix } => !!x.fix);
  const quoteOf = (p: ParamName): string | null => getParam(policy, p)?.quote ?? null;
  // The anchor is the whole sentence (or sentences) holding the first quote, so the clause edit lines up with sentences.
  const anchorQuote = chosen.map(quoteOf).find((q): q is string => !!q && policyText.includes(q)) ?? null;
  const anchor = anchorQuote ? sentencesAround(policyText, anchorQuote) : null;
  let sentence = anchor ?? "";
  const additions: string[] = [];
  for (const { param, fix } of fixes) {
    const quote = quoteOf(param);
    const inAnchor = anchor !== null && quote !== null && anchor.includes(quote);
    const reworded = inAnchor ? (fix.rewrite?.(sentence) ?? sentence) : sentence;
    if (reworded === sentence) additions.push(fix.clause);
    else sentence = reworded;
  }

  return {
    exploitId: exploit.id,
    changes: fixes.map((x) => ({ param: x.param, value: x.fix.value })),
    oldClause: anchor,
    newClause: [sentence, ...additions].filter(Boolean).join(" "),
    rationale: "Standard wording for this kind of loophole, from the built-in templates.",
  };
}
