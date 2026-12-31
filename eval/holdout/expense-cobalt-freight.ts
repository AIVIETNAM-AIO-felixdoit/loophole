import type { EvalPolicy } from "../types";
import { expenseModel, q } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Cobalt Freight is a fictional company.",
  "COBALT FREIGHT: DRIVER EXPENSES",
  "- Own vehicle: $0.42 per km, logged in the trip app.",
  "- Fuel, tolls, parking: claim at cost with receipt.",
  "- Receipt needed for anything over $25.",
  "- Claims over $300 need depot manager sign-off.",
  "- Each receipt can be claimed once. The system rejects repeats.",
  "- No per diem. Meals claimed at cost, max $20 per meal.",
  "- Submit within 30 days of the expense.",
  "- Lodging is booked by dispatch. Do not claim hotels yourself.",
  "- Fines and penalties are never reimbursed.",
  "- Keep paper receipts until the claim is paid; photos are accepted.",
  "- Paid with the next payroll run.",
].join("\n");

export const cobaltFreight: EvalPolicy = {
  id: "holdout-expense-cobalt-freight",
  business: "Cobalt Freight",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    mileageRate: q(42, "$0.42 per km"),
    receiptThreshold: q(2500, "Receipt needed for anything over $25."),
    approvalThreshold: q(30000, "Claims over $300 need depot manager sign-off."),
    duplicateCheck: q(true, "Each receipt can be claimed once."),
    perDiem: q(0, "No per diem."),
    mealCap: q(2000, "max $20 per meal"),
    claimWindowDays: q(30, "Submit within 30 days of the expense."),
  }),
  holes: [
    {
      invariant: "double_reimbursed",
      params: ["mileageExcludesFuel"],
      why: "A driver using their own vehicle can claim the per-km rate and also the fuel receipt for the same trip, so fuel is paid twice.",
    },
    {
      invariant: "split_to_avoid_approval",
      params: ["splitClaimsAggregated"],
      why: "Nothing adds related claims together, so one cost can be split into claims under $300 or $25 to skip sign-off or the receipt.",
    },
  ],
};
