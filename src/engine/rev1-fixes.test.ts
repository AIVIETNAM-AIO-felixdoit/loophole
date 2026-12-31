import { describe, expect, it } from "vitest";
import { applyChanges, audit } from "@/engine/audit";
import { exploitId, minimise } from "@/engine/minimise";
import { emptyPolicy, policyWith } from "@/engine/params";
import { netGain, simulate } from "@/engine/simulate";
import { planVariants } from "@/engine/still-open";
import type { Action, ParamChange, Plan, PolicyModel, Violation } from "@/engine/types";

/** Regression tests for the findings in docs/.rev1.md. Each one fails on the code before the fix. */

const run = (policy: PolicyModel, actions: Action[]) => simulate(policy, { title: "t", actions });
const violations = (policy: PolicyModel, actions: Action[]): Violation[] => run(policy, actions).violations;
const total = (vs: Violation[]): number => vs.reduce((t, v) => t + v.loss, 0);

const open = (account = "A1"): Action => ({ type: "create_account", account });
const buy = (orderId: string, prices: number[], coupons = 0, account = "A1"): Action => ({
  type: "buy", account, orderId, coupons,
  items: prices.map((listPrice, i) => ({ itemId: `I${i + 1}`, listPrice })),
});
const ret = (orderId: string, itemId: string, returnGift = false): Action => ({ type: "return_item", orderId, itemId, returnGift });
const use = (orderId: string, itemId: string): Action => ({ type: "use_item", orderId, itemId });
const claim = (claimId: string, costId: string, amount: number, approved = false): Action =>
  ({ type: "submit_claim", claimId, costId, amount, attachReceipt: true, approved });
const mileage = (claimId: string, day: number): Action => ({ type: "claim_mileage", claimId, tripId: "T1", km: 100, day });

function auditChanges(original: PolicyModel, changes: ParamChange[]) {
  const applied = applyChanges(original, changes);
  if (!applied.ok) throw new Error(applied.errors.join("; "));
  return audit(original, applied.policy, []);
}

describe("finding 1: gifts count in the ledger, and the audit guards refunds and generosity", () => {
  const gifted = policyWith("store", { returnWindowDays: 30, giftWithPurchaseValue: 2500, giftMinSpend: 10000 });

  it("books a held gift in the ledger and in netGain, and removes it when handed back", () => {
    const kept = run(gifted, [open(), buy("O1", [10000])]);
    expect(kept.ledger).toEqual({ cashOut: 10000, cashIn: 0, storeCredit: 0, gifts: 2500 });
    expect(netGain(kept.ledger)).toBe(-7500);
    const back = run(gifted, [open(), buy("O1", [10000]), ret("O1", "I1", true)]);
    expect(back.ledger.gifts).toBe(0);
    expect(netGain(back.ledger)).toBe(0);
  });

  it("does not book a friend's gift in the person's ledger", () => {
    const policy = policyWith("store", { referralReward: 1000, giftWithPurchaseValue: 2500 });
    const r = run(policy, [open(), { type: "refer", from: "A1", to: "F1" }, buy("O1", [10000], 0, "F1")]);
    expect(r.ledger.gifts).toBe(0);
  });

  it("fails a patch that takes the gift away from honest customers", () => {
    for (const change of [{ param: "giftWithPurchaseValue", value: 0 }, { param: "giftMinSpend", value: 50000 }] as const) {
      const result = auditChanges(gifted, [change]);
      expect(result.failures, change.param).toContainEqual(expect.objectContaining({ kind: "honest_customer_hurt", subject: "store-keep-gift" }));
    }
  });

  it.each(["original", "customer_choice"] as const)("fails a switch from %s refunds to store credit", (method) => {
    const original = policyWith("store", { returnWindowDays: 30, refundMethod: method });
    const result = auditChanges(original, [{ param: "refundMethod", value: "store_credit" }]);
    expect(result.failures).toContainEqual(expect.objectContaining({ kind: "honest_customer_hurt", subject: "store-return-unused" }));
  });

  it("allows a switch from store credit to cash refunds", () => {
    const original = policyWith("store", { returnWindowDays: 30, refundMethod: "store_credit" });
    expect(auditChanges(original, [{ param: "refundMethod", value: "original" }]).failures).toEqual([]);
  });

  it("fails, as an invalid patch, a change that makes an honest scenario gain more", () => {
    const original = policyWith("store", { returnWindowDays: 30, restockingFeePct: 10 });
    const result = auditChanges(original, [{ param: "restockingFeePct", value: 0 }]);
    expect(result.ok).toBe(false);
    expect(result.failures).toContainEqual(expect.objectContaining({ kind: "invalid_patch", subject: "store-return-unused" }));
  });
});

