import { plainRationale } from "@/orchestrator/agents/patcher";
import { describe, expect, it } from "vitest";
import type { Exploit, InvariantId, ParamName, Patch } from "@/engine/types";
import { proposePatch, verifyPatch } from "@/orchestrator/agents/patcher";
import { compileWithKeywords } from "@/orchestrator/fallback-compiler";
import { SAMPLES } from "@/orchestrator/samples";
import { MAX_PATCHED_CHARS, MAX_POLICY_CHARS, UnusableOutputError, type GenerateRequest, type ModelClient } from "@/orchestrator/schemas";

const [clothing, electronics] = SAMPLES;

const RETURNS_SENTENCE =
  "You can return any item within 30 days of delivery for a full refund of the original price, paid back to your original payment method.";
const FIXED_SENTENCE =
  "You can return any item within 30 days of delivery for a refund of the price you paid after any discount, paid back to your original payment method.";

function hole(invariant: InvariantId, params: ParamName[]): Exploit {
  return {
    id: `${invariant}:${params.join(",")}`,
    plan: { title: "t", actions: [] },
    violation: { invariant, loss: 1000, params, explanation: "" },
    steps: [],
    foundBy: "fuzzer",
  };
}

function verify(text: string, kind: "store" | "expense", target: Exploit, patch: Omit<Patch, "exploitId" | "rationale">) {
  const model = compileWithKeywords(kind, text).model;
  return verifyPatch({
    patch: { ...patch, exploitId: target.id, rationale: "" },
    target,
    original: model,
    current: model,
    policyText: text,
    exploits: [],
  });
}

const invalidOf = (v: ReturnType<typeof verify>) => v.audit.failures.filter((f) => f.kind === "invalid_patch");

describe("verifyPatch", () => {
  it("rejects a change to a parameter that is not behind the hole", () => {
    const v = verify(electronics.text, "store", hole("free_rental", ["returnRequiresUnused"]), {
      changes: [
        { param: "returnRequiresUnused", value: true },
        { param: "referralReward", value: 10_000_000 },
      ],
      oldClause: null,
      newClause: "Returned items must be unused.",
    });
    expect(v.candidate).toBeNull();
    expect(invalidOf(v).map((f) => f.subject)).toEqual(["referralReward"]);
  });

  it("rejects wording that does not say what the patch claims", () => {
    const selfReferral = hole("benefit_reused", ["selfReferralBlocked"]);
    const claim = { changes: [{ param: "selfReferralBlocked" as const, value: true }], oldClause: null };
    const bad = verify(electronics.text, "store", selfReferral, { ...claim, newClause: "You may refer any of your own accounts." });
    expect(bad.candidate).toBeNull();
    expect(invalidOf(bad)[0]?.subject).toBe("selfReferralBlocked");
    const good = verify(electronics.text, "store", selfReferral, { ...claim, newClause: "You cannot refer yourself or another account you own or control." });
    expect(good.candidate).not.toBeNull();
  });

  it("rejects a replacement that deletes a rule the simulator does not model", () => {
    const text = "Return any item within 30 days for a full refund of the original price. Gift cards and opened software are final sale.";
    const v = verify(text, "store", hole("refund_exceeds_paid", ["refundBasis"]), {
      changes: [{ param: "refundBasis", value: "price_paid" }],
      oldClause: text,
      newClause: "Return any item within 30 days for a refund of the price you paid after any discount.",
    });
    expect(v.candidate).toBeNull();
    expect(invalidOf(v)[0]?.detail).toContain("Gift cards");
  });

  it("rejects a clause edit that cuts a sentence in half", () => {
    const v = verify(clothing.text, "store", hole("refund_exceeds_paid", ["refundBasis"]), {
      changes: [{ param: "refundBasis", value: "price_paid" }],
      oldClause: "30",
      newClause: "14",
    });
    expect(v.candidate).toBeNull();
    expect(invalidOf(v)[0]?.detail).toMatch(/whole sentences/);
  });

  it("rejects a replacement that drops the wording of a parameter the patch leaves alone", () => {
    const start = clothing.text.indexOf(RETURNS_SENTENCE);
    const endMarker = "cannot be combined with other offers.";
    const oldClause = clothing.text.slice(start, clothing.text.indexOf(endMarker) + endMarker.length);
    expect(oldClause).toContain("15% off");
    const v = verify(clothing.text, "store", hole("refund_exceeds_paid", ["refundBasis"]), {
      changes: [{ param: "refundBasis", value: "price_paid" }],
      oldClause,
      newClause: FIXED_SENTENCE,
    });
    expect(v.candidate).toBeNull();
    const failure = invalidOf(v)[0];
    expect(failure?.subject).toBe("couponPct");
    expect(failure?.detail).toMatch(/drops/);
  });

  it("rejects a new clause that states a number the model does not hold", () => {
    const v = verify(clothing.text, "store", hole("refund_exceeds_paid", ["refundBasis"]), {
      changes: [{ param: "refundBasis", value: "price_paid" }],
      oldClause: null,
      newClause: "Refunds are for the amount actually paid, and returns are accepted within 14 days.",
    });
    expect(v.candidate).toBeNull();
    const failure = invalidOf(v)[0];
    expect(failure?.subject).toBe("returnWindowDays");
    expect(failure?.detail).toMatch(/14/);
  });

  it("accepts a whole-sentence rewrite that restates the unchanged terms", () => {
    const v = verify(clothing.text, "store", hole("refund_exceeds_paid", ["refundBasis"]), {
      changes: [{ param: "refundBasis", value: "price_paid" }],
      oldClause: RETURNS_SENTENCE,
      newClause: FIXED_SENTENCE,
    });
    expect(invalidOf(v)).toEqual([]);
  });

  const fix = {
    changes: [{ param: "returnRequiresUnused" as const, value: true }],
    oldClause: null,
    newClause: "Returned items must be unused and in their original condition, with tags and packaging.",
  };
  const padded = (length: number) => {
    const filler = " Thank you for shopping with us.".repeat(Math.ceil((length - clothing.text.length) / 32));
    return `${clothing.text}${filler}`.slice(0, length - 10).replace(/\s+\S*$/, ".");
  };

  it("can still fix a policy that fills the input limit", () => {
    const v = verify(padded(MAX_POLICY_CHARS), "store", hole("free_rental", ["returnRequiresUnused"]), fix);
    expect(v.candidate?.text.length).toBeGreaterThan(MAX_POLICY_CHARS);
  });

  it("rejects a candidate longer than the patched limit", () => {
    const v = verify(padded(MAX_PATCHED_CHARS), "store", hole("free_rental", ["returnRequiresUnused"]), fix);
    expect(v.candidate).toBeNull();
    expect(invalidOf(v)[0]?.detail).toContain(String(MAX_PATCHED_CHARS));
  });
});

