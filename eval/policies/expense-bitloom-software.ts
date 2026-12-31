import type { EvalPolicy } from "../types";
import { expenseModel, q } from "./build";

const text = `Bitloom Software: Employee Expense Policy (synthetic policy written for evaluation as a tight control)

Per diem. When travelling overnight you receive a per diem of $50 per day. On any day you take the per diem, meals cannot also be claimed as separate expenses.

Meals. On days without a per diem, meals are repaid at cost up to $40 per meal.

Receipts. Every claim needs an itemised receipt, whatever the amount.

Approval. Claims over $400 need your manager's approval. All claims that relate to the same cost, trip or vendor are added together to decide whether approval is needed.

Duplicates. Each receipt can be reimbursed only once; the system rejects any cost that has already been claimed.

Mileage. Using your own car, you are paid 50 cents per kilometre. This rate already covers fuel, so fuel for your own car cannot be claimed separately.

Deadline. Claims must be submitted within 30 days of the expense.`;

export const bitloomSoftware: EvalPolicy = {
  id: "expense-bitloom-software",
  business: "Software company (tight control)",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    perDiem: q(5000, "a per diem of $50 per day"),
    perDiemExcludesMealClaims: q(true, "meals cannot also be claimed as separate expenses"),
    mealCap: q(4000, "up to $40 per meal"),
    // Zero means every amount is above the threshold, so every claim needs a receipt.
    receiptThreshold: q(0, "Every claim needs an itemised receipt, whatever the amount"),
    approvalThreshold: q(40000, "Claims over $400 need your manager's approval"),
    splitClaimsAggregated: q(true, "are added together to decide whether approval is needed"),
    duplicateCheck: q(true, "Each receipt can be reimbursed only once"),
    mileageRate: q(50, "paid 50 cents per kilometre"),
    mileageExcludesFuel: q(true, "fuel for your own car cannot be claimed separately"),
    claimWindowDays: q(30, "within 30 days of the expense"),
  }),
  holes: [],
};
