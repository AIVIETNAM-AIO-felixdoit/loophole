import { describe, expect, it } from "vitest";
import { policyWith, withParam } from "@/engine";
import type { Exploit, InvariantId, ParamName, ParamValue } from "@/engine/types";
import { templatePatch } from "@/orchestrator/fallback-patcher";

function patch(param: ParamName, value: ParamValue, quote: string, invariant: InvariantId) {
  const exploit: Exploit = {
    id: "x", plan: { title: "t", actions: [] }, steps: [], foundBy: "fuzzer",
    violation: { invariant, loss: 1, params: [param], explanation: "" },
  };
  const policy = withParam(policyWith("store", {}), param, value, quote);
  return templatePatch({ exploit, policy, policyText: `Intro. ${quote} Outro.`, attempt: 1, lastFailures: [] });
}

describe("template patches do not contradict the sentence they fix", () => {
  it("rewords the refund basis and keeps the rest of the sentence", () => {
    const quote = "You can return any item within 30 days for a full refund of the original price, paid to your card.";
    const p = patch("refundBasis", "list_price", quote, "refund_exceeds_paid");
    expect(p?.newClause).toBe("You can return any item within 30 days for a full refund of the price you paid after any discount, paid to your card.");
  });

  it("replaces a sentence that welcomes opened items", () => {
    const p = patch("returnRequiresUnused", false, "Opened items are welcome back.", "free_rental");
    expect(p?.newClause).not.toMatch(/welcome back/);
    expect(p?.newClause).toMatch(/must be unused/);
  });

  it("turns a per-account limit into a per-person one", () => {
    const end = patch("couponLimit", "per_account", "Limit one welcome discount per account.", "benefit_reused");
    expect(end?.newClause).toBe("Limit one welcome discount per person, however many accounts they hold.");
    const middle = patch("couponLimit", "per_account", "The code works once per account and cannot be combined.", "benefit_reused");
    expect(middle?.newClause).toBe("The code works once per person, however many accounts they hold, and cannot be combined.");
  });

  it("adds a clause when nothing contradicts it", () => {
    const p = patch("couponLimit", "none", "New customers get 10% off.", "benefit_reused");
    expect(p?.newClause).toMatch(/^New customers get 10% off\. Welcome offers are limited/);
  });
});
