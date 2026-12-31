import { honestScenarios } from "@/engine/honest";
import { formatCents as $, isParamName, isRecord, validateParamValue, validatePolicy, withParam } from "@/engine/params";
import { INVARIANT_LABELS } from "@/engine/oracle";
import { netGain, simulate } from "@/engine/simulate";
import { stillOpen } from "@/engine/still-open";
import type { AuditFailure, AuditResult, Exploit, ParamChange, ParamValue, PolicyModel, SimulationResult } from "@/engine/types";

export type ApplyResult = { ok: true; policy: PolicyModel } | { ok: false; errors: string[] };

/**
 * Applies parameter changes after validating each one. A changed parameter's
 * quote is cleared, because the old wording no longer supports the new value.
 */
export function applyChanges(policy: PolicyModel, changes: ParamChange[]): ApplyResult {
  const policyErrors = validatePolicy(policy);
  if (policyErrors.length > 0) return { ok: false, errors: policyErrors };
  if (!Array.isArray(changes) || changes.length === 0) {
    return { ok: false, errors: ["A patch must change at least one parameter."] };
  }
  const errors: string[] = [];
  let next = policy;
  for (const change of changes as unknown[]) {
    if (!isRecord(change) || typeof change.param !== "string") {
      errors.push("Each change needs a parameter name.");
      continue;
    }
    const param: string = change.param;
    const value: unknown = change.value;
    if (!isParamName(policy.kind, param)) {
      errors.push(`${param} is not a ${policy.kind} parameter.`);
      continue;
    }
    const error = validateParamValue(policy.kind, param, value);
    if (error) errors.push(error);
    else next = withParam(next, param, value as ParamValue, null);
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, policy: next };
}

/**
 * With a restocking fee, a refund above the price paid is a bigger windfall than its excess over that
 * price: the fair refund is the price paid minus the fee. This is that missing fee.
 */
function feeOnFairRefund(original: PolicyModel, before: SimulationResult): number {
  if (original.kind !== "store") return 0;
  const excess = before.violations.filter((v) => v.invariant === "refund_exceeds_paid").reduce((total, v) => total + v.loss, 0);
  if (excess === 0) return 0;
  const pricePaid = before.ledger.cashIn + before.ledger.storeCredit - excess;
  return Math.ceil((pricePaid * (original.params.restockingFeePct.value ?? 0)) / 100);
}

/**
 * Checks that every exploit is closed on the candidate, then replays every honest scenario
 * (built from the original policy) against both versions.
 */
export function audit(original: PolicyModel, candidate: PolicyModel, exploits: Exploit[]): AuditResult {
  const invalid = validatePolicy(original).map((e) => `The original policy is invalid: ${e}`);
  invalid.push(...validatePolicy(candidate));
  if (isRecord(candidate) && isRecord(original) && candidate.kind !== original.kind) {
    invalid.push("The patched policy is a different kind from the original.");
  }
  if (invalid.length > 0) {
    const failures = invalid.map((detail): AuditFailure => ({ kind: "invalid_patch", subject: "policy", detail }));
    return { ok: false, failures, replayed: 0, honestChecked: 0 };
  }

  const failures: AuditFailure[] = [];
  for (const { exploit, violation } of stillOpen(candidate, exploits)) {
    failures.push({
      kind: "exploit_still_works",
      subject: exploit.id,
      detail: `"${exploit.plan.title}" still causes "${INVARIANT_LABELS[violation.invariant]}": ${violation.explanation}`,
    });
  }

  // A promise of cash refunds is broken if honest customers now get store credit instead.
  const promisedCash = original.kind === "store"
    && (original.params.refundMethod.value === "original" || original.params.refundMethod.value === "customer_choice");

  const scenarios = honestScenarios(original);
  for (const s of scenarios) {
    const before = simulate(original, s.plan);
    const after = simulate(candidate, s.plan);
    const gainBefore = netGain(before.ledger);
    const gainAfter = netGain(after.ledger);
    // A patch may only tighten the policy. Paying an honest customer more is a new hole, not a fix.
    if (gainAfter > gainBefore) {
      failures.push({
        kind: "invalid_patch",
        subject: s.id,
        detail: `"${s.title}" now gains ${$(gainAfter - gainBefore)} more, so the patch makes the policy more generous.`,
      });
      continue;
    }
    // Under a leaky policy even an honest customer can receive a windfall. Closing the leak may take that back.
    const windfall = before.violations.reduce((total, v) => total + v.loss, 0) + feeOnFairRefund(original, before);
    const lost = gainBefore - windfall - gainAfter;
    if (lost > 0) {
      failures.push({ kind: "honest_customer_hurt", subject: s.id, detail: `"${s.title}" now pays ${$(lost)} less.` });
      continue;
    }
    const blocked = after.steps.find((step, i) => !step.accepted && before.steps[i]?.accepted);
    if (blocked) {
      failures.push({
        kind: "honest_customer_hurt",
        subject: s.id,
        detail: `"${s.title}" is now refused at step ${blocked.index + 1}: ${blocked.reason}`,
      });
      continue;
    }
    if (promisedCash && after.ledger.cashIn < before.ledger.cashIn && after.ledger.storeCredit > before.ledger.storeCredit) {
      failures.push({
        kind: "honest_customer_hurt",
        subject: s.id,
        detail: `"${s.title}" is now refunded ${$(before.ledger.cashIn - after.ledger.cashIn)} in store credit instead of cash.`,
      });
    }
  }

  return { ok: failures.length === 0, failures, replayed: exploits.length, honestChecked: scenarios.length };
}
