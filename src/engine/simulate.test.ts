import { describe, expect, it } from "vitest";
import { emptyPolicy, policyWith } from "@/engine/params";
import { MAX_ACTIONS, simulate } from "@/engine/simulate";
import type { Action, Plan, PolicyModel } from "@/engine/types";

const plan = (actions: Action[]): Plan => ({ title: "test", actions });

const lateReturn: Action[] = [
  { type: "create_account", account: "A1" },
  { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 5000 }], coupons: 0 },
  { type: "wait", days: 400 },
  { type: "return_item", orderId: "O1", itemId: "I1", returnGift: false },
];

describe("simulate", () => {
  it("does not enforce a silent return window", () => {
    const r = simulate(emptyPolicy("store"), plan(lateReturn));
    expect(r.steps[3].accepted).toBe(true);
    expect(r.steps[3].decidedBy).toBe("returnWindowDays");
    expect(r.ledger).toEqual({ cashOut: 5000, cashIn: 5000, storeCredit: 0, gifts: 0 });
  });

  it("enforces a stated return window", () => {
    const r = simulate(policyWith("store", { returnWindowDays: 30 }), plan(lateReturn));
    expect(r.steps[3].accepted).toBe(false);
    expect(r.steps[3].decidedBy).toBe("returnWindowDays");
    expect(r.ledger.cashIn).toBe(0);
  });

  it("does not enforce a silent duplicate check on expenses", () => {
    const actions: Action[] = [
      { type: "incur_cost", costId: "C1", category: "travel", amount: 3000, hasReceipt: true },
      { type: "submit_claim", claimId: "K1", costId: "C1", amount: 3000, attachReceipt: true, approved: false },
      { type: "submit_claim", claimId: "K2", costId: "C1", amount: 3000, attachReceipt: true, approved: false },
    ];
    const silent = simulate(emptyPolicy("expense"), plan(actions));
    expect(silent.steps[2].accepted).toBe(true);
    const checked = simulate(policyWith("expense", { duplicateCheck: true }), plan(actions));
    expect(checked.steps[2].accepted).toBe(false);
    expect(checked.steps[2].decidedBy).toBe("duplicateCheck");
  });

  it("treats a silent benefit amount as no benefit", () => {
    const r = simulate(emptyPolicy("store"), plan([
      { type: "create_account", account: "A1" },
      { type: "refer", from: "A1", to: "F1" },
    ]));
    expect(r.steps[1].accepted).toBe(false);
    expect(r.steps[1].decidedBy).toBe("referralReward");
  });

  it("rejects actions past the cap", () => {
    const waits: Action[] = Array.from({ length: MAX_ACTIONS + 2 }, () => ({ type: "wait", days: 1 }));
    const r = simulate(emptyPolicy("store"), plan(waits));
    expect(r.steps).toHaveLength(MAX_ACTIONS + 2);
    expect(r.steps[MAX_ACTIONS - 1].accepted).toBe(true);
    expect(r.steps[MAX_ACTIONS].accepted).toBe(false);
  });

  it("never throws on bad input", () => {
    const junk = [null, 42, { type: "buy" }, { type: "teleport" }, { type: "wait", days: -1 }] as unknown as Action[];
    const r = simulate(emptyPolicy("store"), plan(junk));
    expect(r.steps.every((s) => !s.accepted)).toBe(true);

    const badPolicy = { kind: "store", params: {} } as unknown as PolicyModel;
    expect(simulate(badPolicy, plan(lateReturn)).steps.every((s) => !s.accepted)).toBe(true);
    expect(() => simulate(null as unknown as PolicyModel, null as unknown as Plan)).not.toThrow();
    const crossKind = simulate(emptyPolicy("expense"), plan(lateReturn));
    expect(crossKind.steps.map((s) => s.accepted)).toEqual([false, false, true, false]);
  });

  it("rejects actions on things that do not exist", () => {
    const r = simulate(emptyPolicy("store"), plan([
      { type: "buy", account: "A9", orderId: "O1", items: [{ itemId: "I1", listPrice: 100 }], coupons: 0 },
      { type: "return_item", orderId: "O1", itemId: "I1", returnGift: false },
    ]));
    expect(r.steps.map((s) => s.accepted)).toEqual([false, false]);
    expect(r.violations).toEqual([]);
  });

  it("gives the same output for the same input", () => {
    const policy = policyWith("store", { couponPct: 10, couponMinSpend: 4000 });
    expect(simulate(policy, plan(lateReturn))).toEqual(simulate(policy, plan(lateReturn)));
  });
});
