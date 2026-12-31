import type { EvalPolicy } from "../types";
import { expenseModel, q } from "./build";

const text = `Ridgeline Surveying: Field Expense Rules (synthetic policy written for evaluation)

Mileage. Crews using a personal vehicle for site visits are paid 58 cents per kilometre driven. Log every trip in the mileage sheet with start and end odometer readings.

Fuel. Fuel for any vehicle used on Ridgeline work is reimbursed at cost with a pump receipt.

Supplies. Stakes, paint, batteries and other field supplies are reimbursed at cost. A receipt is required for any claim over $15.

Approval. Each claim over $1,000 needs sign-off from the operations manager.

Duplicates. The accounts team matches every receipt against earlier claims, and a receipt can only be paid once.

Deadline. Claims older than 45 days will not be paid.

Safety equipment such as vests, boots and hard hats is supplied by the company and should not be bought personally.`;

export const ridgelineSurveying: EvalPolicy = {
  id: "expense-ridgeline-surveying",
  business: "Land surveying field crews",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    mileageRate: q(58, "paid 58 cents per kilometre driven"),
    receiptThreshold: q(1500, "A receipt is required for any claim over $15"),
    approvalThreshold: q(100000, "Each claim over $1,000"),
    duplicateCheck: q(true, "a receipt can only be paid once"),
    claimWindowDays: q(45, "Claims older than 45 days will not be paid"),
  }),
  holes: [
    {
      invariant: "double_reimbursed",
      params: ["mileageExcludesFuel"],
      why: "Fuel is repaid for 'any vehicle', including the personal car already paid per kilometre, so the same fuel is reimbursed through mileage and again at cost.",
    },
    {
      invariant: "split_to_avoid_approval",
      params: ["splitClaimsAggregated", "approvalThreshold"],
      why: "Sign-off applies to each claim over $1,000, so a $1,800 supplies bill can be claimed as two $900 claims without approval.",
    },
  ],
};
