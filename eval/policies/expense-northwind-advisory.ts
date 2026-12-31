import type { EvalPolicy } from "../types";
import { expenseModel, q } from "./build";

const text = `Northwind Advisory: Travel and Expenses (synthetic policy written for evaluation)

Daily allowance. Consultants travelling overnight for a client receive a meal per diem of $60 for each travel day. No receipts are needed for the per diem.

Meals. Client meals and working meals can also be claimed at actual cost, up to $90 per meal, with an itemised receipt.

Receipts. Any claim above $25 needs a receipt attached. Each receipt can be claimed once; finance checks for duplicates.

Approval. Any single claim above $500 must be approved by your engagement partner before it is paid.

Deadlines. Submit claims within 60 days of the expense. Late claims are not paid.

Travel. Book flights and hotels through the travel portal. Economy class is required on flights under six hours, and hotel rates must stay within the city limits published by finance.`;

export const northwindAdvisory: EvalPolicy = {
  id: "expense-northwind-advisory",
  business: "Management consultancy",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    perDiem: q(6000, "a meal per diem of $60"),
    mealCap: q(9000, "up to $90 per meal"),
    receiptThreshold: q(2500, "Any claim above $25 needs a receipt"),
    duplicateCheck: q(true, "finance checks for duplicates"),
    approvalThreshold: q(50000, "Any single claim above $500"),
    claimWindowDays: q(60, "within 60 days of the expense"),
  }),
  holes: [
    {
      invariant: "per_diem_plus_actuals",
      params: ["perDiemExcludesMealClaims"],
      why: "Meals 'can also be claimed' at cost, and nothing stops a consultant taking the $60 per diem and claiming the same day's meals.",
    },
    {
      invariant: "split_to_avoid_approval",
      params: ["splitClaimsAggregated", "approvalThreshold"],
      why: "Approval is triggered per single claim over $500, so a $900 cost can be split into two claims of $450 and paid without the partner seeing it.",
    },
  ],
};
