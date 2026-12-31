import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Fernhollow Toys is made up.",
  "A note from Marta, who runs Fernhollow Toys",
  "We started this shop because our kids deserved toys that last, and we want buying from us to feel just as simple.",
  "Every new account gets the code FIRSTPLAY: type it at checkout and your first order is 25% cheaper. You can only use one code per basket.",
  "Toys can come back within 45 days, provided they're still sealed in the box. When they do, we'll refund the toy's full shelf price to your card, no questions asked.",
  "Every order of $80 or more comes with a free wooden puzzle (worth $9). If a return takes your order under $80, please pop the puzzle in the parcel too, or we'll deduct $9 from the refund.",
  "We don't charge for return postage, and we don't charge a restocking fee either.",
  "Thank you for keeping a small toyshop going.",
  "Marta",
].join("\n");

export const fernhollowToys: EvalPolicy = {
  id: "holdout-store-fernhollow-toys",
  business: "Fernhollow Toys",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    couponPct: q(25, "your first order is 25% cheaper"),
    couponLimit: q("per_account", "Every new account gets the code FIRSTPLAY"),
    couponsStackable: q(false, "You can only use one code per basket."),
    returnWindowDays: q(45, "Toys can come back within 45 days"),
    returnRequiresUnused: q(true, "provided they're still sealed in the box"),
    refundBasis: q("list_price", "we'll refund the toy's full shelf price"),
    refundMethod: q("original", "to your card"),
    restockingFeePct: q(0, "we don't charge a restocking fee either"),
    giftWithPurchaseValue: q(900, "a free wooden puzzle (worth $9)"),
    giftMinSpend: q(8000, "Every order of $80 or more"),
    giftReturnRequired: q(
      true,
      "If a return takes your order under $80, please pop the puzzle in the parcel too, or we'll deduct $9 from the refund.",
    ),
  }),
  holes: [
    {
      invariant: "benefit_reused",
      params: ["couponLimit"],
      why: "FIRSTPLAY is given to every new account rather than every new person, so one person can open new accounts and take 25% off each time.",
    },
    {
      invariant: "refund_exceeds_paid",
      params: ["refundBasis"],
      why: "Returns are refunded at full shelf price, so a toy bought 25% off with FIRSTPLAY is refunded for more than was paid.",
    },
  ],
};
