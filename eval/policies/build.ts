import type { ExpenseParams, Param, PolicyModel, StoreParams } from "@/engine/types";

/** A parameter the policy sets, with its verbatim supporting quote. */
export function q<const T extends string | number | boolean>(value: T, quote: string): Param<T> {
  return { value, quote };
}

function silent<T>(): Param<T> {
  return { value: null, quote: null };
}

/** Every parameter not passed is silent. */
export function storeModel(set: Partial<StoreParams>): PolicyModel {
  const params: StoreParams = {
    returnWindowDays: silent(),
    returnRequiresUnused: silent(),
    restockingFeePct: silent(),
    refundMethod: silent(),
    refundBasis: silent(),
    couponPct: silent(),
    couponMinSpend: silent(),
    couponLimit: silent(),
    couponsStackable: silent(),
    couponProratedOnReturn: silent(),
    referralReward: silent(),
    referralLimitPerPerson: silent(),
    referralNeedsKeptPurchase: silent(),
    selfReferralBlocked: silent(),
    giftWithPurchaseValue: silent(),
    giftMinSpend: silent(),
    giftReturnRequired: silent(),
    priceAdjustDays: silent(),
    priceAdjustBlocksReturn: silent(),
    ...set,
  };
  return { kind: "store", params };
}

/** Every parameter not passed is silent. */
export function expenseModel(set: Partial<ExpenseParams>): PolicyModel {
  const params: ExpenseParams = {
    receiptThreshold: silent(),
    approvalThreshold: silent(),
    splitClaimsAggregated: silent(),
    perDiem: silent(),
    perDiemExcludesMealClaims: silent(),
    mealCap: silent(),
    duplicateCheck: silent(),
    claimWindowDays: silent(),
    mileageRate: silent(),
    mileageExcludesFuel: silent(),
    ...set,
  };
  return { kind: "expense", params };
}
