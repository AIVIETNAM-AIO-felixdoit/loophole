import { describe, expect, it } from "vitest";
import { applyChanges, audit, policyWith } from "@/engine";
import type { ParamChange } from "@/engine/types";

const leaky = policyWith("store", { returnWindowDays: 30, couponPct: 20, couponLimit: "per_person", refundBasis: "list_price" });

function check(changes: ParamChange[]) {
  const applied = applyChanges(leaky, changes);
  if (!applied.ok) throw new Error(applied.errors.join("; "));
  return audit(leaky, applied.policy, []);
}

describe("honest customers and windfalls", () => {
  it("lets a patch take back money an honest customer was never owed", () => {
    expect(check([{ param: "refundBasis", value: "price_paid" }]).failures).toEqual([]);
  });

  it("still rejects a patch that takes more than the windfall", () => {
    const result = check([{ param: "refundBasis", value: "price_paid" }, { param: "restockingFeePct", value: 50 }]);
    expect(result.failures.map((f) => f.kind)).toContain("honest_customer_hurt");
  });
});
