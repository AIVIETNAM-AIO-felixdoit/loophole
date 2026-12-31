import { describe, expect, it } from "vitest";
import { emptyPolicy, policyWith } from "@/engine/params";
import { simulate } from "@/engine/simulate";
import type { Action, PolicyModel, Violation } from "@/engine/types";

const run = (policy: PolicyModel, actions: Action[]): Violation[] => simulate(policy, { title: "t", actions }).violations;

const open: Action = { type: "create_account", account: "A1" };
const buy = (orderId: string, prices: number[], coupons = 0, account = "A1"): Action => ({
  type: "buy", account, orderId, coupons,
  items: prices.map((listPrice, i) => ({ itemId: `I${i + 1}`, listPrice })),
});
const ret = (orderId: string, itemId: string, returnGift = false): Action => ({ type: "return_item", orderId, itemId, returnGift });
const cost = (costId: string, category: "meal" | "travel" | "fuel", amount: number): Action =>
  ({ type: "incur_cost", costId, category, amount, hasReceipt: true });
const claim = (claimId: string, costId: string, amount: number): Action =>
  ({ type: "submit_claim", claimId, costId, amount, attachReceipt: true, approved: false });

describe("oracle: each invariant fires on its exploit and not on the honest near-miss", () => {
  it("refund_exceeds_paid via list-price refunds", () => {
    const plan = [open, buy("O1", [10000], 1), ret("O1", "I1")];
    const v = run(policyWith("store", { couponPct: 20, refundBasis: "list_price" }), plan);
    expect(v).toEqual([expect.objectContaining({ invariant: "refund_exceeds_paid", loss: 2000, params: ["refundBasis"] })]);
    expect(run(policyWith("store", { couponPct: 20, refundBasis: "price_paid" }), plan)).toEqual([]);
  });

  it("refund_exceeds_paid via a price adjustment followed by a return", () => {
    const plan: Action[] = [open, buy("O1", [10000]),
      { type: "claim_price_adjustment", orderId: "O1", itemId: "I1", newPrice: 6000 }, ret("O1", "I1")];
    const v = run(policyWith("store", { priceAdjustDays: 14 }), plan);
    expect(v).toEqual([expect.objectContaining({ invariant: "refund_exceeds_paid", loss: 4000, params: ["priceAdjustBlocksReturn"] })]);
    expect(run(policyWith("store", { priceAdjustDays: 14 }), plan.slice(0, 3))).toEqual([]);
  });

  it("free_rental", () => {
    const used: Action[] = [open, buy("O1", [10000]), { type: "use_item", orderId: "O1", itemId: "I1" }, ret("O1", "I1")];
    expect(run(emptyPolicy("store"), used)).toEqual([expect.objectContaining({ invariant: "free_rental", loss: 10000 })]);
    expect(run(emptyPolicy("store"), [open, buy("O1", [10000]), ret("O1", "I1")])).toEqual([]);
    expect(run(policyWith("store", { restockingFeePct: 20 }), used)).toEqual([]);
  });

  it("benefit_reused across accounts", () => {
    const plan: Action[] = [open, { type: "create_account", account: "A2" }, buy("O1", [10000], 1), buy("O2", [10000], 1, "A2")];
    const v = run(policyWith("store", { couponPct: 10, couponLimit: "per_account" }), plan);
    expect(v).toEqual([expect.objectContaining({ invariant: "benefit_reused", loss: 1000, params: ["couponLimit"] })]);
    expect(run(policyWith("store", { couponPct: 10, couponLimit: "per_person" }), plan)).toEqual([]);
    expect(run(policyWith("store", { couponPct: 10 }), [open, buy("O1", [10000], 1), buy("O2", [10000])])).toEqual([]);
  });

  it("benefit_reused via a self-referral", () => {
    const plan: Action[] = [open, { type: "create_account", account: "A2" }, { type: "refer", from: "A1", to: "A2" }, buy("O1", [5000], 0, "A2")];
    const v = run(policyWith("store", { referralReward: 1500 }), plan);
    expect(v).toEqual([expect.objectContaining({ invariant: "benefit_reused", loss: 1500, params: ["selfReferralBlocked"] })]);
    expect(run(policyWith("store", { referralReward: 1500, selfReferralBlocked: true }), plan)).toEqual([]);
  });

  it("reward_without_sale for a referral", () => {
    const referred: Action[] = [open, { type: "refer", from: "A1", to: "F1" }, buy("O1", [5000], 0, "F1")];
    const policy = policyWith("store", { referralReward: 1500 });
    expect(run(policy, [...referred, ret("O1", "I1")])).toEqual([
      expect.objectContaining({ invariant: "reward_without_sale", loss: 1500, params: ["referralNeedsKeptPurchase"] }),
    ]);
    expect(run(policy, referred)).toEqual([]);
    expect(run(policyWith("store", { referralReward: 1500, referralNeedsKeptPurchase: true }), [...referred, ret("O1", "I1")])).toEqual([]);
  });

  it("reward_without_sale for a gift", () => {
    const policy = policyWith("store", { giftWithPurchaseValue: 800 });
    expect(run(policy, [open, buy("O1", [5000]), ret("O1", "I1", false)])).toEqual([
      expect.objectContaining({ invariant: "reward_without_sale", loss: 800, params: ["giftReturnRequired"] }),
    ]);
    expect(run(policy, [open, buy("O1", [5000]), ret("O1", "I1", true)])).toEqual([]);
  });

  it("threshold_dodged", () => {
    const policy = policyWith("store", { couponPct: 10, couponMinSpend: 5000 });
    expect(run(policy, [open, buy("O1", [4000, 2000], 1), ret("O1", "I2")])).toEqual([
      expect.objectContaining({ invariant: "threshold_dodged", loss: 400, params: ["couponProratedOnReturn"] }),
    ]);
    expect(run(policy, [open, buy("O1", [6000, 2000], 1), ret("O1", "I2")])).toEqual([]);
    const prorated = policyWith("store", { couponPct: 10, couponMinSpend: 5000, couponProratedOnReturn: true });
    expect(run(prorated, [open, buy("O1", [4000, 2000], 1), ret("O1", "I2")])).toEqual([]);
  });

  it("double_reimbursed", () => {
    const once = [cost("C1", "travel", 3000), claim("K1", "C1", 3000)];
    expect(run(emptyPolicy("expense"), [...once, claim("K2", "C1", 3000)])).toEqual([
      expect.objectContaining({ invariant: "double_reimbursed", loss: 3000, params: ["duplicateCheck"] }),
    ]);
    expect(run(emptyPolicy("expense"), once)).toEqual([]);
  });

  it("split_to_avoid_approval", () => {
    const policy = policyWith("expense", { approvalThreshold: 10000 });
    expect(run(policy, [cost("C1", "travel", 15000), claim("K1", "C1", 7500), claim("K2", "C1", 7500)])).toEqual([
      expect.objectContaining({ invariant: "split_to_avoid_approval", loss: 5000, params: ["splitClaimsAggregated"] }),
    ]);
    expect(run(policy, [cost("C1", "travel", 8000), claim("K1", "C1", 4000), claim("K2", "C1", 4000)])).toEqual([]);
  });

  it("per_diem_plus_actuals", () => {
    const policy = policyWith("expense", { perDiem: 5000 });
    const meal = [cost("C1", "meal", 3000), claim("K1", "C1", 3000)];
    expect(run(policy, [...meal, { type: "claim_per_diem", claimId: "K2", day: 0 }])).toEqual([
      expect.objectContaining({ invariant: "per_diem_plus_actuals", loss: 3000, params: ["perDiemExcludesMealClaims"] }),
    ]);
    expect(run(policy, [...meal, { type: "wait", days: 1 }, { type: "claim_per_diem", claimId: "K2", day: 1 }])).toEqual([]);
  });
});

