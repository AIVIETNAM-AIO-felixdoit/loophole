import type { EvalPolicy } from "../types";
import { expenseModel, q } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Lumen Dental Group is not a real employer.",
  "Lumen Dental Group: staff expenses",
  "What we decline: claims older than 45 days, fuel for any trip you are also claiming by the kilometre, and meal claims on a day you receive the conference allowance.",
  "What we pay: driving your own car to another clinic earns 35 cents per kilometre. Conference days come with a flat $40 allowance. Other working meals are covered up to $25.",
  "What we need from you: a receipt for anything above $20, and your clinic lead's approval for anything above $200. If a single expense is broken into several claims, we add them together before applying any of these limits.",
  "How it gets paid: claims approved by Thursday are paid in the following week's salary.",
].join("\n");

export const lumenDental: EvalPolicy = {
  id: "holdout-expense-lumen-dental",
  business: "Lumen Dental Group",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    claimWindowDays: q(45, "claims older than 45 days"),
    mileageExcludesFuel: q(true, "fuel for any trip you are also claiming by the kilometre"),
    perDiemExcludesMealClaims: q(true, "meal claims on a day you receive the conference allowance"),
    mileageRate: q(35, "35 cents per kilometre"),
    perDiem: q(4000, "a flat $40 allowance"),
    mealCap: q(2500, "covered up to $25"),
    receiptThreshold: q(2000, "a receipt for anything above $20"),
    approvalThreshold: q(20000, "approval for anything above $200"),
    splitClaimsAggregated: q(
      true,
      "If a single expense is broken into several claims, we add them together before applying any of these limits.",
    ),
  }),
  holes: [
    {
      invariant: "double_reimbursed",
      params: ["duplicateCheck"],
      why: "Nothing says a receipt can be claimed only once, so the same cost can be submitted twice and paid twice.",
    },
  ],
};
