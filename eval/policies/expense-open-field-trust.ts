import type { EvalPolicy } from "../types";
import { expenseModel, q } from "./build";

const text = `Open Field Trust: Staff and Volunteer Expense Claims (synthetic policy written for evaluation)

As a small charity we spend our donors' money carefully, and we ask the same of everyone who works with us.

What we repay. Reasonable travel, supplies and meals bought while working for the Trust.

Receipts. Please attach a receipt to any claim over $20. Claims above that amount without a receipt will be returned to you.

Meals. Meals are repaid at cost up to $25 per person per meal. We do not pay a daily allowance.

Approval. Every claim, whatever its size, is approved by the finance officer before payment.

Timing. Claims must reach us within 90 days of the purchase. We pay by bank transfer at the end of each month, and you will get an email when the payment is sent.

Thank you for everything you do for the Trust.`;

export const openFieldTrust: EvalPolicy = {
  id: "expense-open-field-trust",
  business: "Small charity",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    receiptThreshold: q(2000, "a receipt to any claim over $20"),
    mealCap: q(2500, "up to $25 per person per meal"),
    // Zero is the explicit "no allowance" rule, not silence.
    perDiem: q(0, "We do not pay a daily allowance"),
    approvalThreshold: q(0, "Every claim, whatever its size, is approved"),
    claimWindowDays: q(90, "within 90 days of the purchase"),
  }),
  holes: [
    {
      invariant: "double_reimbursed",
      params: ["duplicateCheck"],
      why: "Nothing says a receipt or cost can be claimed only once, so the same meal receipt can go into two monthly claims and be repaid twice.",
    },
  ],
};
