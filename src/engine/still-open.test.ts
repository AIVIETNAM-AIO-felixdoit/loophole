import { describe, expect, it } from "vitest";
import { audit, exploitId, policyWith, simulate, stillOpen, withParam } from "@/engine";
import type { Exploit, Plan, PolicyModel } from "@/engine/types";

/** List-price refunds are the hole. The plan also happens to keep a free gift. */
const policy = policyWith("store", {
  returnWindowDays: 30, returnRequiresUnused: true, refundBasis: "list_price", couponPct: 10, couponLimit: "per_person",
  giftWithPurchaseValue: 2500, giftMinSpend: 10000,
});
const plan: Plan = {
  title: "Coupon in, list price out",
  actions: [
    { type: "create_account", account: "A1" },
    { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 15000 }], coupons: 1 },
    { type: "return_item", orderId: "O1", itemId: "I1", returnGift: false },
  ],
};

function exploitOn(p: PolicyModel): Exploit {
  const result = simulate(p, plan);
  const violation = result.violations.find((v) => v.invariant === "refund_exceeds_paid");
  if (!violation) throw new Error("the fixture no longer triggers the hole");
  return { id: exploitId(violation), plan, violation, steps: result.steps, foundBy: "returner" };
}

describe("a hole is closed only when the trick itself stops working", () => {
  it("is not fooled when an unrelated rule refuses the recorded plan", () => {
    const giftRule = withParam(policy, "giftReturnRequired", true, null);
    expect(simulate(giftRule, plan).violations).toEqual([]);
    expect(stillOpen(giftRule, [exploitOn(policy)])).toHaveLength(1);
    expect(audit(policy, giftRule, [exploitOn(policy)]).ok).toBe(false);
  });

  it("accepts the change that removes the cause", () => {
    const fixed = withParam(policy, "refundBasis", "price_paid", null);
    expect(stillOpen(fixed, [exploitOn(policy)])).toEqual([]);
    expect(audit(policy, fixed, [exploitOn(policy)]).ok).toBe(true);
  });
});
