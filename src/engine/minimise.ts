import { isRecord } from "@/engine/params";
import { MAX_ACTIONS, simulate } from "@/engine/simulate";
import type { Action, Exploit, InvariantId, Plan, PolicyModel, Violation } from "@/engine/types";

/** An exploit id: invariant, a colon, then the sorted deciding parameters joined by "+". */
export type ExploitId = `${InvariantId}:${string}`;

/** Stable id: invariant plus sorted deciding parameters. */
export function exploitId(violation: Pick<Violation, "invariant" | "params">): ExploitId {
  return `${violation.invariant}:${[...violation.params].sort().join("+")}`;
}

/**
 * Greedily drops actions while the target violation still happens. The target is an exploit id,
 * or an invariant, in which case the first violation with that invariant is kept. Returns the
 * plan unchanged (capped at MAX_ACTIONS) if the target never fires. Never throws on bad input.
 */
export function minimise(policy: PolicyModel, plan: Plan, target: ExploitId | InvariantId): Plan {
  const title = isRecord(plan) && typeof plan.title === "string" ? plan.title : "";
  const actions: Action[] = isRecord(plan) && Array.isArray(plan.actions) ? plan.actions.slice(0, MAX_ACTIONS) : [];
  const byId = target.includes(":");
  const first = simulate(policy, { title, actions }).violations
    .find((v) => (byId ? exploitId(v) === target : v.invariant === target));
  if (!first) return { title, actions };
  const id = exploitId(first);
  const holds = (candidate: Action[]): boolean =>
    simulate(policy, { title, actions: candidate }).violations.some((v) => exploitId(v) === id);

  let current = actions;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = current.length - 1; i >= 0; i--) {
      const candidate = [...current.slice(0, i), ...current.slice(i + 1)];
      if (holds(candidate)) {
        current = candidate;
        changed = true;
      }
    }
  }
  return { title, actions: current };
}

/** Keeps the first exploit for each id, in input order. */
export function dedupeExploits(exploits: Exploit[]): Exploit[] {
  const seen = new Set<string>();
  return exploits.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
}
