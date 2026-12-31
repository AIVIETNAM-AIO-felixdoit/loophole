import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Brindle & Bark is not a real business.",
  "Brindle & Bark Pet Supply: returns and offers",
  "- Return window: 30 days from delivery.",
  "- Any item, any condition. Chewed toys and opened food bags included.",
  "- No restocking fee.",
  "- Refunds go to the original card, for the amount you paid.",
  "- Welcome code WOOF15: 15% off your first order on orders of $40 or more.",
  "- WOOF15 is limited to one per account.",
  "- Can't be combined with other codes.",
  "- If a return drops an order below $40, the WOOF15 discount is taken back from your refund.",
  "- Damaged on arrival? Send a photo within 48 hours and we replace it.",
  "- Gift cards are not returnable.",
  "- Questions: help desk, 9am to 5pm, Monday to Friday.",
].join("\n");

export const brindleBark: EvalPolicy = {
  id: "holdout-store-brindle-bark",
  business: "Brindle & Bark Pet Supply",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(30, "Return window: 30 days from delivery."),
    returnRequiresUnused: q(false, "Any item, any condition."),
    restockingFeePct: q(0, "No restocking fee."),
    refundMethod: q("original", "Refunds go to the original card"),
    refundBasis: q("price_paid", "for the amount you paid"),
    couponPct: q(15, "15% off your first order"),
    couponMinSpend: q(4000, "on orders of $40 or more"),
    couponLimit: q("per_account", "limited to one per account"),
    couponsStackable: q(false, "Can't be combined with other codes."),
    couponProratedOnReturn: q(
      true,
      "If a return drops an order below $40, the WOOF15 discount is taken back from your refund.",
    ),
  }),
  holes: [
    {
      invariant: "free_rental",
      params: ["returnRequiresUnused"],
      why: "Items in any condition are refunded in full with no fee, so a customer can use an item for up to 30 days and return it.",
    },
    {
      invariant: "benefit_reused",
      params: ["couponLimit"],
      why: "The first-order code is limited per account rather than per person, so one person can open several accounts and use it each time.",
    },
  ],
};
