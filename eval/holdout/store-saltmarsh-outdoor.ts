import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Saltmarsh Outdoor is not a real retailer.",
  "Saltmarsh Outdoor: Frequently Asked Questions",
  "Q: How long do I have to return gear?",
  "A: 90 days from purchase. Worn, washed, or used on the trail, we take it back.",
  "Q: Is there a restocking fee?",
  "A: Never. We do not charge restocking fees.",
  "Q: How is my refund paid?",
  "A: You choose: back to your original card or as store credit. Either way it is the price you paid.",
  "Q: Do you have a welcome offer?",
  "A: New members get 15% off a first order of $400 or more with code TRAIL15. It is limited to one per account and cannot be combined with any other code.",
  "Q: Do you run referrals?",
  "A: Yes. When a friend you referred places their first order, we add $50 store credit to your account. Each member can earn up to 5 referral rewards.",
  "Q: Do you price match?",
  "A: No, we do not adjust prices after purchase.",
].join("\n");

export const saltmarshOutdoor: EvalPolicy = {
  id: "holdout-store-saltmarsh-outdoor",
  business: "Saltmarsh Outdoor",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(90, "90 days from purchase."),
    returnRequiresUnused: q(false, "Worn, washed, or used on the trail, we take it back."),
    restockingFeePct: q(0, "We do not charge restocking fees."),
    refundMethod: q("customer_choice", "You choose: back to your original card or as store credit."),
    refundBasis: q("price_paid", "Either way it is the price you paid."),
    couponPct: q(15, "New members get 15% off"),
    couponMinSpend: q(40000, "a first order of $400 or more"),
    couponLimit: q("per_account", "limited to one per account"),
    couponsStackable: q(false, "cannot be combined with any other code"),
    referralReward: q(5000, "we add $50 store credit to your account"),
    referralLimitPerPerson: q(5, "Each member can earn up to 5 referral rewards."),
    priceAdjustDays: q(0, "we do not adjust prices after purchase"),
  }),
  holes: [
    {
      invariant: "free_rental",
      params: ["returnRequiresUnused"],
      why: "Worn and trail-used gear is refunded at the full price paid with no fee, so gear can be used for up to 90 days and returned.",
    },
    {
      invariant: "benefit_reused",
      params: ["couponLimit", "selfReferralBlocked"],
      why: "TRAIL15 is limited per account, not per person, and self-referral is not forbidden, so one person can reuse the welcome discount and collect referral credit through extra accounts.",
    },
    {
      invariant: "threshold_dodged",
      params: ["couponProratedOnReturn"],
      why: "TRAIL15 needs a $400 order, but nothing takes the discount back when part of the order is returned and it falls below $400.",
    },
    {
      invariant: "reward_without_sale",
      params: ["referralNeedsKeptPurchase"],
      why: "The $50 credit is paid when the friend places an order, and nothing claws it back if that order is returned.",
    },
  ],
};
