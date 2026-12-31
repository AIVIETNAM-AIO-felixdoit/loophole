import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Moss & Mortar is an invented shop.",
  "Hi! Thanks for shopping with Moss & Mortar. We make cushions, throws and candles in small batches.",
  "Changed your mind? No problem. Send it back within 21 days, as long as it's unused and still has its tags. We refund what you actually paid, straight to your original payment method.",
  "New here? Use HELLO10 for 10% off your first order over $60. It's one per person, not per account, so please don't open extra accounts for it; we check names and delivery addresses. Only one code works per order.",
  "If you return part of an order and what's left falls under $60, we'll subtract the HELLO10 discount from your refund. Fair's fair!",
  "Love us? Refer a friend and you'll get a $15 credit once their first order has passed the 21-day return window without any of it being sent back. You can't refer yourself or anyone at your own address, but otherwise refer as many friends as you like.",
  "Lots of love,",
  "The Moss & Mortar team",
].join("\n");

export const mossMortar: EvalPolicy = {
  id: "holdout-store-moss-mortar",
  business: "Moss & Mortar",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(21, "Send it back within 21 days"),
    returnRequiresUnused: q(true, "as long as it's unused and still has its tags"),
    refundBasis: q("price_paid", "We refund what you actually paid"),
    refundMethod: q("original", "straight to your original payment method"),
    couponPct: q(10, "10% off your first order"),
    couponMinSpend: q(6000, "your first order over $60"),
    couponLimit: q("per_person", "It's one per person, not per account"),
    couponsStackable: q(false, "Only one code works per order."),
    couponProratedOnReturn: q(true, "we'll subtract the HELLO10 discount from your refund"),
    referralReward: q(1500, "you'll get a $15 credit"),
    referralNeedsKeptPurchase: q(
      true,
      "once their first order has passed the 21-day return window without any of it being sent back",
    ),
    selfReferralBlocked: q(true, "You can't refer yourself or anyone at your own address"),
  }),
  holes: [],
};
