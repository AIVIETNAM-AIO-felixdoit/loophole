import type { EvalPolicy } from "../types";
import { expenseModel, q } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Harrowgate Borough Council is fictional.",
  "Harrowgate Borough Council: Officer Expenses Procedure, Part 3",
  "3.1 Every claim must be supported by an itemised receipt, irrespective of amount.",
  "3.2 Any claim exceeding £150 requires the prior written approval of the Head of Service. Claims arising from the same transaction, journey or day shall be aggregated for the purpose of every limit in this Part.",
  "3.3 Officers on overnight duty receive a subsistence allowance of £35 per day. The allowance is payable once per day. It is in lieu of all meal expenses, and no separate meal claim is admissible for a day on which it is paid.",
  "3.4 Meals on day visits are reimbursed up to £12 per meal.",
  "3.5 Use of a private vehicle is reimbursed at 28p per kilometre. This rate includes fuel; fuel receipts shall not be claimed for any journey reimbursed by distance.",
  "3.6 Each receipt may be submitted once only, and duplicate submissions shall be rejected.",
  "3.7 Claims must be submitted within 60 days of the expense being incurred.",
].join("\n");

export const harrowgateCouncil: EvalPolicy = {
  id: "holdout-expense-harrowgate-council",
  business: "Harrowgate Borough Council",
  kind: "expense",
  synthetic: true,
  text,
  model: expenseModel({
    receiptThreshold: q(0, "supported by an itemised receipt, irrespective of amount"),
    approvalThreshold: q(15000, "Any claim exceeding £150"),
    splitClaimsAggregated: q(
      true,
      "Claims arising from the same transaction, journey or day shall be aggregated for the purpose of every limit in this Part.",
    ),
    perDiem: q(3500, "a subsistence allowance of £35 per day"),
    perDiemExcludesMealClaims: q(true, "no separate meal claim is admissible for a day on which it is paid"),
    mealCap: q(1200, "reimbursed up to £12 per meal"),
    mileageRate: q(28, "28p per kilometre"),
    mileageExcludesFuel: q(true, "fuel receipts shall not be claimed for any journey reimbursed by distance"),
    duplicateCheck: q(true, "Each receipt may be submitted once only"),
    claimWindowDays: q(60, "within 60 days of the expense being incurred"),
  }),
  holes: [],
};
