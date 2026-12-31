import { describe, expect, it } from "vitest";
import { DEFAULT_FUZZ_BUDGET, fuzz } from "@/engine/fuzz";
import { emptyPolicy, policyWith } from "@/engine/params";
import { simulate } from "@/engine/simulate";
import type { PolicyModel } from "@/engine/types";

const STRICT_STORE: PolicyModel = policyWith("store", {
  returnWindowDays: 30, returnRequiresUnused: true, restockingFeePct: 0, refundMethod: "original",
  refundBasis: "price_paid", couponPct: 10, couponMinSpend: 5000, couponLimit: "per_person",
  couponsStackable: false, couponProratedOnReturn: true, referralReward: 1000, referralLimitPerPerson: 3,
  referralNeedsKeptPurchase: true, selfReferralBlocked: true, giftWithPurchaseValue: 500, giftMinSpend: 5000,
  giftReturnRequired: true, priceAdjustDays: 14, priceAdjustBlocksReturn: true,
});

const STRICT_EXPENSE: PolicyModel = policyWith("expense", {
  receiptThreshold: 2500, approvalThreshold: 50000, splitClaimsAggregated: true, perDiem: 6000,
  perDiemExcludesMealClaims: true, mealCap: 5000, duplicateCheck: true, claimWindowDays: 60,
  mileageRate: 50, mileageExcludesFuel: true,
});

describe("fuzz", () => {
  it.each(["store", "expense"] as const)("finds a proven hole in a silent %s policy", (kind) => {
    const policy = emptyPolicy(kind);
    const found = fuzz(policy, DEFAULT_FUZZ_BUDGET);
    expect(found.length).toBeGreaterThan(0);
    for (const e of found) {
      expect(e.foundBy).toBe("fuzzer");
      expect(e.violation.loss).toBeGreaterThan(0);
      const replay = simulate(policy, e.plan);
      expect(replay.violations.some((v) => v.invariant === e.violation.invariant)).toBe(true);
    }
  });

  it("finds free rental in a silent store policy", () => {
    const found = fuzz(emptyPolicy("store"), DEFAULT_FUZZ_BUDGET);
    expect(found.map((e) => e.violation.invariant)).toContain("free_rental");
  });

  it("finds double reimbursement in a silent expense policy", () => {
    const found = fuzz(emptyPolicy("expense"), DEFAULT_FUZZ_BUDGET);
    expect(found.map((e) => e.violation.invariant)).toContain("double_reimbursed");
  });

  it("finds a split claim when only the approval threshold is stated", () => {
    const found = fuzz(policyWith("expense", { approvalThreshold: 10000, duplicateCheck: true }), DEFAULT_FUZZ_BUDGET);
    expect(found.map((e) => e.violation.invariant)).toContain("split_to_avoid_approval");
  });

  it.each([["store", STRICT_STORE], ["expense", STRICT_EXPENSE]] as const)(
    "finds nothing in a fully tightened %s policy",
    (_kind, policy) => {
      expect(fuzz(policy, DEFAULT_FUZZ_BUDGET)).toEqual([]);
    },
  );

  it("is deterministic and finishes within 2 seconds", () => {
    const policy = policyWith("store", { couponPct: 15, couponMinSpend: 6000, referralReward: 1500, giftWithPurchaseValue: 700 });
    const start = performance.now();
    const first = fuzz(policy, DEFAULT_FUZZ_BUDGET);
    expect(performance.now() - start).toBeLessThan(2000);
    expect(fuzz(policy, DEFAULT_FUZZ_BUDGET)).toEqual(first);
  });

  it("respects a zero budget", () => {
    expect(fuzz(emptyPolicy("store"), { maxNodes: 0 })).toEqual([]);
  });
});
