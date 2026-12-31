import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Quillmark Stationery does not exist.",
  "Quillmark Stationery: how things work here",
  "Friends first. Every friend you bring to Quillmark earns you a $5 credit the moment they create an account with your link, whether or not they ever buy anything.",
  "Codes next. The code INK20 takes 20% off any basket of $30 or more. Each person may use it once, and it will not work alongside any other code.",
  "And if something isn't right? Items that come back to us unopened within 60 days are refunded at the price you paid. That refund arrives as Quillmark store credit rather than money back to your card. Opened pens, inks and notebooks cannot be returned, for hygiene reasons and because they cannot be resold.",
  "Shipping is free over $25. We pack everything in recycled paper and ship within two working days.",
].join("\n");

export const quillmark: EvalPolicy = {
  id: "holdout-store-quillmark",
  business: "Quillmark Stationery",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    referralReward: q(500, "earns you a $5 credit"),
    referralNeedsKeptPurchase: q(false, "whether or not they ever buy anything"),
    couponPct: q(20, "takes 20% off"),
    couponMinSpend: q(3000, "any basket of $30 or more"),
    couponLimit: q("per_person", "Each person may use it once"),
    couponsStackable: q(false, "it will not work alongside any other code"),
    returnWindowDays: q(60, "unopened within 60 days"),
    returnRequiresUnused: q(true, "Opened pens, inks and notebooks cannot be returned"),
    refundBasis: q("price_paid", "refunded at the price you paid"),
    refundMethod: q("store_credit", "That refund arrives as Quillmark store credit"),
  }),
  holes: [
    {
      invariant: "benefit_reused",
      params: ["selfReferralBlocked", "referralLimitPerPerson"],
      why: "Nothing stops a person from creating accounts with their own link, and there is no cap on rewards, so one person can collect the $5 credit again and again.",
    },
    {
      invariant: "reward_without_sale",
      params: ["referralNeedsKeptPurchase"],
      why: "The referral credit is paid on sign-up whether or not the friend ever buys, so it is earned with no kept sale.",
    },
    {
      invariant: "threshold_dodged",
      params: ["couponProratedOnReturn"],
      why: "INK20 needs a $30 basket, but nothing claws the discount back when unopened items are returned and the basket falls below $30.",
    },
  ],
};
