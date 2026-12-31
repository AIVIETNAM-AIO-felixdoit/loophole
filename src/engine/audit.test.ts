import { describe, expect, it } from "vitest";
import { applyChanges, audit } from "@/engine/audit";
import { exploitId } from "@/engine/minimise";
import { emptyPolicy, getParamValue, policyWith, withParam } from "@/engine/params";
import { simulate } from "@/engine/simulate";
import type { Exploit, Plan, PolicyModel } from "@/engine/types";

const original = policyWith("store", { returnWindowDays: 30, couponPct: 10 });

const freeRental: Plan = {
  title: "Wear it once, return it",
  actions: [
    { type: "create_account", account: "A1" },
    { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 9000 }], coupons: 0 },
    { type: "use_item", orderId: "O1", itemId: "I1" },
    { type: "return_item", orderId: "O1", itemId: "I1", returnGift: false },
  ],
};

function exploitFor(policy: PolicyModel, plan: Plan): Exploit {
  const r = simulate(policy, plan);
  const violation = r.violations[0];
  return { id: exploitId(violation), plan, violation, steps: r.steps, foundBy: "returner" };
}

function patched(changes: Parameters<typeof applyChanges>[1]): PolicyModel {
  const r = applyChanges(original, changes);
  if (!r.ok) throw new Error(r.errors.join(" "));
  return r.policy;
}

describe("applyChanges", () => {
  it("applies valid changes and clears the quote of a changed parameter", () => {
    const quoted = withParam(original, "returnRequiresUnused", false, "Worn items are welcome back.");
    const r = applyChanges(quoted, [{ param: "returnRequiresUnused", value: true }]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.policy.params).toMatchObject({ returnRequiresUnused: { value: true, quote: null } });
      expect(getParamValue(quoted, "returnRequiresUnused")).toBe(false);
    }
  });

  it("rejects bad values, unknown parameters and empty patches", () => {
    expect(applyChanges(original, [{ param: "refundMethod", value: "cash" }]).ok).toBe(false);
    expect(applyChanges(original, [{ param: "restockingFeePct", value: 150 }]).ok).toBe(false);
    expect(applyChanges(original, [{ param: "perDiem", value: 5000 }]).ok).toBe(false);
    expect(applyChanges(original, []).ok).toBe(false);
  });

  it("allows setting a parameter back to silence", () => {
    expect(applyChanges(original, [{ param: "returnWindowDays", value: null }]).ok).toBe(true);
  });
});

describe("audit", () => {
  const exploit = exploitFor(original, freeRental);

  it("passes a patch that closes the hole without hurting anyone", () => {
    const result = audit(original, patched([{ param: "returnRequiresUnused", value: true }]), [exploit]);
    expect(result).toEqual({ ok: true, failures: [], replayed: 1, honestChecked: expect.any(Number) });
    expect(result.honestChecked).toBeGreaterThanOrEqual(8);
  });

  it("fails when the exploit still works", () => {
    const result = audit(original, patched([{ param: "returnWindowDays", value: 20 }]), [exploit]);
    expect(result.ok).toBe(false);
    expect(result.failures.map((f) => f.kind)).toContain("exploit_still_works");
  });

  it("rejects a patch that refuses honest returns, such as a zero-day window", () => {
    const result = audit(original, patched([{ param: "returnWindowDays", value: 0 }]), [exploit]);
    expect(result.ok).toBe(false);
    expect(result.failures).toContainEqual(expect.objectContaining({ kind: "honest_customer_hurt", subject: "store-return-unused" }));
  });

  it("rejects a patch that pays honest customers less, such as a full restocking fee", () => {
    const result = audit(original, patched([{ param: "restockingFeePct", value: 100 }]), [exploit]);
    expect(result.failures.map((f) => f.kind)).not.toContain("exploit_still_works");
    expect(result.failures).toContainEqual(expect.objectContaining({ kind: "honest_customer_hurt" }));
  });

  it("sizes honest scenarios from the original's own limits", () => {
    const strictOriginal = policyWith("store", { returnWindowDays: 0 });
    const r = applyChanges(strictOriginal, [{ param: "returnRequiresUnused", value: true }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(audit(strictOriginal, r.policy, []).ok).toBe(true);
  });

  it("flags an invalid or different-kind candidate", () => {
    expect(audit(original, emptyPolicy("expense"), [exploit]).failures[0].kind).toBe("invalid_patch");
    const broken = { kind: "store", params: {} } as unknown as PolicyModel;
    expect(audit(original, broken, []).ok).toBe(false);
  });

  it("is deterministic", () => {
    const candidate = patched([{ param: "returnWindowDays", value: 0 }]);
    expect(audit(original, candidate, [exploit])).toEqual(audit(original, candidate, [exploit]));
  });
});