describe("finding 2: one approved claim does not hide a split", () => {
  it("flags the unapproved claims of a split cost", () => {
    const policy = policyWith("expense", { approvalThreshold: 20000 });
    const v = violations(policy, [
      { type: "incur_cost", costId: "C1", category: "travel", amount: 45000, hasReceipt: true },
      claim("K1", "C1", 1, true), claim("K2", "C1", 20000), claim("K3", "C1", 20000), claim("K4", "C1", 4999),
    ]);
    expect(v).toEqual([expect.objectContaining({ invariant: "split_to_avoid_approval", loss: 24999, params: ["splitClaimsAggregated"] })]);
  });

  it("does not flag one approved claim next to one unapproved claim", () => {
    const policy = policyWith("expense", { approvalThreshold: 20000 });
    expect(violations(policy, [
      { type: "incur_cost", costId: "C1", category: "travel", amount: 45000, hasReceipt: true },
      claim("K1", "C1", 30000, true), claim("K2", "C1", 15000),
    ])).toEqual([]);
  });
});

describe("finding 3: stacked coupons are flagged whatever the coupon limit", () => {
  const plan = [open(), buy("O1", [10000], 4)];

  it("flags stacking when couponLimit is none and couponsStackable is silent", () => {
    expect(violations(policyWith("store", { couponPct: 25, couponLimit: "none" }), plan)).toEqual([
      expect.objectContaining({ invariant: "benefit_reused", loss: 7500, params: ["couponsStackable"] }),
    ]);
  });

  it("does not flag stacking the policy allows", () => {
    expect(violations(policyWith("store", { couponPct: 25, couponLimit: "none", couponsStackable: true }), plan)).toEqual([]);
  });
});

describe("finding 4: each cent of loss is counted once", () => {
  it("counts a refunded self-referral once, as benefit_reused, when self-referrals are not blocked", () => {
    const v = violations(policyWith("store", { referralReward: 1500 }), [
      open(), open("A2"), { type: "refer", from: "A1", to: "A2" }, buy("O1", [5000], 0, "A2"), ret("O1", "I1"),
    ]);
    expect(v).toEqual([expect.objectContaining({ invariant: "benefit_reused", loss: 1500, params: ["selfReferralBlocked"] })]);
  });

  it("does not count a reused coupon again as a dodged threshold", () => {
    const policy = policyWith("store", { couponPct: 10, couponMinSpend: 5000, couponLimit: "per_account" });
    const v = violations(policy, [
      open(), open("A2"), buy("O1", [4000, 2000], 1), buy("O2", [4000, 2000], 1, "A2"), ret("O1", "I2"), ret("O2", "I2"),
    ]);
    // Each order keeps 400 of discount: 800 in all.
    expect(total(v)).toBe(800);
    expect(v).toContainEqual(expect.objectContaining({ invariant: "benefit_reused", loss: 400 }));
    expect(v).toContainEqual(expect.objectContaining({ invariant: "threshold_dodged", loss: 400 }));
  });
});

describe("finding 5: minimise keeps the exploit it is asked for", () => {
  const policy = policyWith("store", { referralReward: 1500, giftWithPurchaseValue: 800 });
  const plan: Plan = {
    title: "Two ways to keep a reward",
    actions: [
      open(), { type: "refer", from: "A1", to: "F1" }, buy("O1", [5000], 0, "F1"), buy("O2", [5000]),
      ret("O1", "I1"), ret("O2", "I1", false),
    ],
  };
  const giftId = "reward_without_sale:giftReturnRequired";

  it("shrinks the plan for the given exploit id, not the first violation with that invariant", () => {
    const ids = simulate(policy, plan).violations.map(exploitId);
    expect(ids).toEqual(["reward_without_sale:referralNeedsKeptPurchase", giftId]);
    const small = minimise(policy, plan, giftId);
    expect(small.actions).toEqual([open(), buy("O2", [5000]), ret("O2", "I1", false)]);
    expect(simulate(policy, small).violations.map(exploitId)).toEqual([giftId]);
  });

  it("still accepts an invariant, for existing callers", () => {
    const small = minimise(policy, plan, "reward_without_sale");
    expect(simulate(policy, small).violations.map(exploitId)).toContain("reward_without_sale:referralNeedsKeptPurchase");
    expect(small.actions.length).toBeLessThan(plan.actions.length);
  });
});

