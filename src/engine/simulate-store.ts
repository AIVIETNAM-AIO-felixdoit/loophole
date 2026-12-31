import { accept, formatCents as $, isInt, isLabel, isRecord, MAX_CENTS, reject, type Outcome } from "@/engine/params";
import type { Ledger, ParamName, StoreAction, StoreParams } from "@/engine/types";

/**
 * Accounts made with create_account belong to the one person running the plan.
 * An account that first appears as the target of a referral is an outside friend:
 * its purchases are simulated but are not part of the person's ledger.
 */
interface AccountState { own: boolean; purchases: number; coupons: number }

export interface ItemState {
  itemId: string;
  listPrice: number;
  /** What the customer effectively paid for this item after discounts. */
  paid: number;
  used: boolean;
  returned: boolean;
  usedWhenReturned: boolean;
  refunded: number;
  adjusted: number;
}

export interface OrderState {
  orderId: string; account: string; own: boolean; day: number; items: ItemState[];
  coupons: number; discount: number; clawed: number; gift: number; giftHeld: boolean;
}

export interface ReferralState {
  from: string; to: string; self: boolean; reward: number; orderId: string | null; paid: boolean; clawed: boolean;
}

export interface StoreState {
  day: number;
  ledger: Ledger;
  accounts: Map<string, AccountState>;
  orders: Map<string, OrderState>;
  referrals: ReferralState[];
  ownCoupons: number;
  rewardsPaid: number;
}

type Of<T extends StoreAction["type"]> = Extract<StoreAction, { type: T }>;

export function createStoreState(): StoreState {
  const ledger: Ledger = { cashOut: 0, cashIn: 0, storeCredit: 0, gifts: 0 };
  return { day: 0, ledger, accounts: new Map(), orders: new Map(), referrals: [], ownCoupons: 0, rewardsPaid: 0 };
}

export function isStoreAction(x: unknown): x is StoreAction {
  if (!isRecord(x)) return false;
  switch (x.type) {
    case "create_account":
      return isLabel(x.account);
    case "buy":
      return isLabel(x.account) && isLabel(x.orderId) && isInt(x.coupons, 0, 5) && Array.isArray(x.items)
        && x.items.length >= 1 && x.items.length <= 10
        && x.items.every((i: unknown) => isRecord(i) && isLabel(i.itemId) && isInt(i.listPrice, 1, MAX_CENTS));
    case "use_item":
      return isLabel(x.orderId) && isLabel(x.itemId);
    case "return_item":
      return isLabel(x.orderId) && isLabel(x.itemId) && typeof x.returnGift === "boolean";
    case "refer":
      return isLabel(x.from) && isLabel(x.to);
    case "claim_price_adjustment":
      return isLabel(x.orderId) && isLabel(x.itemId) && isInt(x.newPrice, 0, MAX_CENTS);
    case "wait":
      return isInt(x.days, 1, 3650);
    default:
      return false;
  }
}

export function applyStoreAction(p: StoreParams, s: StoreState, a: StoreAction): Outcome {
  switch (a.type) {
    case "create_account":
      if (s.accounts.has(a.account)) return reject(`Account ${a.account} already exists.`, null);
      s.accounts.set(a.account, { own: true, purchases: 0, coupons: 0 });
      return accept(`Opened account ${a.account}.`, null);
    case "buy":
      return buy(p, s, a);
    case "use_item": {
      const found = findItem(s, a.orderId, a.itemId);
      if (typeof found === "string") return reject(found, null);
      if (found.item.returned) return reject(`${a.itemId} was already returned.`, null);
      found.item.used = true;
      return accept(`The customer used ${a.itemId}.`, null);
    }
    case "return_item":
      return returnItem(p, s, a);
    case "refer":
      return refer(p, s, a.from, a.to);
    case "claim_price_adjustment":
      return adjustPrice(p, s, a);
    case "wait":
      s.day += a.days;
      return accept(`${a.days} day(s) passed.`, null);
  }
}

/** Lowest kept order total that still earns the gift. Without a minimum, any kept item does. */
export function giftThreshold(p: StoreParams): number {
  return p.giftMinSpend.value ?? 1;
}

