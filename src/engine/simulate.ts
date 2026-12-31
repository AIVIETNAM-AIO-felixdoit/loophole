import { expenseViolations, storeViolations } from "@/engine/oracle";
import { isRecord, reject, validatePolicy, type Outcome } from "@/engine/params";
import { applyExpenseAction, createExpenseState, isExpenseAction } from "@/engine/simulate-expense";
import { applyStoreAction, createStoreState, isStoreAction } from "@/engine/simulate-store";
import type { Action, Ledger, Plan, PolicyModel, SimulationResult, Step } from "@/engine/types";

export const MAX_ACTIONS = 14;

const emptyLedger = (): Ledger => ({ cashOut: 0, cashIn: 0, storeCredit: 0, gifts: 0 });

/** Replays a plan against a policy. Never throws: bad input becomes rejected steps. */
export function simulate(policy: PolicyModel, plan: Plan): SimulationResult {
  const actions: unknown[] = isRecord(plan) && Array.isArray(plan.actions) ? plan.actions : [];
  try {
    if (validatePolicy(policy).length > 0) {
      return rejectAll(actions, "The policy model is invalid, so nothing was simulated.");
    }
    return run(policy, actions);
  } catch {
    return rejectAll(actions, "The simulator could not process this plan.");
  }
}

/** Net value the customer or employee came out with, counting free gifts still held. */
export function netGain(ledger: Ledger): number {
  return ledger.cashIn + ledger.storeCredit + ledger.gifts - ledger.cashOut;
}

function run(policy: PolicyModel, actions: unknown[]): SimulationResult {
  if (policy.kind === "store") {
    const params = policy.params;
    const state = createStoreState();
    const steps = runSteps(actions, state, (raw) =>
      isStoreAction(raw) ? applyStoreAction(params, state, raw) : reject("This is not a valid store action.", null));
    return { steps, ledger: { ...state.ledger }, violations: storeViolations(params, state) };
  }
  const params = policy.params;
  const state = createExpenseState();
  const steps = runSteps(actions, state, (raw) =>
    isExpenseAction(raw) ? applyExpenseAction(params, state, raw) : reject("This is not a valid expense action.", null));
  return { steps, ledger: { ...state.ledger }, violations: expenseViolations(params, state) };
}

function runSteps(actions: unknown[], state: { day: number; ledger: Ledger }, apply: (raw: unknown) => Outcome): Step[] {
  return actions.map((raw, index) => {
    const day = state.day;
    const outcome = index >= MAX_ACTIONS
      ? reject(`Plans are capped at ${MAX_ACTIONS} actions.`, null)
      : apply(raw);
    return { index, day, action: raw as Action, ...outcome, ledger: { ...state.ledger } };
  });
}

function rejectAll(actions: unknown[], reason: string): SimulationResult {
  const ledger = emptyLedger();
  const steps = actions.map((raw, index): Step => ({
    index, day: 0, action: raw as Action, ...reject(reason, null), ledger: { ...ledger },
  }));
  return { steps, ledger, violations: [] };
}
