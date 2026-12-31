import { describe, expect, it } from "vitest";
import { emptyPolicy, policyWith, simulate } from "@/engine";
import type { Action } from "@/engine/types";

const run = (policy: Parameters<typeof simulate>[0], actions: Action[]) =>
  simulate(policy, { title: "t", actions }).violations.map((v) => v.invariant);

describe("oracle does not raise false alarms", () => {
  const twoCoupons: Action[] = [
    { type: "create_account", account: "A1" },
    { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 5000 }], coupons: 1 },
    { type: "buy", account: "A1", orderId: "O2", items: [{ itemId: "I1", listPrice: 5000 }], coupons: 1 },
  ];

  it("allows coupon reuse when the policy states there is no limit, but not when it is silent", () => {
    expect(run(policyWith("store", { couponPct: 10, couponLimit: "none" }), twoCoupons)).toEqual([]);
    expect(run(policyWith("store", { couponPct: 10 }), twoCoupons)).toEqual(["benefit_reused"]);
  });

  it("counts a repeated claim once, as a double payment and not also as a split", () => {
    const policy = policyWith("expense", { approvalThreshold: 5000 });
    const claim = (claimId: string, amount: number): Action =>
      ({ type: "submit_claim", claimId, costId: "C1", amount, attachReceipt: true, approved: false });
    const cost = (amount: number): Action => ({ type: "incur_cost", costId: "C1", category: "travel", amount, hasReceipt: true });
    expect(run(policy, [cost(4000), claim("K1", 4000), claim("K2", 4000)])).toEqual(["double_reimbursed"]);
    expect(run(policy, [cost(8000), claim("K1", 4000), claim("K2", 4000)])).toEqual(["split_to_avoid_approval"]);
  });

  it("finds nothing when nothing happens", () => {
    expect(run(emptyPolicy("store"), [])).toEqual([]);
  });
});
