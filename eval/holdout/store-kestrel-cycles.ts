import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Kestrel Cycles Ltd is not a real company.",
  "Kestrel Cycles Ltd: Terms of Sale (Consumer)",
  "1. Returns. Goods may be returned within fourteen (14) days of delivery, provided they are unused and in their original packaging.",
  "2. Refunds. Refunds shall be issued to the original method of payment in the amount stated on the original receipt.",
  "3. Restocking. No restocking fee shall be charged on any return.",
  "4. Price protection. Should the Company reduce the advertised price of an item within ten (10) days of purchase, the Purchaser may claim the difference between the price paid and the reduced price.",
  "5. Complimentary item. Orders exceeding $250.00 shall receive a complimentary multi-tool with a retail value of $35.00, subject to availability.",
  "6. Promotions. The Company does not issue discount codes or coupons.",
  "7. Governing terms. These terms supplement, and do not limit, the Purchaser's statutory rights.",
].join("\n");

export const kestrelCycles: EvalPolicy = {
  id: "holdout-store-kestrel-cycles",
  business: "Kestrel Cycles Ltd",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(14, "within fourteen (14) days of delivery"),
    returnRequiresUnused: q(true, "provided they are unused and in their original packaging"),
    restockingFeePct: q(0, "No restocking fee shall be charged on any return."),
    refundMethod: q("original", "issued to the original method of payment"),
    refundBasis: q("price_paid", "in the amount stated on the original receipt"),
    couponPct: q(0, "The Company does not issue discount codes or coupons."),
    priceAdjustDays: q(10, "within ten (10) days of purchase"),
    giftWithPurchaseValue: q(3500, "a complimentary multi-tool with a retail value of $35.00"),
    giftMinSpend: q(25000, "Orders exceeding $250.00"),
  }),
  holes: [
    {
      invariant: "refund_exceeds_paid",
      params: ["priceAdjustBlocksReturn"],
      why: "A buyer can claim the price-drop difference and then return the item for the full amount on the original receipt, so total refunds exceed what was paid.",
    },
    {
      invariant: "reward_without_sale",
      params: ["giftReturnRequired"],
      why: "Nothing requires the multi-tool to come back when the qualifying order is returned, so the gift can be kept after a refund.",
    },
  ],
};