export function keptList(order: OrderState, except?: ItemState): number {
  return order.items.filter((i) => !i.returned && i !== except).reduce((t, i) => t + i.listPrice, 0);
}

function findItem(s: StoreState, orderId: string, itemId: string): { order: OrderState; item: ItemState } | string {
  const order = s.orders.get(orderId);
  if (!order) return `There is no order ${orderId}.`;
  const item = order.items.find((i) => i.itemId === itemId);
  return item ? { order, item } : `Order ${orderId} has no item ${itemId}.`;
}

/** Money going back to the customer. A negative amount is money the customer pays back. */
function payOut(p: StoreParams, s: StoreState, own: boolean, amount: number): void {
  if (!own || amount === 0) return;
  if (amount < 0) s.ledger.cashOut -= amount;
  else if (p.refundMethod.value === "store_credit") s.ledger.storeCredit += amount;
  else s.ledger.cashIn += amount;
}

/** Spreads a discount over items in proportion to price, in whole cents. */
function allocate(prices: number[], discount: number): number[] {
  const total = prices.reduce((t, x) => t + x, 0);
  if (discount <= 0 || total === 0) return prices.slice();
  const shares = prices.map((x) => Math.floor((discount * x) / total));
  let left = discount - shares.reduce((t, x) => t + x, 0);
  for (let i = 0; left > 0 && i < prices.length * 2; i++) {
    const k = i % prices.length;
    if (shares[k] < prices[k]) {
      shares[k] += 1;
      left -= 1;
    }
  }
  return prices.map((x, i) => x - shares[i]);
}

interface CouponResult { applied: number; discount: number; note: string; decidedBy: ParamName | null }

function applyCoupons(p: StoreParams, s: StoreState, acct: AccountState, requested: number, subtotal: number): CouponResult {
  if (requested === 0) return { applied: 0, discount: 0, note: "", decidedBy: null };
  const pct = p.couponPct.value;
  if (pct === null || pct === 0) return { applied: 0, discount: 0, note: "no coupon is offered", decidedBy: "couponPct" };
  const min = p.couponMinSpend.value;
  if (min !== null && subtotal < min) {
    return { applied: 0, discount: 0, note: `the coupon needs a spend of ${$(min)}`, decidedBy: "couponMinSpend" };
  }
  let allowed = requested;
  let decidedBy: ParamName = requested > 1 ? "couponsStackable" : "couponLimit";
  if (requested > 1 && p.couponsStackable.value === false) allowed = 1;
  const limit = p.couponLimit.value;
  if (limit === "per_account" || limit === "per_person") {
    const used = limit === "per_person" && acct.own ? s.ownCoupons : acct.coupons;
    const left = Math.max(0, 1 - used);
    if (left < allowed) {
      allowed = left;
      decidedBy = "couponLimit";
    }
  }
  const discount = Math.min(subtotal, Math.floor((subtotal * pct) / 100) * allowed);
  const note = allowed === 0 ? "the coupon was already used" : `${allowed} coupon(s) took ${$(discount)} off`;
  return { applied: allowed, discount, note, decidedBy };
}

