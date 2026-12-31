import { describe, expect, it } from "vitest";
import { fuzz, policyWith } from "@/engine";

const invariants = (policy: Parameters<typeof fuzz>[0]) => fuzz(policy, { maxNodes: 4000 }).map((e) => e.violation.invariant);

describe("fuzzer edge cases", () => {
  it("treats zero price-adjustment days as no price adjustment", () => {
    const base = { returnWindowDays: 30, returnRequiresUnused: true, refundBasis: "price_paid" } as const;
    expect(invariants(policyWith("store", { ...base, priceAdjustDays: 0 }))).toEqual([]);
    expect(invariants(policyWith("store", { ...base, priceAdjustDays: 14 }))).toContain("refund_exceeds_paid");
  });

  it("finds repeated claims when every claim needs approval", () => {
    expect(invariants(policyWith("expense", { approvalThreshold: 0 }))).toContain("double_reimbursed");
    expect(invariants(policyWith("expense", { approvalThreshold: 0, duplicateCheck: true }))).toEqual([]);
  });

  it("finds the quiet tricks as well as the profitable ones", () => {
    const found = invariants(policyWith("store", {
      returnWindowDays: 30, refundBasis: "list_price", couponPct: 15, couponMinSpend: 8000, couponLimit: "per_account",
      giftWithPurchaseValue: 2500, giftMinSpend: 15000, priceAdjustDays: 14,
    }));
    expect(new Set(found)).toEqual(new Set(["refund_exceeds_paid", "free_rental", "benefit_reused", "reward_without_sale", "threshold_dodged"]));
  });
});
