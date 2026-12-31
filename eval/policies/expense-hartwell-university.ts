import type { EvalPolicy } from "../types";
import { expenseModel, q } from "./build";

const text = `Hartwell University: Research Travel Reimbursement (synthetic policy written for evaluation)

Scope. This policy covers faculty, staff and graduate students travelling on grant-funded research.

Per diem. Travellers may claim a per diem of $45 per day for meals and incidentals while away from campus.

Meals. Individual meals may be reimbursed at actual cost up to $30 per meal when an original receipt is provided.

Receipts. Receipts are required for any single expense over $10.

Approval. Claims over $750 require approval from the department chair. Smaller claims are paid directly by the research office.

Submission. Submit claims through the expense portal within 120 days of returning from travel. A claim may include several costs from the same trip.

Allowable costs. Conference fees, visa fees and ground transport are allowable grant costs. Alcohol and personal entertainment are never reimbursed.`;

export const hartwellUniversity: EvalPolicy = {
  id: "expense-hartwell-university",
  business: "University research office",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    perDiem: q(4500, "a per diem of $45 per day"),
    mealCap: q(3000, "up to $30 per meal"),
    receiptThreshold: q(1000, "any single expense over $10"),
    approvalThreshold: q(75000, "Claims over $750 require approval"),
    claimWindowDays: q(120, "within 120 days of returning from travel"),
  }),
  holes: [
    {
      invariant: "per_diem_plus_actuals",
      params: ["perDiemExcludesMealClaims"],
      why: "The $45 per diem covers meals, yet receipted meals are also reimbursed and nothing says not on per diem days.",
    },
    {
      invariant: "split_to_avoid_approval",
      params: ["splitClaimsAggregated", "approvalThreshold"],
      why: "Approval depends on the size of a claim, so a $1,200 cost can be sent as two $600 claims that the research office pays directly.",
    },
    {
      invariant: "double_reimbursed",
      params: ["duplicateCheck"],
      why: "The policy never says a cost may be claimed once or that claims are checked for duplicates, so the same receipt can be submitted twice.",
    },
  ],
};
