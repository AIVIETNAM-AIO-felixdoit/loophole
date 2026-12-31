import type { InvariantId, ParamName, PolicyKind, PolicyModel } from "@/engine/types";

export const INVARIANTS: readonly InvariantId[] = [
  "refund_exceeds_paid",
  "free_rental",
  "benefit_reused",
  "reward_without_sale",
  "threshold_dodged",
  "double_reimbursed",
  "split_to_avoid_approval",
  "per_diem_plus_actuals",
];

export const STORE_INVARIANTS: readonly InvariantId[] = INVARIANTS.slice(0, 5);
export const EXPENSE_INVARIANTS: readonly InvariantId[] = INVARIANTS.slice(5);

/** Ground truth, decided from the policy wording alone. */
export interface PlantedHole {
  invariant: InvariantId;
  /** Parameters whose value or silence opens the hole. */
  params: ParamName[];
  why: string;
}

export interface EvalPolicy {
  id: string;
  business: string;
  kind: PolicyKind;
  /** Every eval policy is invented for testing and is labelled so. */
  synthetic: true;
  text: string;
  /** Hand-written correct compilation, so the engine can be measured apart from the compiler. */
  model: PolicyModel;
  /** Empty for a tight policy, which measures false alarms. */
  holes: PlantedHole[];
}

/** One invariant a system reported. `closed` is null for systems that do not patch. */
export interface Finding {
  invariant: InvariantId;
  closed: boolean | null;
}

export type SystemName = "single_prompt" | "fuzzer" | "full_system";

export interface PolicyScore {
  found: InvariantId[];
  missed: InvariantId[];
  falseAlarms: InvariantId[];
  closed: InvariantId[];
}

export interface ScoreTotals {
  policies: number;
  planted: number;
  found: number;
  missed: number;
  falseAlarms: number;
  closed: number;
  /** Tight policies on which the system reported anything at all. */
  tightWithAlarm: number;
  tightPolicies: number;
}

export type PolicyOutcome =
  | { status: "ok"; ms: number; findings: Finding[]; score: PolicyScore; note: string | null }
  | { status: "timeout" | "error"; ms: number; message: string; score: PolicyScore };

export interface SystemResult {
  system: SystemName;
  /** Present when the system could not run at all, for example without a model key. */
  skipped: string | null;
  perPolicy: Record<string, PolicyOutcome>;
  totals: ScoreTotals | null;
}

export interface EvalResults {
  date: string;
  /** The fuzzer was tuned on the development policies, so only held-out numbers measure the system. */
  policySet: "development" | "held-out";
  model: string | null;
  sampleSize: number;
  timeLimitMsPerPolicy: number;
  concurrency: number;
  note: string;
  systems: SystemResult[];
}