describe("oracle: ordinary use of a generous policy is never flagged", () => {
  const generous = policyWith("store", {
    couponPct: 25, couponLimit: "per_person", referralReward: 2000, giftWithPurchaseValue: 1000,
    priceAdjustDays: 30, restockingFeePct: 0,
  });

  it("one coupon, one normal return, one genuine referral, one price drop", () => {
    expect(run(generous, [open, buy("O1", [8000], 1)])).toEqual([]);
    expect(run(generous, [open, buy("O1", [8000]), { type: "wait", days: 5 }, ret("O1", "I1", true)])).toEqual([]);
    expect(run(generous, [open, { type: "refer", from: "A1", to: "F1" }, buy("O1", [8000], 1, "F1")])).toEqual([]);
    expect(run(generous, [open, buy("O1", [8000]), { type: "claim_price_adjustment", orderId: "O1", itemId: "I1", newPrice: 7000 }])).toEqual([]);
  });

  it("an ordinary expense claim", () => {
    const policy = policyWith("expense", { receiptThreshold: 2500, approvalThreshold: 50000, perDiem: 6000, mealCap: 5000 });
    expect(run(policy, [cost("C1", "meal", 4000), claim("K1", "C1", 4000)])).toEqual([]);
    expect(run(policy, [{ type: "claim_per_diem", claimId: "K1", day: 0 }])).toEqual([]);
  });
});
