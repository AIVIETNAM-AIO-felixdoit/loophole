import { exploitId, minimise } from "@/engine/minimise";
import { INVARIANT_LABELS } from "@/engine/oracle";
import { MAX_ACTIONS, simulate } from "@/engine/simulate";
import type {
  Action,
  ExpenseAction,
  ExpenseParams,
  Exploit,
  Plan,
  PolicyModel,
  SimulationResult,
  StoreAction,
  StoreParams,
} from "@/engine/types";

export interface FuzzBudget {
  /** Plans simulated before the search stops. */
  maxNodes: number;
  beamWidth?: number;
}

export const DEFAULT_FUZZ_BUDGET: FuzzBudget = { maxNodes: 3000, beamWidth: 24 };

const MAX_DEPTH = 12;

interface Node { actions: Action[]; score: number }

/**
 * Deterministic beam search over a small set of concrete actions derived from
 * the policy's own numbers. Returns one minimised, proven exploit per id.
 */
export function fuzz(policy: PolicyModel, budget: FuzzBudget = DEFAULT_FUZZ_BUDGET): Exploit[] {
  const maxNodes = Math.max(0, Math.floor(budget.maxNodes));
  const width = Math.max(1, Math.floor(budget.beamWidth ?? DEFAULT_FUZZ_BUDGET.beamWidth ?? 24));
  const found = new Map<string, Exploit>();
  // Tricks that need a second account pay off late, so they get a search of their own.
  const one: Action = { type: "create_account", account: "A1" };
  const seeds: Action[][] = policy.kind === "store" ? [[one], [one, { type: "create_account", account: "A2" }]] : [[]];
  for (const seed of seeds) search(policy, seed, Math.floor(maxNodes / seeds.length), width, found);
  return [...found.values()];
}

function search(policy: PolicyModel, seed: Action[], maxNodes: number, width: number, found: Map<string, Exploit>): void {
  let beam: Node[] = [{ actions: seed, score: 0 }];
  let nodes = 0;

  for (let depth = seed.length; depth < Math.min(MAX_DEPTH, MAX_ACTIONS) && beam.length > 0; depth++) {
    const children: Node[] = [];
    for (const node of beam) {
      for (const move of moves(policy, node.actions)) {
        if (nodes >= maxNodes) break;
        nodes++;
        const actions = [...node.actions, move];
        const result = simulate(policy, { title: "fuzz", actions });
        if (!result.steps[result.steps.length - 1]?.accepted) continue;
        record(policy, actions, result, found);
        children.push({ actions, score: score(result) });
      }
    }
    // Array.prototype.sort is stable, so ties keep generation order and the search stays deterministic.
    children.sort((a, b) => b.score - a.score);
    beam = diverse(children, width);
    if (nodes >= maxNodes) break;
  }
}

/**
 * Half the beam goes to the best nodes, half to the best node of each different action sequence.
 * Without this the search follows the most profitable trick and never tries quieter ones.
 */
function diverse(sorted: Node[], width: number): Node[] {
  const best = sorted.slice(0, Math.ceil(width / 2));
  const kept = new Set(best);
  const shapes = new Set(best.map(shape));
  for (const node of sorted) {
    if (kept.size >= width) break;
    const s = shape(node);
    if (shapes.has(s)) continue;
    shapes.add(s);
    kept.add(node);
  }
  return [...kept];
}

function shape(node: Node): string {
  return node.actions.map((a) => a.type).join(">");
}

function score(r: SimulationResult): number {
  const loss = r.violations.reduce((t, v) => t + v.loss, 0);
  return loss * 4 + r.ledger.cashIn + r.ledger.storeCredit;
}

function record(policy: PolicyModel, actions: Action[], result: SimulationResult, found: Map<string, Exploit>): void {
  for (const v of result.violations) {
    const id = exploitId(v);
    if (found.has(id)) continue;
    const title = `Fuzzer: ${INVARIANT_LABELS[v.invariant]}`;
    const plan: Plan = minimise(policy, { title, actions }, id);
    const replay = simulate(policy, plan);
    const violation = replay.violations.find((x) => exploitId(x) === id);
    if (!violation) continue;
    found.set(id, { id, plan, violation, steps: replay.steps, foundBy: "fuzzer" });
  }
}

function moves(policy: PolicyModel, actions: Action[]): Action[] {
  return policy.kind === "store" ? storeMoves(policy.params, actions) : expenseMoves(policy.params, actions);
}

/** A price that clears every minimum spend in the policy. */
function qualifyingPrice(p: StoreParams): number {
  return Math.max(p.couponMinSpend.value ?? 0, p.giftMinSpend.value ?? 0, 5000);
}

