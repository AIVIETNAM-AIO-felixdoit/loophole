import { describe, expect, it } from "vitest";
import { honestScenarios } from "@/engine/honest";
import { emptyPolicy, policyWith } from "@/engine/params";
import { simulate } from "@/engine/simulate";
import type { PolicyModel } from "@/engine/types";

const policies: [string, PolicyModel][] = [
  ["silent store", emptyPolicy("store")],
  ["silent expense", emptyPolicy("expense")],
  ["typical store", policyWith("store", {
    returnWindowDays: 30, returnRequiresUnused: true, restockingFeePct: 10, couponPct: 15, couponMinSpend: 6000,
    couponLimit: "per_person", couponProratedOnReturn: true, referralReward: 1500, referralNeedsKeptPurchase: true,
    giftWithPurchaseValue: 700, giftMinSpend: 6000, giftReturnRequired: true, priceAdjustDays: 14,
  })],
  ["typical expense", policyWith("expense", {
    receiptThreshold: 2500, approvalThreshold: 50000, splitClaimsAggregated: true, perDiem: 6000,
    perDiemExcludesMealClaims: true, mealCap: 5000, duplicateCheck: true, claimWindowDays: 60, mileageRate: 50,
  })],
];

describe("honestScenarios", () => {
  it.each(policies)("gives at least 8 scenarios with unique ids for a %s policy", (_name, policy) => {
    const scenarios = honestScenarios(policy);
    expect(scenarios.length).toBeGreaterThanOrEqual(8);
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
  });

  it.each(policies)("never flags an honest scenario under a %s policy", (_name, policy) => {
    for (const s of honestScenarios(policy)) {
      expect(simulate(policy, s.plan).violations, s.title).toEqual([]);
    }
  });

  it("is accepted end to end under a typical store policy", () => {
    const policy = policies[2][1];
    for (const s of honestScenarios(policy)) {
      expect(simulate(policy, s.plan).steps.every((step) => step.accepted), s.title).toBe(true);
    }
  });

  it("is accepted end to end under a typical expense policy", () => {
    const policy = policies[3][1];
    for (const s of honestScenarios(policy)) {
      expect(simulate(policy, s.plan).steps.every((step) => step.accepted), s.title).toBe(true);
    }
  });

  it("sizes scenarios from the policy's own numbers", () => {
    const short = honestScenarios(policyWith("store", { returnWindowDays: 10 }));
    const ret = short.find((s) => s.id === "store-return-unused");
    expect(ret?.plan.actions).toContainEqual({ type: "wait", days: 5 });
  });

  it("is deterministic", () => {
    expect(honestScenarios(policies[2][1])).toEqual(honestScenarios(policies[2][1]));
  });
});