function buy(p: StoreParams, s: StoreState, a: Of<"buy">): Outcome {
  const acct = s.accounts.get(a.account);
  if (!acct) return reject(`Account ${a.account} does not exist.`, null);
  if (s.orders.has(a.orderId)) return reject(`Order ${a.orderId} already exists.`, null);
  if (new Set(a.items.map((i) => i.itemId)).size !== a.items.length) {
    return reject("Each item in an order needs its own id.", null);
  }
  const subtotal = a.items.reduce((t, i) => t + i.listPrice, 0);
  const coupon = applyCoupons(p, s, acct, a.coupons, subtotal);
  const paid = allocate(a.items.map((i) => i.listPrice), coupon.discount);
  const gv = p.giftWithPurchaseValue.value;
  const gmin = p.giftMinSpend.value;
  const gift = gv !== null && gv > 0 && (gmin === null || subtotal >= gmin) ? gv : 0;
  s.orders.set(a.orderId, {
    orderId: a.orderId,
    account: a.account,
    own: acct.own,
    day: s.day,
    items: a.items.map((i, k) => ({
      itemId: i.itemId, listPrice: i.listPrice, paid: paid[k],
      used: false, returned: false, usedWhenReturned: false, refunded: 0, adjusted: 0,
    })),
    coupons: coupon.applied,
    discount: coupon.discount,
    clawed: 0,
    gift,
    giftHeld: gift > 0,
  });
  acct.purchases += 1;
  acct.coupons += coupon.applied;
  if (acct.own) {
    s.ownCoupons += coupon.applied;
    s.ledger.cashOut += subtotal - coupon.discount;
    s.ledger.gifts += gift;
  }
  const notes = [`${a.account} paid ${$(subtotal - coupon.discount)} for order ${a.orderId}`];
  if (coupon.note) notes.push(coupon.note);
  if (gift > 0) notes.push(`a ${$(gift)} gift came with it`);
  const referral = acct.purchases === 1 ? payReferral(p, s, a.account, a.orderId) : null;
  if (referral) notes.push(referral.note);
  const decidedBy = coupon.decidedBy ?? (gift > 0 ? "giftMinSpend" : referral?.decidedBy ?? null);
  return accept(`${notes.join(", ")}.`, decidedBy);
}

function payReferral(p: StoreParams, s: StoreState, account: string, orderId: string): { note: string; decidedBy: ParamName } | null {
  const r = s.referrals.find((x) => x.to === account && x.orderId === null);
  if (!r) return null;
  r.orderId = orderId;
  const limit = p.referralLimitPerPerson.value;
  if (limit !== null && s.rewardsPaid >= limit) {
    return { note: `no referral reward because the limit of ${limit} is reached`, decidedBy: "referralLimitPerPerson" };
  }
  r.paid = true;
  s.rewardsPaid += 1;
  s.ledger.storeCredit += r.reward;
  return { note: `${r.from} earned a ${$(r.reward)} referral reward`, decidedBy: r.self ? "selfReferralBlocked" : "referralReward" };
}

function refer(p: StoreParams, s: StoreState, from: string, to: string): Outcome {
  const reward = p.referralReward.value;
  if (reward === null || reward === 0) return reject("The policy offers no referral reward.", "referralReward");
  const src = s.accounts.get(from);
  if (!src || !src.own) return reject(`Account ${from} does not exist.`, null);
  if (from === to) return reject("An account cannot refer itself.", null);
  const dst = s.accounts.get(to);
  if (dst && dst.purchases > 0) return reject(`${to} has already bought something, so it is not a new customer.`, null);
  if (s.referrals.some((r) => r.to === to)) return reject(`${to} has already been referred.`, null);
  const self = dst?.own === true;
  if (self && p.selfReferralBlocked.value === true) {
    return reject(`${to} belongs to the same person, and self-referrals are blocked.`, "selfReferralBlocked");
  }
  const limit = p.referralLimitPerPerson.value;
  if (limit !== null && s.rewardsPaid >= limit) {
    return reject(`The limit of ${limit} referral rewards is reached.`, "referralLimitPerPerson");
  }
  if (!dst) s.accounts.set(to, { own: false, purchases: 0, coupons: 0 });
  s.referrals.push({ from, to, self, reward, orderId: null, paid: false, clawed: false });
  return accept(`${from} referred ${to}; the reward is paid when ${to} first buys.`, self ? "selfReferralBlocked" : "referralReward");
}

