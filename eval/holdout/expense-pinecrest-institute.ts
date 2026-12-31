import type { EvalPolicy } from "../types";
import { expenseModel, q } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Pinecrest Field Research Institute is invented.",
  "Subject: Field season expenses, the short version",
  "Hi all,",
  "Before everyone heads out, here's how money works this season.",
  "When you're out at a field site you get $60 a day to cover food and incidentals, no receipts needed for that.",
  "Team dinners still happen, of course! Claim those meals as normal, up to $45 a head.",
  "Anything above $75 needs a receipt. Below that, a short note in the app is fine.",
  "Your PI approves anything over $500 before it's paid.",
  "We don't pay mileage this year; please book one of the institute vans instead.",
  "Please get every claim in within 90 days, or finance can't process it.",
  "Shout if anything's unclear,",
  "Dee in Finance",
].join("\n");

export const pinecrestInstitute: EvalPolicy = {
  id: "holdout-expense-pinecrest-institute",
  business: "Pinecrest Field Research Institute",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    perDiem: q(6000, "you get $60 a day to cover food and incidentals"),
    mealCap: q(4500, "up to $45 a head"),
    receiptThreshold: q(7500, "Anything above $75 needs a receipt."),
    approvalThreshold: q(50000, "Your PI approves anything over $500"),
    mileageRate: q(0, "We don't pay mileage this year"),
    claimWindowDays: q(90, "within 90 days"),
  }),
  holes: [
    {
      invariant: "per_diem_plus_actuals",
      params: ["perDiemExcludesMealClaims"],
      why: "The $60 daily allowance already covers food, yet team dinners on the same field day can be claimed as normal.",
    },
    {
      invariant: "split_to_avoid_approval",
      params: ["splitClaimsAggregated"],
      why: "Nothing combines related claims, so one cost can be split under $75 to avoid a receipt or under $500 to avoid PI approval.",
    },
    {
      invariant: "double_reimbursed",
      params: ["duplicateCheck"],
      why: "Nothing says a cost can be claimed only once, and small claims need only a note, so the same cost can be claimed twice.",
    },
  ],
};
