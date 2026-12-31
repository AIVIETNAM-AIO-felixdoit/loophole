import { fuzz } from "@/engine/fuzz";
import { exploitId } from "@/engine/minimise";
import { isRecord } from "@/engine/params";
import { simulate } from "@/engine/simulate";
import type { Action, Exploit, Plan, PolicyModel, Violation } from "@/engine/types";

const REGRESSION_NODES = 3000;

/** One audit asks twice about the same policy object, and models are never mutated, so the search is kept. */
const searches = new WeakMap<PolicyModel, Exploit[]>();
function searchAgain(policy: PolicyModel): Exploit[] {
  const kept = searches.get(policy);
  if (kept) return kept;
  const found = fuzz(policy, { maxNodes: REGRESSION_NODES });
  searches.set(policy, found);
  return found;
}

/** The same trick with the details a customer could easily change: hand the gift back, get approval, attach a receipt. */
export function planVariants(plan: Plan): Plan[] {
  const actions: Action[] = isRecord(plan) && Array.isArray(plan.actions) ? plan.actions : [];
  const title = isRecord(plan) && typeof plan.title === "string" ? plan.title : "";
  const flips: ((a: Action) => Action)[] = [
    (a) => (a.type === "return_item" ? { ...a, returnGift: !a.returnGift } : a),
    (a) => (a.type === "submit_claim" ? { ...a, approved: true } : a),
    (a) => (a.type === "submit_claim" ? { ...a, attachReceipt: true } : a),
  ];
  // Bad entries are kept as they are, so the simulator rejects them instead of this throwing.
  const flipSafe = (flip: (a: Action) => Action) => (a: Action): Action => (isRecord(a) ? flip(a) : a);
  return flips
    .map((flip) => ({ title, actions: actions.map(flipSafe(flip)) }))
    .filter((variant) => JSON.stringify(variant.actions) !== JSON.stringify(actions));
}

export interface OpenHole { exploit: Exploit; plan: Plan; violation: Violation }

/**
 * Exploits that still work on `policy`. Replaying the recorded plan is not enough, because an unrelated
 * rule can refuse one of its steps while the hole stays open. So variants are replayed and the fuzzer
 * searches the policy again from scratch.
 */
export function stillOpen(policy: PolicyModel, exploits: readonly Exploit[]): OpenHole[] {
  if (exploits.length === 0) return [];
  const searched = new Map(searchAgain(policy).map((e) => [e.id, e]));
  const open: OpenHole[] = [];
  for (const exploit of exploits) {
    const replayed = simulate(policy, exploit.plan).violations.find((v) => v.invariant === exploit.violation.invariant);
    if (replayed) {
      open.push({ exploit, plan: exploit.plan, violation: replayed });
      continue;
    }
    const variant = planVariants(exploit.plan)
      .map((plan) => ({ plan, violation: simulate(policy, plan).violations.find((v) => exploitId(v) === exploit.id) }))
      .find((x) => x.violation !== undefined);
    if (variant?.violation) {
      open.push({ exploit, plan: variant.plan, violation: variant.violation });
      continue;
    }
    const again = searched.get(exploit.id);
    if (again) open.push({ exploit, plan: again.plan, violation: again.violation });
  }
  return open;
}

/**
 * Holes that exist on `after` but not on `before`. The fuzzer searches `after`, and a find counts as new
 * only when the same plan does not already cause the same kind of loss on `before`.
 */
export function newHoles(before: PolicyModel, after: PolicyModel): Exploit[] {
  return searchAgain(after).filter(
    (found) => !simulate(before, found.plan).violations.some((v) => v.invariant === found.violation.invariant),
  );
}