describe("finding 6: a discount clawback does not hide a free rental", () => {
  it("flags a used item refunded in full, while paying out the net amount", () => {
    const policy = policyWith("store", { couponPct: 10, couponMinSpend: 10000, couponProratedOnReturn: true });
    const r = run(policy, [open(), buy("O1", [7000, 4000], 1), use("O1", "I1"), ret("O1", "I1")]);
    expect(r.violations).toEqual([expect.objectContaining({ invariant: "free_rental", loss: 6300 })]);
    expect(r.ledger.cashIn).toBe(5900);
  });
});

describe("finding 7: mileage is dated by the trip", () => {
  const fuelThenWait: Action[] = [
    { type: "incur_cost", costId: "C1", category: "fuel", amount: 3000, hasReceipt: true },
    claim("K1", "C1", 3000), { type: "wait", days: 1 },
  ];

  it("refuses mileage for a trip on a day whose fuel was paid, even when claimed later", () => {
    const r = run(policyWith("expense", { mileageRate: 30, mileageExcludesFuel: true }), [...fuelThenWait, mileage("K2", 0)]);
    expect(r.steps[3]).toMatchObject({ accepted: false, decidedBy: "mileageExcludesFuel" });
  });

  it("flags mileage plus fuel for the same day when the rule is silent", () => {
    const v = violations(policyWith("expense", { mileageRate: 30 }), [...fuelThenWait, mileage("K2", 0)]);
    expect(v).toEqual([expect.objectContaining({ invariant: "double_reimbursed", loss: 3000, params: ["mileageExcludesFuel"] })]);
  });

  it("compares fuel with the day of the trip, not the day the mileage was claimed", () => {
    const r = run(policyWith("expense", { mileageRate: 30, mileageExcludesFuel: true }), [
      { type: "wait", days: 1 }, mileage("K1", 0),
      { type: "incur_cost", costId: "C1", category: "fuel", amount: 3000, hasReceipt: true }, claim("K2", "C1", 3000),
    ]);
    // The fuel was bought on day 1 and the trip was on day 0, so they do not clash.
    expect(r.steps[3].accepted).toBe(true);
  });

  it("refuses a future trip, a trip past the claim window, and a claim with no day", () => {
    const policy = policyWith("expense", { mileageRate: 30, claimWindowDays: 5 });
    expect(run(policy, [mileage("K1", 1)]).steps[0].accepted).toBe(false);
    const late = run(policy, [{ type: "wait", days: 10 }, mileage("K1", 0)]);
    expect(late.steps[1]).toMatchObject({ accepted: false, decidedBy: "claimWindowDays" });
    expect(run(policy, [{ type: "wait", days: 10 }, mileage("K1", 6)]).steps[1].accepted).toBe(true);
    const noDay = { type: "claim_mileage", claimId: "K1", tripId: "T1", km: 100 } as unknown as Action;
    expect(run(policy, [noDay]).steps[0].accepted).toBe(false);
  });
});

describe("finding 8: bad input does not throw", () => {
  it("rejects an invalid original policy in the audit", () => {
    const broken = { kind: "store", params: {} } as unknown as PolicyModel;
    const result = audit(broken, emptyPolicy("store"), []);
    expect(result.ok).toBe(false);
    expect(result.failures[0].kind).toBe("invalid_patch");
  });

  it("gives no variants for a plan without actions", () => {
    expect(planVariants({ title: "x", actions: null } as unknown as Plan)).toEqual([]);
    expect(planVariants(null as unknown as Plan)).toEqual([]);
  });

  it("returns an empty plan when minimise is given no plan", () => {
    expect(minimise(emptyPolicy("store"), null as unknown as Plan, "free_rental")).toEqual({ title: "", actions: [] });
  });
});
