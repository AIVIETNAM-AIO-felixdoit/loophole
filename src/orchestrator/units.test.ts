import { describe, expect, it } from "vitest";
import type { Exploit, ParamName, ParamValue, PolicyModel, StoreParams } from "@/engine/types";
import { checkCompilerOutput } from "@/orchestrator/agents/compiler";
import { compileWithKeywords } from "@/orchestrator/fallback-compiler";
import { allowedPatchParams, templatePatch } from "@/orchestrator/fallback-patcher";
import { IllegalTransitionError, PhaseMachine } from "@/orchestrator/machine";
import { applyClauseEdit, sentencesAround, splitSentences } from "@/orchestrator/policy-text";
import { SAMPLES } from "@/orchestrator/samples";
import { actionSchema, getParam, paramNamesFor, patcherOutputSchema, toPlan } from "@/orchestrator/schemas";

const [clothing, electronics, travel] = SAMPLES;

function values(model: PolicyModel, names: ParamName[]): Record<string, ParamValue> {
  return Object.fromEntries(names.map((n) => [n, getParam(model, n)?.value ?? null]));
}

describe("PhaseMachine", () => {
  it("follows the transition table and throws on illegal moves", () => {
    const m = new PhaseMachine();
    m.transition("attacking");
    m.transition("patching");
    m.transition("verifying");
    m.transition("attacking");
    expect(() => m.transition("verifying")).toThrow(IllegalTransitionError);
    m.transition("done");
    expect(() => m.transition("attacking")).toThrow(IllegalTransitionError);
  });
});

describe("applyClauseEdit", () => {
  it("replaces a verbatim clause, appends on null and rejects anything else", () => {
    const text = "Returns within 30 days. Fees may apply.";
    expect(applyClauseEdit(text, "Fees may apply.", "No fees, $& stays literal.")).toEqual({
      ok: true,
      text: "Returns within 30 days. No fees, $& stays literal.",
    });
    expect(applyClauseEdit(text, null, "New clause.")).toEqual({ ok: true, text: `${text}\n\nNew clause.` });
    expect(applyClauseEdit(text, "fees may apply", "x").ok).toBe(false);
    expect(applyClauseEdit(text, null, "   ").ok).toBe(false);
  });

  it("splits sentences without breaking decimal amounts", () => {
    expect(splitSentences("Paid at $0.68 per km. Done!\nNext line")).toEqual(["Paid at $0.68 per km.", "Done!", "Next line"]);
  });

  it("only replaces whole sentences", () => {
    const text = "You can return any item within 30 days of delivery. Fees may apply. Keep the receipt.";
    expect(applyClauseEdit(text, "30", "14").ok).toBe(false);
    expect(applyClauseEdit(text, "within 30 days of delivery", "within 14 days").ok).toBe(false);
    expect(applyClauseEdit(text, "Fees may apply. Keep the receipt.", "No fees.")).toEqual({
      ok: true,
      text: "You can return any item within 30 days of delivery. No fees.",
    });
  });

  it("caps the clause to replace at 1,200 characters", () => {
    const long = `${"Word ".repeat(260).trim()}.`;
    expect(long.length).toBeGreaterThan(1200);
    expect(applyClauseEdit(`${long} Next.`, long, "Short.").ok).toBe(false);
    const parsed = patcherOutputSchema.safeParse({ changes: [{ param: "x", value: 1 }], oldClause: long, newClause: "y", rationale: "" });
    expect(parsed.success).toBe(false);
  });

  it("finds the whole sentences around a fragment", () => {
    expect(sentencesAround("One. Two has a part. Three.", "a part")).toBe("Two has a part.");
    expect(sentencesAround("One. Two has a part. Three.", "part. Three")).toBe("Two has a part. Three.");
    expect(sentencesAround("One.", "missing")).toBeNull();
  });
});

