import type { AgentName, AuditResult, Exploit, Patch, PolicyKind, PolicyModel } from "@/engine/types";

export type Phase = "compiling" | "attacking" | "patching" | "verifying" | "done" | "failed";

export type RunEventBody =
  | { type: "run_started"; kind: PolicyKind; policyText: string; attemptsPerYear: number; saved?: boolean }
  | { type: "phase"; phase: Phase; round: number }
  | { type: "agent_started"; agent: AgentName; round: number }
  | { type: "agent_finished"; agent: AgentName; round: number; ms: number; proposed: number; proven: number; note: string | null }
  | { type: "model_unavailable"; reason: string }
  | { type: "policy_compiled"; model: PolicyModel; droppedQuotes: string[] }
  | { type: "plan_rejected"; agent: AgentName; title: string; reason: string }
  | { type: "exploit_proven"; exploit: Exploit; round: number }
  | { type: "patch_proposed"; patch: Patch; attempt: number }
  /** attempt 0: no patch was needed because an earlier fix already closed this hole. */
  | { type: "patch_audited"; exploitId: string; attempt: number; audit: AuditResult }
  | { type: "patch_accepted"; patch: Patch; policyText: string; model: PolicyModel }
  | { type: "run_finished"; found: number; closed: number; openExploitIds: string[]; policyText: string; model: PolicyModel }
  | { type: "run_failed"; message: string };

export type RunEvent = RunEventBody & { runId: string; seq: number; at: string };

/** Sent as run_failed when the compiler finds nothing it can use. The page shows it as the result. */
export const NO_RULES_MESSAGE =
  "No rules could be read from this text. Paste a policy in English that covers returns, discounts, rewards or staff expenses.";