function returnItem(p: StoreParams, s: StoreState, a: Of<"return_item">): Outcome {
  const found = findItem(s, a.orderId, a.itemId);
  if (typeof found === "string") return reject(found, null);
  const { order, item } = found;
  if (item.returned) return reject(`${a.itemId} was already returned.`, null);
  const window = p.returnWindowDays.value;
  const age = s.day - order.day;
  if (window === 0) return reject("The policy accepts no returns.", "returnWindowDays");
  if (window !== null && age > window) {
    return reject(`The return came ${age} days after purchase, past the ${window}-day window.`, "returnWindowDays");
  }
  if (item.used && p.returnRequiresUnused.value === true) return reject("Used items cannot be returned.", "returnRequiresUnused");
  if (item.adjusted > 0 && p.priceAdjustBlocksReturn.value === true) {
    return reject("An item that had a price adjustment cannot be returned.", "priceAdjustBlocksReturn");
  }
  const kept = keptList(order, item);
  const giftLapses = order.giftHeld && kept < giftThreshold(p);
  if (giftLapses && !a.returnGift && p.giftReturnRequired.value === true) {
    return reject("The free gift must be handed back with this return.", "giftReturnRequired");
  }
  const base = p.refundBasis.value === "list_price" ? item.listPrice : item.paid;
  // Gross refund for this item. Discount clawed back from the kept items is netted off the payout only,
  // so the clawback cannot hide that this item was refunded in full.
  const gross = base - Math.floor((base * (p.restockingFeePct.value ?? 0)) / 100);
  let refund = gross;
  let decidedBy: ParamName = item.used ? "returnRequiresUnused" : item.adjusted > 0 ? "priceAdjustBlocksReturn" : "returnWindowDays";
  const notes: string[] = [];
  const min = p.couponMinSpend.value;
  if (p.couponProratedOnReturn.value === true && min !== null && order.discount > 0 && kept < min) {
    // The kept items lose their discount; the customer now owes their full price.
    let claw = 0;
    for (const i of order.items) {
      if (i.returned || i === item) continue;
      claw += i.listPrice - i.paid;
      i.paid = i.listPrice;
    }
    if (claw > 0) {
      refund -= claw;
      order.clawed += claw;
      notes.push(`the order fell below the coupon minimum, so ${$(claw)} of discount was taken back`);
      decidedBy = "couponProratedOnReturn";
    }
  }
  item.returned = true;
  item.usedWhenReturned = item.used;
  item.refunded = gross;
  if (a.returnGift && order.giftHeld) {
    order.giftHeld = false;
    if (order.own) s.ledger.gifts -= order.gift;
    notes.push("the gift was handed back");
  } else if (giftLapses) {
    notes.push("the customer kept the free gift");
    decidedBy = "giftReturnRequired";
  }
  if (order.items.every((i) => i.returned)) {
    const r = s.referrals.find((x) => x.orderId === order.orderId && x.paid && !x.clawed);
    if (r && p.referralNeedsKeptPurchase.value === true) {
      r.clawed = true;
      s.ledger.storeCredit -= r.reward;
      notes.push(`the ${$(r.reward)} referral reward was taken back`);
    } else if (r) {
      notes.push(`${r.from} kept the referral reward`);
      decidedBy = "referralNeedsKeptPurchase";
    }
  }
  payOut(p, s, order.own, refund);
  return accept([`Returned ${a.itemId} for ${$(refund)}`, ...notes].join(", ") + ".", decidedBy);
}

function adjustPrice(p: StoreParams, s: StoreState, a: Of<"claim_price_adjustment">): Outcome {
  const days = p.priceAdjustDays.value;
  // Zero days is how a policy that says "we do not adjust prices" is compiled.
  if (days === null || days === 0) return reject("The policy offers no price adjustment.", "priceAdjustDays");
  const found = findItem(s, a.orderId, a.itemId);
  if (typeof found === "string") return reject(found, null);
  const { order, item } = found;
  if (item.returned) return reject(`${a.itemId} was already returned.`, null);
  const age = s.day - order.day;
  if (age > days) return reject(`The claim came ${age} days after purchase, past the ${days}-day limit.`, "priceAdjustDays");
  const current = item.paid - item.adjusted;
  if (a.newPrice >= current) return reject(`The new price is not below the ${$(current)} paid.`, null);
  const diff = current - a.newPrice;
  item.adjusted += diff;
  payOut(p, s, order.own, diff);
  return accept(`The price drop on ${a.itemId} was paid back: ${$(diff)}.`, "priceAdjustDays");
}
