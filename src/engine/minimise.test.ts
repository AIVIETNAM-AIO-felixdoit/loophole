import { describe, expect, it } from "vitest";
import { dedupeExploits, exploitId, minimise } from "@/engine/minimise";
import { emptyPolicy } from "@/engine/params";
import { simulate } from "@/engine/simulate";
import type { Action, Exploit, Plan } from "@/engine/types";

const noisy: Plan = {
  title: "Rent a jacket for free",
  actions: [
    { type: "create_account", account: "A1" },
    { type: "wait", days: 3 },
    { type: "create_account", account: "A2" },
    { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 9000 }], coupons: 0 },
    { type: "buy", account: "A2", orderId: "O2", items: [{ itemId: "I1", listPrice: 2000 }], coupons: 0 },
    { type: "use_item", orderId: "O1", itemId: "I1" },
    { type: "wait", days: 10 },
    { type: "return_item", orderId: "O1", itemId: "I1", returnGift: false },
  ] satisfies Action[],
};

describe("minimise", () => {
  const policy = emptyPolicy("store");

  it("drops actions but keeps the violation", () => {
    const small = minimise(policy, noisy, "free_rental");
    expect(small.actions.length).toBe(4);
    const v = simulate(policy, small).violations.find((x) => x.invariant === "free_rental");
    expect(v?.loss).toBe(9000);
  });

  it("returns the plan unchanged when the invariant never fires", () => {
    expect(minimise(policy, noisy, "benefit_reused").actions).toEqual(noisy.actions);
  });

  it("is deterministic", () => {
    expect(minimise(policy, noisy, "free_rental")).toEqual(minimise(policy, noisy, "free_rental"));
  });
});

describe("exploitId", () => {
  it("is stable regardless of parameter order", () => {
    const a = exploitId({ invariant: "benefit_reused", params: ["couponsStackable", "couponLimit"] });
    const b = exploitId({ invariant: "benefit_reused", params: ["couponLimit", "couponsStackable"] });
    expect(a).toBe(b);
    expect(a).toBe("benefit_reused:couponLimit+couponsStackable");
  });

  it("dedupes exploits by id", () => {
    const r = simulate(emptyPolicy("store"), noisy);
    const violation = r.violations[0];
    const e: Exploit = { id: exploitId(violation), plan: noisy, violation, steps: r.steps, foundBy: "returner" };
    expect(dedupeExploits([e, { ...e, foundBy: "fuzzer" }])).toEqual([e]);
  });
});
