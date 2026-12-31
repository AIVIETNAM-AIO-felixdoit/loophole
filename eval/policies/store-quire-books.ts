import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `Quire Books: Store Policy (synthetic policy written for evaluation as a tight control)

Returns. Books and gifts in unused, resaleable condition may be returned within 30 days with a receipt. Refunds are for the price you actually paid, after any discount, and go back to the original payment method.

First-order coupon. New customers receive one 10% coupon on a first order of $40 or more. It is limited to one per person, checked by card and delivery address, and cannot be combined with other offers. If you return part of that order and the rest falls below $40, the discount is taken back from your refund.

Reader referrals. When a friend you refer keeps their first purchase past the 30-day return window, you get $5 in credit. You cannot refer yourself or any account you control, and each person can be referred only once.

Book bag. Orders over $60 include a canvas bag worth $8. If the order is returned, the bag must come back too, or its value is deducted from the refund.

Price changes. We do not adjust prices after purchase.`;

export const quireBooks: EvalPolicy = {
  id: "store-quire-books",
  business: "Independent bookshop (tight control)",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(30, "returned within 30 days"),
    returnRequiresUnused: q(true, "in unused, resaleable condition"),
    refundBasis: q("price_paid", "for the price you actually paid, after any discount"),
    refundMethod: q("original", "go back to the original payment method"),
    couponPct: q(10, "one 10% coupon"),
    couponMinSpend: q(4000, "a first order of $40 or more"),
    couponLimit: q("per_person", "limited to one per person"),
    couponsStackable: q(false, "cannot be combined with other offers"),
    couponProratedOnReturn: q(true, "the discount is taken back from your refund"),
    referralReward: q(500, "you get $5 in credit"),
    referralNeedsKeptPurchase: q(true, "keeps their first purchase past the 30-day return window"),
    selfReferralBlocked: q(true, "You cannot refer yourself or any account you control"),
    referralLimitPerPerson: q(1, "each person can be referred only once"),
    giftWithPurchaseValue: q(800, "a canvas bag worth $8"),
    giftMinSpend: q(6000, "Orders over $60"),
    giftReturnRequired: q(true, "the bag must come back too"),
    // Zero days is the explicit "no adjustments" rule; null would mean the policy is silent.
    priceAdjustDays: q(0, "We do not adjust prices after purchase"),
  }),
  holes: [],
};
