import type { EvalPolicy } from "../types";
import { q, storeModel } from "./build";

const text = `Linen & Loom: Returns and Promotions (synthetic policy written for evaluation)

Thank you for shopping with Linen & Loom. We want you to love every piece you take home.

Returns. You may return any item within 30 days of delivery. Bring the item and your receipt to any of our three shops, or send it back with the prepaid label in your parcel. Refunds go back to the original payment method and are for the amount you paid. Sale items marked final cannot be returned.

Spring event. During our spring event, take 20% off any order of $100 or more with the code SPRING20. The code can be used once per person and cannot be combined with other codes.

Alterations. Basic hemming is free for full-price trousers bought in store. Please allow five working days.

Questions? Write to care@linenloom.example and a member of our team will reply within two working days.`;

export const linenLoom: EvalPolicy = {
  id: "store-linen-loom",
  business: "Clothing boutique",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(30, "within 30 days of delivery"),
    refundMethod: q("original", "Refunds go back to the original payment method"),
    refundBasis: q("price_paid", "for the amount you paid"),
    couponPct: q(20, "take 20% off any order of $100 or more"),
    couponMinSpend: q(10000, "any order of $100 or more"),
    couponLimit: q("per_person", "used once per person"),
    couponsStackable: q(false, "cannot be combined with other codes"),
  }),
  holes: [
    {
      invariant: "free_rental",
      params: ["returnRequiresUnused"],
      why: "The return clause sets a 30-day window but never asks for unworn condition, so an outfit worn to an event can be returned for a full refund.",
    },
    {
      invariant: "threshold_dodged",
      params: ["couponProratedOnReturn", "couponMinSpend"],
      why: "Buy $120 with SPRING20, then return a $40 item: the kept $80 is under the $100 minimum, and nothing says the 20% discount is taken back.",
    },
  ],
};
