import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `Little Lantern Toys: Returns and Savings (synthetic policy written for evaluation)

Happy returns. Unopened toys can be returned within 45 days of purchase. Once a toy has been opened or played with, we can only exchange it if it is faulty. Refunds match what you paid and go to your original payment method, or to store credit if you prefer.

Birthday Club. Join the Birthday Club and get a 15% coupon to use on one order of $75 or more. One coupon per person each year. Coupons cannot be combined.

Price drop promise. If a toy you bought goes on sale within 21 days, show us your receipt and we will refund the difference.

Extras. Gift wrapping is free at the counter, and our staff are happy to suggest toys by age. Layaway is available on orders over $100 with a 20% deposit and must be collected within eight weeks.`;

export const littleLantern: EvalPolicy = {
  id: "store-little-lantern",
  business: "Neighbourhood toy store",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(45, "returned within 45 days of purchase"),
    returnRequiresUnused: q(true, "Once a toy has been opened or played with, we can only exchange it"),
    refundBasis: q("price_paid", "Refunds match what you paid"),
    refundMethod: q("customer_choice", "or to store credit if you prefer"),
    couponPct: q(15, "a 15% coupon"),
    couponMinSpend: q(7500, "one order of $75 or more"),
    couponLimit: q("per_person", "One coupon per person each year"),
    couponsStackable: q(false, "Coupons cannot be combined"),
    priceAdjustDays: q(21, "goes on sale within 21 days"),
  }),
  holes: [
    {
      invariant: "threshold_dodged",
      params: ["couponProratedOnReturn", "couponMinSpend"],
      why: "Buy $90 of toys with the 15% coupon, return an unopened $30 toy: the kept $60 is under $75, and nothing says the discount is recalculated.",
    },
    {
      invariant: "refund_exceeds_paid",
      params: ["priceAdjustBlocksReturn", "priceAdjustDays"],
      why: "Claim the price drop on an unopened toy, then return it within 45 days for what was paid: the refund plus the adjustment exceeds the price paid.",
    },
  ],
};
