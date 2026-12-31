import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `Summit Outfitters Gear Guarantee (synthetic policy written for evaluation)

Our guarantee. If our gear does not live up to your trip, bring it back. Used gear is welcome: you may return any item within 365 days, even after you have taken it into the field. Refunds are paid at the item's full list price to your original payment method.

Trail Pass. Every new online account gets a 25% Trail Pass coupon for orders of $200 or more, one per account. Trail Pass can be combined with any other Summit coupon.

Free headlamp. Orders of $150 or more include a free headlamp valued at $35.

Rentals. Tents and packs can also be rented by the week at any of our stores. Rental fees are listed at the counter and include cleaning.

Repairs. Bring torn jackets and broken zips to the repair bench; small repairs are free for Summit purchases. We stand behind everything we sell. Thanks for exploring with us.`;

export const summitOutfitters: EvalPolicy = {
  id: "store-summit-outfitters",
  business: "Outdoor and sporting goods chain",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(365, "within 365 days"),
    returnRequiresUnused: q(false, "Used gear is welcome"),
    refundBasis: q("list_price", "at the item's full list price"),
    refundMethod: q("original", "to your original payment method"),
    couponPct: q(25, "a 25% Trail Pass coupon"),
    couponMinSpend: q(20000, "for orders of $200 or more"),
    couponLimit: q("per_account", "one per account"),
    couponsStackable: q(true, "can be combined with any other Summit coupon"),
    giftWithPurchaseValue: q(3500, "a free headlamp valued at $35"),
    giftMinSpend: q(15000, "Orders of $150 or more"),
  }),
  holes: [
    {
      invariant: "free_rental",
      params: ["returnRequiresUnused"],
      why: "Used gear may be returned for up to a year, so a tent can be taken on a trip and refunded in full, while the same tent costs a weekly fee to rent.",
    },
    {
      invariant: "refund_exceeds_paid",
      params: ["refundBasis"],
      why: "Refunds are at full list price, so anything bought with the 25% Trail Pass refunds more than was paid.",
    },
    {
      invariant: "benefit_reused",
      params: ["couponLimit"],
      why: "The new-account coupon is one per account, so one person with several online accounts gets it several times.",
    },
    {
      invariant: "threshold_dodged",
      params: ["couponProratedOnReturn", "couponMinSpend"],
      why: "Buy over $200 with Trail Pass, return part of the order to drop below $200, and nothing says the 25% is recalculated.",
    },
    {
      invariant: "reward_without_sale",
      params: ["giftReturnRequired"],
      why: "The $35 headlamp comes with orders of $150 or more, and the policy never asks for it back when the order is returned.",
    },
  ],
};