function storeMoves(p: StoreParams, actions: Action[]): StoreAction[] {
  const own: string[] = [];
  const referred: string[] = [];
  const orders: { orderId: string; account: string; items: { itemId: string; listPrice: number }[] }[] = [];
  const used = new Set<string>();
  for (const a of actions) {
    if (a.type === "create_account") own.push(a.account);
    else if (a.type === "refer") referred.push(a.to);
    else if (a.type === "buy") orders.push({ orderId: a.orderId, account: a.account, items: a.items });
    else if (a.type === "use_item") used.add(`${a.orderId}/${a.itemId}`);
  }
  const out: StoreAction[] = [];
  if (own.length < 3) out.push({ type: "create_account", account: `A${own.length + 1}` });

  const price = qualifyingPrice(p);
  // Two items that clear the minimum together, while the larger alone does not.
  const pair = [
    { itemId: "I1", listPrice: Math.ceil(price * 0.7) },
    { itemId: "I2", listPrice: Math.ceil(price * 0.4) },
  ];
  const baskets = [[{ itemId: "I1", listPrice: price }], pair];
  const couponCounts = p.couponPct.value ? [0, 1, 2] : [0];
  const buyers = [...own, ...referred.filter((r) => !own.includes(r))];
  if (orders.length < 3) {
    const orderId = `O${orders.length + 1}`;
    for (const account of buyers) {
      for (const items of baskets) {
        for (const coupons of couponCounts) out.push({ type: "buy", account, orderId, items, coupons });
      }
    }
  }

  const gift = (p.giftWithPurchaseValue.value ?? 0) > 0;
  for (const order of orders.slice(-2)) {
    for (const item of order.items) {
      const key = `${order.orderId}/${item.itemId}`;
      if (!used.has(key)) out.push({ type: "use_item", orderId: order.orderId, itemId: item.itemId });
      out.push({ type: "return_item", orderId: order.orderId, itemId: item.itemId, returnGift: false });
      if (gift) out.push({ type: "return_item", orderId: order.orderId, itemId: item.itemId, returnGift: true });
      if (p.priceAdjustDays.value) {
        const newPrice = Math.floor(item.listPrice / 2);
        out.push({ type: "claim_price_adjustment", orderId: order.orderId, itemId: item.itemId, newPrice });
      }
    }
  }

  if (p.referralReward.value && own.length > 0) {
    for (const to of [...own.slice(1), "F1"]) {
      if (!referred.includes(to)) out.push({ type: "refer", from: own[0], to });
    }
  }
  out.push({ type: "wait", days: 1 });
  return out;
}

function expenseMoves(p: ExpenseParams, actions: Action[]): ExpenseAction[] {
  const costs: { costId: string; amount: number }[] = [];
  let day = 0;
  let waits = 0;
  for (const a of actions) {
    if (a.type === "incur_cost") costs.push({ costId: a.costId, amount: a.amount });
    else if (a.type === "wait") {
      day += a.days;
      waits++;
    }
  }
  const claimId = `K${actions.length + 1}`;
  const out: ExpenseAction[] = [];

  if (costs.length < 4) {
    const costId = `C${costs.length + 1}`;
    const cap = p.mealCap.value;
    const meal = cap !== null && cap > 0 ? Math.min(cap, 4000) : 4000;
    const at = p.approvalThreshold.value;
    const rt = p.receiptThreshold.value;
    // Large enough to need approval, small enough that half of it does not.
    const travel = at !== null && at > 1 ? Math.floor(at * 1.5) : 30000;
    out.push({ type: "incur_cost", costId, category: "meal", amount: meal, hasReceipt: true });
    out.push({ type: "incur_cost", costId, category: "travel", amount: travel, hasReceipt: true });
    out.push({ type: "incur_cost", costId, category: "fuel", amount: 3000, hasReceipt: true });
    if (rt !== null && rt > 1) {
      out.push({ type: "incur_cost", costId, category: "supplies", amount: Math.floor(rt * 1.5), hasReceipt: false });
    }
  }
  const approvalOver = p.approvalThreshold.value;
  for (const c of costs) {
    // Ask for approval only when the policy demands it, so split claims still show up as unapproved.
    const approved = approvalOver !== null && c.amount > approvalOver;
    out.push({ type: "submit_claim", claimId, costId: c.costId, amount: c.amount, attachReceipt: true, approved });
    if (approved) out.push({ type: "submit_claim", claimId, costId: c.costId, amount: c.amount, attachReceipt: true, approved: false });
    const half = Math.floor(c.amount / 2);
    if (half > 0) out.push({ type: "submit_claim", claimId, costId: c.costId, amount: half, attachReceipt: true, approved: false });
  }
  if (p.perDiem.value) out.push({ type: "claim_per_diem", claimId, day });
  if (p.mileageRate.value) out.push({ type: "claim_mileage", claimId, tripId: "T1", km: 100, day });
  if (waits < 3) out.push({ type: "wait", days: 1 });
  return out;
}