describe("schemas", () => {
  it("requires a day on claim_mileage", () => {
    expect(actionSchema.safeParse({ type: "claim_mileage", claimId: "K1", tripId: "T1", km: 10 }).success).toBe(false);
    expect(actionSchema.safeParse({ type: "claim_mileage", claimId: "K1", tripId: "T1", km: 10, day: 2 }).success).toBe(true);
  });

  it("renames a repeated claimId instead of letting the plan fail on it", () => {
    const plan = toPlan({
      title: "t",
      actions: [
        { type: "incur_cost", costId: "C1", category: "meal", amount: 100, hasReceipt: true },
        { type: "submit_claim", claimId: "K1", costId: "C1", amount: 100, attachReceipt: true, approved: false },
        { type: "claim_per_diem", claimId: "K1", day: 0 },
        { type: "claim_mileage", claimId: "K1", tripId: "T1", km: 10, day: 0 },
        { type: "claim_per_diem", claimId: "K2", day: 1 },
      ],
    });
    const ids = plan.actions.flatMap((a) => ("claimId" in a ? [a.claimId] : []));
    expect(ids).toEqual(["K1", "K1-2", "K1-3", "K2"]);
    const long = "K".repeat(40);
    const twice = toPlan({ title: "t", actions: [{ type: "claim_per_diem", claimId: long, day: 0 }, { type: "claim_per_diem", claimId: long, day: 1 }] });
    const second = twice.actions[1];
    expect(second.type === "claim_per_diem" && second.claimId.length).toBe(40);
  });
});

describe("compileWithKeywords", () => {
  it("reads the clothing sample, quoting every value verbatim", () => {
    const { model } = compileWithKeywords("store", clothing.text);
    expect(
      values(model, ["returnWindowDays", "refundBasis", "refundMethod", "couponPct", "couponMinSpend", "couponLimit", "couponsStackable", "giftWithPurchaseValue", "giftMinSpend", "priceAdjustDays", "returnRequiresUnused", "giftReturnRequired"]),
    ).toEqual({
      returnWindowDays: 30,
      refundBasis: "list_price",
      refundMethod: "original",
      couponPct: 15,
      couponMinSpend: 8000,
      couponLimit: "per_account",
      couponsStackable: false,
      giftWithPurchaseValue: 2500,
      giftMinSpend: 15000,
      priceAdjustDays: 14,
      returnRequiresUnused: null,
      giftReturnRequired: null,
    });
    for (const name of paramNamesFor("store")) {
      const p = getParam(model, name);
      if (p && p.value !== null) expect(clothing.text).toContain(p.quote);
    }
  });

  it("reads the electronics sample", () => {
    const { model } = compileWithKeywords("store", electronics.text);
    expect(
      values(model, ["returnWindowDays", "returnRequiresUnused", "couponPct", "couponMinSpend", "couponLimit", "referralReward", "priceAdjustDays", "selfReferralBlocked", "referralNeedsKeptPurchase"]),
    ).toEqual({
      returnWindowDays: 15,
      returnRequiresUnused: false,
      couponPct: 10,
      couponMinSpend: 20000,
      couponLimit: "per_account",
      referralReward: 2500,
      priceAdjustDays: 30,
      selfReferralBlocked: null,
      referralNeedsKeptPurchase: null,
    });
  });

  it("reads the travel sample", () => {
    const { model } = compileWithKeywords("expense", travel.text);
    expect(
      values(model, ["claimWindowDays", "receiptThreshold", "approvalThreshold", "perDiem", "mealCap", "mileageRate", "splitClaimsAggregated", "perDiemExcludesMealClaims", "duplicateCheck", "mileageExcludesFuel"]),
    ).toEqual({
      claimWindowDays: 60,
      receiptThreshold: 7500,
      approvalThreshold: 50000,
      perDiem: 6000,
      mealCap: 12000,
      mileageRate: 68,
      splitClaimsAggregated: null,
      perDiemExcludesMealClaims: null,
      duplicateCheck: null,
      mileageExcludesFuel: null,
    });
  });
});

