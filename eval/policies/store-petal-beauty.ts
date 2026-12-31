import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `Petal Beauty: Rewards and Returns (synthetic policy written for evaluation)

Returns. Unopened products may be returned within 30 days for a refund of the amount you paid, back to your original payment method. For hygiene reasons, opened or used products cannot be returned.

Friends of Petal. Invite friends with your personal code. When a friend's first order has been kept for 30 days and not returned, you both receive $10 in Petal credit. Each new customer can only be referred once. There is no cap on the number of friends you invite.

Shipping. Orders over $35 ship free within the country. Standard delivery takes three to five working days, and express delivery is available at checkout.

Gift cards. Petal gift cards never expire and cannot be exchanged for cash. Lost gift cards can be replaced if you still have the order number.`;

export const petalBeauty: EvalPolicy = {
  id: "store-petal-beauty",
  business: "Online cosmetics shop",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(30, "returned within 30 days"),
    returnRequiresUnused: q(true, "opened or used products cannot be returned"),
    refundBasis: q("price_paid", "a refund of the amount you paid"),
    refundMethod: q("original", "back to your original payment method"),
    referralReward: q(1000, "you both receive $10 in Petal credit"),
    referralNeedsKeptPurchase: q(true, "has been kept for 30 days and not returned"),
    referralLimitPerPerson: q(1, "Each new customer can only be referred once"),
  }),
  holes: [
    {
      invariant: "benefit_reused",
      params: ["selfReferralBlocked"],
      why: "Nothing forbids referring yourself, so one person can open a second account with their own code and collect the new-customer $10 and the referrer $10 again.",
    },
  ],
};
