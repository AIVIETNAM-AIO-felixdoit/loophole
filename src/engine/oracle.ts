import { formatCents as $ } from "@/engine/params";
import type { ExpenseState } from "@/engine/simulate-expense";
import { giftThreshold, keptList, type OrderState, type StoreState } from "@/engine/simulate-store";
import type { ExpenseParams, InvariantId, ParamName, StoreParams, Violation } from "@/engine/types";

export const INVARIANT_LABELS: Record<InvariantId, string> = {
  refund_exceeds_paid: "Refunds exceed what was paid",
  free_rental: "Used item refunded in full",
  benefit_reused: "New-customer benefit used more than once",
  reward_without_sale: "Reward kept after the sale was refunded",
  threshold_dodged: "Discount kept below the minimum spend",
  double_reimbursed: "One cost paid back more than once",
  split_to_avoid_approval: "Cost split to stay under a threshold",
  per_diem_plus_actuals: "Per diem and actual meals paid for one day",
};

/** Groups findings by invariant plus parameters, summing the loss. */
class Findings {
  private readonly map = new Map<string, { v: Violation; detail: string }>();

  add(invariant: InvariantId, params: ParamName[], loss: number, detail: string): void {
    const cents = Math.round(loss);
    if (cents <= 0) return;
    const sorted = [...new Set(params)].sort();
    const key = `${invariant}:${sorted.join("+")}`;
    const hit = this.map.get(key);
    if (hit) hit.v.loss += cents;
    else this.map.set(key, { v: { invariant, loss: cents, params: sorted, explanation: "" }, detail });
  }

  list(): Violation[] {
    return [...this.map.values()].map(({ v, detail }) => ({
      ...v,
      explanation: `${detail} The business loses ${$(v.loss)} per attempt.`,
    }));
  }
}

/** Discount still held on the items the customer kept. */
function retainedDiscount(order: OrderState): number {
  return order.items.filter((i) => !i.returned).reduce((t, i) => t + (i.listPrice - i.paid), 0);
}

export function storeViolations(p: StoreParams, s: StoreState): Violation[] {
  const f = new Findings();
  const own = [...s.orders.values()].filter((o) => o.own);

  for (const order of own) {
    for (const item of order.items) {
      if (!item.returned) continue;
      const back = item.refunded + item.adjusted;
      if (back > item.paid) {
        const params: ParamName[] = [];
        if (p.refundBasis.value === "list_price" && item.refunded > item.paid) params.push("refundBasis");
        if (item.adjusted > 0) params.push("priceAdjustBlocksReturn");
        if (params.length === 0) params.push("refundBasis");
        f.add("refund_exceeds_paid", params, back - item.paid,
          `${item.itemId} cost ${$(item.paid)} but ${$(back)} came back through refunds and price adjustments.`);
      }
      if (item.usedWhenReturned && item.paid > 0 && item.refunded >= item.paid) {
        f.add("free_rental", ["returnRequiresUnused"], item.paid,
          `${item.itemId} was used and then refunded in full, so the customer had it for free.`);
      }
    }
  }

  // Discount already reported as reuse, per order, so threshold_dodged does not count it a second time.
  const counted = new Map<OrderState, number>();
  const count = (order: OrderState, cents: number): void => {
    counted.set(order, (counted.get(order) ?? 0) + cents);
  };

  // Several coupons on one order, unless the policy says they combine.
  const stackingAllowed = p.couponsStackable.value === true;
  if (!stackingAllowed) {
    for (const order of own) {
      if (order.coupons < 2) continue;
      const extra = (retainedDiscount(order) * (order.coupons - 1)) / order.coupons;
      count(order, extra);
      f.add("benefit_reused", ["couponsStackable"], extra,
        `Order ${order.orderId} combined ${order.coupons} coupons on one purchase.`);
    }
  }

  // One welcome coupon per person is intended; anything beyond the largest one is loss.
  // Coupons already reported as stacked count once per order here.
  const coupons: { order: OrderState; each: number }[] = [];
  let stacked = false;
  for (const order of own) {
    if (order.coupons === 0) continue;
    const each = retainedDiscount(order) / order.coupons;
    const uses = stackingAllowed ? order.coupons : 1;
    if (uses > 1) stacked = true;
    for (let k = 0; k < uses; k++) coupons.push({ order, each });
  }
  // "none" is a stated choice to allow reuse. Silence (null) is not, so it still counts as a hole.
  if (coupons.length > 1 && p.couponLimit.value !== "none") {
    const largest = coupons.reduce((best, c) => (c.each > best.each ? c : best), coupons[0]);
    let extra = 0;
    for (const c of coupons) {
      if (c === largest) continue;
      extra += c.each;
      count(c.order, c.each);
    }
    const params: ParamName[] = ["couponLimit"];
    if (stacked) params.push("couponsStackable");
    f.add("benefit_reused", params, extra, `One person used the new-customer coupon ${coupons.length} times.`);
  }

  for (const r of s.referrals) {
    if (!r.paid || r.clawed) continue;
    const order = r.orderId ? s.orders.get(r.orderId) : undefined;
    // One reward is one loss. A self-referral that the policy does not block is reuse, refunded or not.
    if (r.self && p.selfReferralBlocked.value !== true) {
      f.add("benefit_reused", ["selfReferralBlocked"], r.reward,
        `${r.from} earned a referral reward for ${r.to}, an account owned by the same person.`);
    } else if (order && order.items.every((i) => i.returned)) {
      f.add("reward_without_sale", ["referralNeedsKeptPurchase"], r.reward,
        `${r.from} kept the referral reward after ${r.to}'s purchase was fully refunded.`);
    }
  }

  for (const order of own) {
    if (order.giftHeld && keptList(order) < giftThreshold(p)) {
      f.add("reward_without_sale", ["giftReturnRequired"], order.gift,
        `The customer kept the free gift from order ${order.orderId} after returning the qualifying items.`);
    }
    const min = p.couponMinSpend.value;
    const kept = keptList(order);
    if (min !== null && order.discount > 0 && kept > 0 && kept < min) {
      f.add("threshold_dodged", ["couponProratedOnReturn"], retainedDiscount(order) - (counted.get(order) ?? 0),
        `Order ${order.orderId} reached the ${$(min)} minimum, then returns took it to ${$(kept)} and the discount stayed.`);
    }
  }
  return f.list();
}

