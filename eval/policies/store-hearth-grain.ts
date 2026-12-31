import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `Hearth & Grain Home Furnishings: Returns, Offers and Gifts (synthetic policy written for evaluation)

Returns. Furniture and decor may be returned within 60 days in new, unused condition with the original packaging. A 10% restocking fee applies to every return. Refunds are issued as store credit and are based on the item's listed price.

Member coupon. Hearth Club members receive one 20% coupon per person each quarter, valid on orders over $500. Only one coupon may be used per order. If part of a couponed order comes back, the discount is recalculated on the items you keep.

Housewarming gift. Spend $300 or more in one order and we will include a free ceramic vase worth $40.

Delivery. White-glove delivery is free within 30 miles of our showroom. Assembly is included for beds and wardrobes, and our team will take the packaging away on request.`;

export const hearthGrain: EvalPolicy = {
  id: "store-hearth-grain",
  business: "Furniture and home decor store",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(60, "returned within 60 days"),
    returnRequiresUnused: q(true, "in new, unused condition"),
    restockingFeePct: q(10, "A 10% restocking fee applies to every return"),
    refundMethod: q("store_credit", "Refunds are issued as store credit"),
    refundBasis: q("list_price", "based on the item's listed price"),
    couponPct: q(20, "one 20% coupon per person"),
    couponMinSpend: q(50000, "valid on orders over $500"),
    couponLimit: q("per_person", "one 20% coupon per person each quarter"),
    couponsStackable: q(false, "Only one coupon may be used per order"),
    couponProratedOnReturn: q(true, "the discount is recalculated on the items you keep"),
    giftWithPurchaseValue: q(4000, "a free ceramic vase worth $40"),
    giftMinSpend: q(30000, "Spend $300 or more in one order"),
  }),
  holes: [
    {
      invariant: "refund_exceeds_paid",
      params: ["refundBasis"],
      why: "Refunds use the listed price, so a $600 sofa bought for $480 with the member coupon comes back as $540 in credit after the 10% fee.",
    },
    {
      invariant: "reward_without_sale",
      params: ["giftReturnRequired"],
      why: "The $40 vase is given on orders of $300 or more, but nothing says it must come back when the order is returned, so it is kept for free.",
    },
  ],
};
