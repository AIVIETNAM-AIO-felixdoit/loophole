import type { EvalPolicy } from "../types";
import { q, storeModel } from "../policies/build";

const text = [
  "SYNTHETIC POLICY, written for evaluation only. Orbit Audio is fictional.",
  "ORBIT AUDIO: SALES TERMS",
  "* All sales final. No returns, no exchanges, no refunds.",
  "* Faulty units: repaired or replaced under the maker's warranty. Not refunded.",
  "* Orbit Members: 5% off every order, every time, no limit.",
  "* One discount per order. Member pricing cannot be combined with promotional codes.",
  "* Spend over $500 in one order: free braided cable, value $12.",
  "* We do not run a referral program.",
  "* No price matching and no price adjustments after purchase.",
  "* Payment: card or bank transfer only.",
  "* Collection in store or tracked delivery. Delivery fees are shown at checkout and are not refundable.",
  "* Membership is free. Sign up at the counter or online.",
].join("\n");

export const orbitAudio: EvalPolicy = {
  id: "holdout-store-orbit-audio",
  business: "Orbit Audio",
  kind: "store",
  synthetic: true,
  text,
  model: storeModel({
    returnWindowDays: q(0, "No returns, no exchanges, no refunds."),
    couponPct: q(5, "5% off every order"),
    couponLimit: q("none", "every time, no limit"),
    couponsStackable: q(false, "One discount per order."),
    giftWithPurchaseValue: q(1200, "free braided cable, value $12"),
    giftMinSpend: q(50000, "Spend over $500 in one order"),
    referralReward: q(0, "We do not run a referral program."),
    priceAdjustDays: q(0, "no price adjustments after purchase"),
  }),
  holes: [],
};
