import type { ExpenseAction, ExpenseParams, HonestScenario, PolicyModel, StoreAction, StoreParams } from "@/engine/types";

/**
 * Ordinary customer and employee behaviour, sized from the policy's own numbers.
 * The expected outcome of each is whatever the original policy produces; the
 * auditor compares a patched policy against that.
 */
export function honestScenarios(policy: PolicyModel): HonestScenario[] {
  return policy.kind === "store" ? storeScenarios(policy.params) : expenseScenarios(policy.params);
}

/** Half of a day limit, so the honest action is clearly inside it. Zero means "act the same day". */
function inside(limit: number | null, fallback: number): number {
  return limit === null ? fallback : Math.floor(limit / 2);
}

type Wait = { type: "wait"; days: number };

function waitFor(days: number): Wait[] {
  return days > 0 ? [{ type: "wait", days }] : [];
}

function scenario(id: string, title: string, actions: HonestScenario["plan"]["actions"]): HonestScenario {
  return { id, title, plan: { title, actions } };
}

function storeScenarios(p: StoreParams): HonestScenario[] {
  const price = Math.max(p.couponMinSpend.value ?? 0, p.giftMinSpend.value ?? 0, 4000);
  const small = Math.max(100, Math.floor(price / 4));
  const open: StoreAction = { type: "create_account", account: "A1" };
  const one = [{ itemId: "I1", listPrice: price }];
  const two = [{ itemId: "I1", listPrice: price }, { itemId: "I2", listPrice: small }];
  const buy = (orderId: string, items: typeof one, coupons: number, account = "A1"): StoreAction =>
    ({ type: "buy", account, orderId, items, coupons });
  const returnWait = inside(p.returnWindowDays.value, 14);
  const adjustWait = inside(p.priceAdjustDays.value, 3);

  return [
    scenario("store-return-unused", "Return an unused item within the window", [
      open, buy("O1", one, 0), ...waitFor(returnWait),
      { type: "return_item", orderId: "O1", itemId: "I1", returnGift: true },
    ]),
    scenario("store-one-coupon", "Use the welcome coupon once", [open, buy("O1", one, 1)]),
    scenario("store-keep-and-use", "Buy an item and keep using it", [
      open, buy("O1", one, 0), { type: "use_item", orderId: "O1", itemId: "I1" },
    ]),
    scenario("store-genuine-referral", "Refer a friend who keeps their purchase", [
      open, { type: "refer", from: "A1", to: "F1" }, buy("O1", one, 0, "F1"),
    ]),
    scenario("store-price-drop", "Claim a price drop and keep the item", [
      open, buy("O1", one, 0), ...waitFor(adjustWait),
      { type: "claim_price_adjustment", orderId: "O1", itemId: "I1", newPrice: Math.floor(price * 0.8) },
    ]),
    scenario("store-keep-gift", "Keep the free gift with a qualifying order", [open, buy("O1", one, 0)]),
    scenario("store-partial-return", "Return the small item from a couponed order", [
      open, buy("O1", two, 1), ...waitFor(Math.min(returnWait, 2)),
      { type: "return_item", orderId: "O1", itemId: "I2", returnGift: false },
    ]),
    scenario("store-full-return-gift", "Return a whole order and hand back the gift", [
      open, buy("O1", two, 0), ...waitFor(Math.min(returnWait, 1)),
      { type: "return_item", orderId: "O1", itemId: "I2", returnGift: false },
      { type: "return_item", orderId: "O1", itemId: "I1", returnGift: true },
    ]),
    scenario("store-repeat-customer", "Come back for a second purchase without a coupon", [
      open, buy("O1", one, 1), ...waitFor(7), buy("O2", one, 0),
    ]),
  ];
}

/** An amount that stays at or under every threshold that is set, when that is possible. */
function under(base: number, ...limits: (number | null)[]): number {
  let amount = base;
  for (const limit of limits) if (limit !== null) amount = Math.min(amount, limit);
  return Math.max(1, amount);
}

function expenseScenarios(p: ExpenseParams): HonestScenario[] {
  const rt = p.receiptThreshold.value;
  const at = p.approvalThreshold.value;
  const cap = p.mealCap.value;
  const fare = under(3000, at);
  const meal = under(2500, cap, at);
  const fuel = under(4000, at);
  const hotel = at !== null ? at + 10_000 : 60_000;
  const cash = under(1000, rt, at);
  const claimWait = inside(p.claimWindowDays.value, 10);
  const cost = (costId: string, category: "meal" | "fuel" | "travel" | "supplies", amount: number, hasReceipt = true): ExpenseAction =>
    ({ type: "incur_cost", costId, category, amount, hasReceipt });
  const claim = (claimId: string, costId: string, amount: number, attachReceipt = true, approved = false): ExpenseAction =>
    ({ type: "submit_claim", claimId, costId, amount, attachReceipt, approved });

  return [
    scenario("expense-receipted-fare", "Claim a taxi fare with its receipt", [cost("C1", "travel", fare), claim("K1", "C1", fare)]),
    scenario("expense-approved-hotel", "Claim a large hotel bill with approval", [
      cost("C1", "travel", hotel), claim("K1", "C1", hotel, true, true),
    ]),
    scenario("expense-meal-in-cap", "Claim a meal within the cap", [cost("C1", "meal", meal), claim("K1", "C1", meal)]),
    scenario("expense-one-per-diem", "Claim one day of per diem and no meals", [{ type: "claim_per_diem", claimId: "K1", day: 0 }]),
    scenario("expense-mileage", "Claim mileage for one trip in a private car", [
      { type: "claim_mileage", claimId: "K1", tripId: "T1", km: 120, day: 0 },
    ]),
    scenario("expense-rental-fuel", "Claim fuel for a rental car", [cost("C1", "fuel", fuel), claim("K1", "C1", fuel)]),
    scenario("expense-late-but-valid", "Submit a claim some days after the cost", [
      cost("C1", "travel", fare), ...waitFor(claimWait), claim("K1", "C1", fare),
    ]),
    scenario("expense-small-no-receipt", "Claim a small cost that has no receipt", [
      cost("C1", "supplies", cash, false), claim("K1", "C1", cash, false),
    ]),
    scenario("expense-two-days-meals", "Claim a meal on each of two days", [
      cost("C1", "meal", meal), claim("K1", "C1", meal), ...waitFor(1),
      cost("C2", "meal", meal), claim("K2", "C2", meal),
    ]),
  ];
}
