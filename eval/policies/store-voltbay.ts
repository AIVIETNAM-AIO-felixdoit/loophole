import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `VoltBay Electronics: Customer Policy (synthetic policy written for evaluation)

Returns. Unopened products can be returned within 14 days of purchase. Opened or used products cannot be returned unless they are faulty. We refund the price you paid, to your original card.

Welcome offer. New accounts get 10% off their first order with the code HELLO10, one per account. Codes cannot be stacked.

Refer a friend. Share your personal link. When your friend places their first order, you receive $25 in store credit. There is no limit on how many friends you can refer. You may not refer yourself.

Price promise. If we lower the price of something you bought within 14 days of your purchase, contact us and we will refund the difference.

Warranty. Faulty products are covered by the manufacturer's warranty. VoltBay staff can help you file a warranty claim at the service desk in any store.`;

export const voltBay: EvalPolicy = {
  id: "store-voltbay",
  business: "Electronics retailer with referrals",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(14, "returned within 14 days of purchase"),
    returnRequiresUnused: q(true, "Opened or used products cannot be returned"),
    refundBasis: q("price_paid", "We refund the price you paid"),
    refundMethod: q("original", "to your original card"),
    couponPct: q(10, "10% off their first order"),
    couponLimit: q("per_account", "one per account"),
    couponsStackable: q(false, "Codes cannot be stacked"),
    referralReward: q(2500, "you receive $25 in store credit"),
    selfReferralBlocked: q(true, "You may not refer yourself"),
    priceAdjustDays: q(14, "within 14 days of your purchase"),
  }),
  holes: [
    {
      invariant: "benefit_reused",
      params: ["couponLimit"],
      why: "HELLO10 is limited per account, not per person, so one person can open several accounts and take the new-customer discount each time.",
    },
    {
      invariant: "reward_without_sale",
      params: ["referralNeedsKeptPurchase"],
      why: "The $25 credit is paid when the friend places a first order; nothing requires the order to be kept, so it can be returned unopened and the credit stays.",
    },
    {
      invariant: "refund_exceeds_paid",
      params: ["priceAdjustBlocksReturn", "priceAdjustDays"],
      why: "After a price drop the customer claims the difference, then returns the unopened item for the full price paid, getting back more than was paid.",
    },
  ],
};