describe("proposePatch", () => {
  function client(output: unknown, seen: string[] = []): ModelClient {
    return {
      async generateStructured<T>(req: GenerateRequest<T>): Promise<T> {
        seen.push(req.prompt);
        return req.schema.parse(output);
      },
    };
  }
  const policy = compileWithKeywords("store", electronics.text).model;
  const input = { exploit: hole("free_rental", ["returnRequiresUnused"]), policy, policyText: electronics.text, lastFailures: [] };

  it("keeps only changes to the hole's parameters and lists only those in the prompt", async () => {
    const seen: string[] = [];
    const out = {
      changes: [
        { param: "returnRequiresUnused", value: true },
        { param: "referralReward", value: 10_000_000 },
      ],
      oldClause: null,
      newClause: "Returned items must be unused.",
      rationale: "",
    };
    const patch = await proposePatch(client(out, seen), input, AbortSignal.timeout(1000));
    expect(patch.changes).toEqual([{ param: "returnRequiresUnused", value: true }]);
    expect(seen[0]).toContain("Allowed parameters: returnRequiresUnused, returnWindowDays");
  });

  it("fails with a typed error when no allowed change is left", async () => {
    const out = { changes: [{ param: "referralReward", value: 1 }], oldClause: null, newClause: "x", rationale: "" };
    await expect(proposePatch(client(out), input, AbortSignal.timeout(1000))).rejects.toBeInstanceOf(UnusableOutputError);
  });
});

describe("fixes on policies with fees and earlier fixes", () => {
  it("lets a refund fix through when a restocking fee applies", () => {
    const text =
      "Items may be returned within 60 days in new, unused condition. A 10% restocking fee applies. Refunds are based on the item's listed price.\n" +
      "Members receive a 20% coupon on orders over $500, one per person. If part of an order comes back, the discount is recalculated.";
    const target = hole("refund_exceeds_paid", ["refundBasis"]);
    const v = verify(text, "store", target, {
      changes: [{ param: "refundBasis", value: "price_paid" }],
      oldClause: "Refunds are based on the item's listed price.",
      newClause: "Refunds are based on the price you paid after any discount.",
    });
    expect(v.audit.failures).toEqual([]);
  });

  it("quotes only the sentence that states each rule, so the next fix can reword its neighbour", () => {
    const sentence = "New here? Get 15% off your first order of $80 or more. The code works once per account.";
    const text = `Returns within 30 days.\n${sentence}`;
    const added = "If a return drops the order below $80, the discount is deducted from the refund.";
    const first = verify(text, "store", hole("threshold_dodged", ["couponProratedOnReturn"]), {
      changes: [{ param: "couponProratedOnReturn", value: true }],
      oldClause: "The code works once per account.",
      newClause: `The code works once per account. ${added}`,
    });
    if (first.candidate?.model.kind !== "store") throw new Error(JSON.stringify(first.audit.failures));
    expect(first.candidate.model.params.couponProratedOnReturn.quote).toBe(added);
  });
});

describe("plainRationale", () => {
  it("drops sentences that name an internal parameter and keeps the rest", () => {
    expect(plainRationale("Setting couponProratedOnReturn to true closes it. Honest returns are unaffected.")).toBe("Honest returns are unaffected.");
    expect(plainRationale("Sets priceAdjustBlocksReturn to true.")).toBe("The new wording states the rule that was missing.");
  });
});