describe("checkCompilerOutput", () => {
  it("drops unknown names, invalid values and non-verbatim quotes", () => {
    const { model, droppedQuotes } = checkCompilerOutput("store", clothing.text, {
      params: [
        { name: "returnWindowDays", value: 30, quote: "within 30 days of delivery" },
        { name: "couponPct", value: "fifteen", quote: "15% off" },
        { name: "madeUp", value: 1, quote: "Juniper" },
        { name: "refundBasis", value: "list_price", quote: "the sticker price" },
      ],
    });
    expect(values(model, ["returnWindowDays", "couponPct", "refundBasis"])).toEqual({
      returnWindowDays: 30,
      couponPct: null,
      refundBasis: null,
    });
    expect(droppedQuotes).toEqual(["the sticker price"]);
  });
});

describe("templatePatch", () => {
  it("tightens the deciding parameter and anchors on its clause", () => {
    const { model } = compileWithKeywords("store", clothing.text);
    const exploit: Exploit = {
      id: "refund_exceeds_paid:refundBasis",
      plan: { title: "t", actions: [] },
      violation: { invariant: "refund_exceeds_paid", loss: 1500, params: ["refundBasis"], explanation: "" },
      steps: [],
      foundBy: "fuzzer",
    };
    const patch = templatePatch({ exploit, policy: model, policyText: clothing.text, attempt: 1, lastFailures: [] });
    if (!patch) throw new Error("expected a patch");
    expect(patch.changes).toEqual([{ param: "refundBasis", value: "price_paid" }]);
    expect(patch.oldClause).not.toBeNull();
    expect(clothing.text).toContain(patch.oldClause);
    expect(patch.newClause).toContain("the price you paid after any discount");
  });

  it("anchors on the whole sentence when the quote is only part of one", () => {
    const sentence =
      "You can return any item within 30 days of delivery for a full refund of the original price, paid back to your original payment method.";
    const { model } = checkCompilerOutput("store", clothing.text, {
      params: [{ name: "refundBasis", value: "list_price", quote: "a full refund of the original price" }],
    });
    const exploit: Exploit = {
      id: "refund_exceeds_paid:refundBasis",
      plan: { title: "t", actions: [] },
      violation: { invariant: "refund_exceeds_paid", loss: 1500, params: ["refundBasis"], explanation: "" },
      steps: [],
      foundBy: "fuzzer",
    };
    const patch = templatePatch({ exploit, policy: model, policyText: clothing.text, attempt: 1, lastFailures: [] });
    expect(patch?.oldClause).toBe(sentence);
    expect(applyClauseEdit(clothing.text, patch?.oldClause ?? null, patch?.newClause ?? "").ok).toBe(true);
  });

  it("rewrites a stated receipt limit instead of adding a second, different one", () => {
    const { model } = compileWithKeywords("expense", travel.text);
    const exploit: Exploit = {
      id: "double_reimbursed:receiptThreshold",
      plan: { title: "t", actions: [] },
      violation: { invariant: "double_reimbursed", loss: 100, params: ["receiptThreshold"], explanation: "" },
      steps: [],
      foundBy: "fuzzer",
    };
    const patch = templatePatch({ exploit, policy: model, policyText: travel.text, attempt: 1, lastFailures: [] });
    expect(patch?.oldClause).toBe("Receipts are required for any expense over $75.");
    expect(patch?.newClause).toBe("Receipts are required for any expense over $25.");
  });

  it("only offers parameters behind the hole", () => {
    const exploit: Exploit = {
      id: "x",
      plan: { title: "t", actions: [] },
      violation: { invariant: "free_rental", loss: 1, params: ["returnRequiresUnused"], explanation: "" },
      steps: [],
      foundBy: "fuzzer",
    };
    expect(allowedPatchParams(exploit)).toEqual(["returnRequiresUnused", "returnWindowDays"]);
  });
});

describe("a shop that takes no returns", () => {
  const days = (text: string) => (compileWithKeywords("store", text).model.params as StoreParams).returnWindowDays;
  it("reads zero days with its quote", () => {
    expect(days("All sales are final. Members get 10% off.")).toEqual({ value: 0, quote: "All sales are final." });
    expect(days("We do not accept returns.").value).toBe(0);
  });
  it("does not read a condition as a full refusal", () => {
    expect(days("We do not accept returns without a receipt.").value).toBeNull();
    expect(days("You can return items within 30 days. We do not accept returns after 30 days.").value).toBe(30);
  });
});
