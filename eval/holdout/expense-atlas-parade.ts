import type { EvalPolicy } from "../types";
import { expenseModel, q } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Atlas Parade Events is fictional.",
  "Atlas Parade Events: Touring Crew Reimbursement",
  "Touring is expensive and we would rather pay fairly than argue. These are the rules for every crew member on the road.",
  "Receipts. Every claim, of any size, needs a receipt. No receipt, no payment.",
  "Approval. The Tour Director approves every claim personally, from a $3 coffee to a $4,000 equipment repair.",
  "Daily allowance. Each touring day carries a per diem of $85, paid automatically.",
  "Meals. Crew meals are reimbursed at actual cost, with no cap, because good food keeps a crew working.",
  "Driving. Crew using a personal vehicle between venues are paid 55 cents per kilometre. Fuel receipts are reimbursed as well.",
  "Timing. Submit claims within 14 days of the expense.",
  "Hotels and flights are booked centrally and are never claimed by crew.",
].join("\n");

export const atlasParade: EvalPolicy = {
  id: "holdout-expense-atlas-parade",
  business: "Atlas Parade Events",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    receiptThreshold: q(0, "Every claim, of any size, needs a receipt."),
    approvalThreshold: q(0, "The Tour Director approves every claim personally"),
    perDiem: q(8500, "a per diem of $85"),
    mileageRate: q(55, "55 cents per kilometre"),
    claimWindowDays: q(14, "within 14 days of the expense"),
  }),
  holes: [
    {
      invariant: "per_diem_plus_actuals",
      params: ["perDiemExcludesMealClaims"],
      why: "Every touring day pays an $85 per diem and crew meals are also reimbursed at cost, with nothing excluding one when the other is paid.",
    },
    {
      invariant: "double_reimbursed",
      params: ["duplicateCheck", "mileageExcludesFuel"],
      why: "Fuel receipts are paid on top of the per-km rate for the same drive, and nothing stops the same receipt being claimed twice.",
    },
  ],
};