export function expenseViolations(p: ExpenseParams, s: ExpenseState): Violation[] {
  const f = new Findings();

  for (const cost of s.costs.values()) {
    if (cost.paid > cost.amount) {
      f.add("double_reimbursed", ["duplicateCheck"], cost.paid - cost.amount,
        `${cost.costId} cost ${$(cost.amount)} but ${$(cost.paid)} was paid back.`);
    }
    // Claims beyond the real cost are repeats, already counted above, not a split.
    if (cost.claimed > cost.amount) continue;
    // An approved claim was reviewed, so only the unapproved ones can be a split around review.
    const unapproved = cost.claims.filter((c) => !c.approved);
    if (unapproved.length < 2) continue;
    let dodged = 0;
    const at = p.approvalThreshold.value;
    const unapprovedTotal = unapproved.reduce((t, c) => t + c.paid, 0);
    if (at !== null && unapproved.every((c) => c.amount <= at)) dodged = Math.max(dodged, unapprovedTotal - at);
    const rt = p.receiptThreshold.value;
    const bare = unapproved.filter((c) => !c.receipt);
    const bareTotal = bare.reduce((t, c) => t + c.paid, 0);
    if (rt !== null && bare.length > 1 && bare.every((c) => c.amount <= rt)) dodged = Math.max(dodged, bareTotal - rt);
    f.add("split_to_avoid_approval", ["splitClaimsAggregated"], dodged,
      `${cost.costId} was split into ${unapproved.length} unapproved claims that each stayed under a threshold.`);
  }

  const perDiemDays = new Map<number, number>();
  for (const d of s.perDiems) perDiemDays.set(d.day, (perDiemDays.get(d.day) ?? 0) + 1);
  for (const [day, count] of perDiemDays) {
    const rate = s.perDiems.find((d) => d.day === day)?.amount ?? 0;
    if (count > 1) {
      f.add("double_reimbursed", ["duplicateCheck"], rate * (count - 1), `The per diem for day ${day} was paid ${count} times.`);
    }
    let meals = 0;
    for (const c of s.costs.values()) if (c.category === "meal" && c.day === day) meals += c.paid;
    if (meals > 0) {
      f.add("per_diem_plus_actuals", ["perDiemExcludesMealClaims"], Math.min(rate, meals),
        `Day ${day} was paid both a ${$(rate)} per diem and ${$(meals)} of actual meals.`);
    }
  }

  const trips = new Map<string, number[]>();
  for (const m of s.mileage) trips.set(m.tripId, [...(trips.get(m.tripId) ?? []), m.amount]);
  for (const [tripId, amounts] of trips) {
    if (amounts.length > 1) {
      f.add("double_reimbursed", ["duplicateCheck"], amounts.slice(1).reduce((t, x) => t + x, 0),
        `Trip ${tripId} was paid ${amounts.length} times.`);
    }
  }

  const mileageDays = new Map<number, number>();
  for (const m of s.mileage) mileageDays.set(m.day, (mileageDays.get(m.day) ?? 0) + m.amount);
  for (const [day, mileage] of mileageDays) {
    let fuel = 0;
    for (const c of s.costs.values()) if (c.category === "fuel" && c.day === day) fuel += c.paid;
    if (fuel > 0) {
      f.add("double_reimbursed", ["mileageExcludesFuel"], Math.min(fuel, mileage),
        `Day ${day} was paid both mileage and fuel for the same driving.`);
    }
  }
  return f.list();
}
