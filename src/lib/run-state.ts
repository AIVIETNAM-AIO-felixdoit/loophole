import type {
  AgentName,
  AuditFailure,
  Exploit,
  Param,
  ParamName,
  ParamValue,
  Patch,
  PolicyKind,
  PolicyModel,
} from "@/engine/types";
import type { Phase, RunEvent } from "@/orchestrator/events";

export type RunStatus = "idle" | "running" | "done" | "failed";
export type ExploitState = "open" | "patching" | "closed";

export interface RejectedIdea {
  /** Plan title as the agent wrote it. For a failed fix, the title of the loophole it was fixing. */
  title: string;
  reason: string;
  /** Set when this is a fix that failed the replay: which try it was. */
  fixTry?: number;
}

/** What one Auditor replay covered. */
export interface AuditChecks {
  replayed: number;
  honest: number;
  passed: boolean;
}

export interface AgentActivity {
  key: string;
  agent: AgentName;
  round: number;
  running: boolean;
  ms: number | null;
  proposed: number | null;
  proven: number | null;
  note: string | null;
  rejected: RejectedIdea[];
  /** Auditor only: the replay result, filled in when the audit arrives. */
  checks: AuditChecks | null;
}

export interface ExploitView {
  exploit: Exploit;
  round: number;
  /** Verbatim policy text the hole is punched through. Null when the policy is silent. */
  clause: string | null;
  /** Policy model in force when the exploit was proven, used to quote the deciding clause. */
  model: PolicyModel | null;
  state: ExploitState;
  attempts: number;
  lastFailure: string | null;
  patch: Patch | null;
}

export interface RunView {
  runId: string | null;
  lastSeq: number;
  status: RunStatus;
  phase: Phase | null;
  round: number;
  kind: PolicyKind | null;
  originalText: string;
  currentText: string;
  attemptsPerYear: number;
  /** A link to this run will keep working. */
  saved: boolean;
  model: PolicyModel | null;
  originalModel: PolicyModel | null;
  droppedQuotes: string[];
  modelUnavailable: string | null;
  activity: AgentActivity[];
  exploits: ExploitView[];
  /** Accepted patches in the order they were accepted. */
  patches: Patch[];
  found: number | null;
  closed: number | null;
  error: string | null;
}

export const initialRunView: RunView = {
  runId: null,
  lastSeq: -1,
  status: "idle",
  phase: null,
  round: 0,
  kind: null,
  originalText: "",
  currentText: "",
  attemptsPerYear: 0,
  saved: false,
  model: null,
  originalModel: null,
  droppedQuotes: [],
  modelUnavailable: null,
  activity: [],
  exploits: [],
  patches: [],
  found: null,
  closed: null,
  error: null,
};

const EVENT_TYPES: Record<RunEvent["type"], true> = {
  run_started: true,
  phase: true,
  agent_started: true,
  agent_finished: true,
  model_unavailable: true,
  policy_compiled: true,
  plan_rejected: true,
  exploit_proven: true,
  patch_proposed: true,
  patch_audited: true,
  patch_accepted: true,
  run_finished: true,
  run_failed: true,
};

/** Shallow check of the envelope. Payloads come from our own server. */
export function isRunEvent(value: unknown): value is RunEvent {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.type === "string" &&
    Object.prototype.hasOwnProperty.call(EVENT_TYPES, v.type) &&
    typeof v.seq === "number" &&
    typeof v.runId === "string"
  );
}

/** Accepts either a bare event array or an object with an `events` array. */
export function extractEvents(payload: unknown): RunEvent[] {
  let list: unknown = payload;
  if (!Array.isArray(list) && typeof list === "object" && list !== null) {
    list = (list as Record<string, unknown>).events;
  }
  return Array.isArray(list) ? list.filter(isRunEvent) : [];
}

export function paramOf(model: PolicyModel | null, name: ParamName): Param<ParamValue> | null {
  if (!model) return null;
  const params: Partial<Record<ParamName, Param<ParamValue>>> = model.params;
  return params[name] ?? null;
}

export function clauseFor(model: PolicyModel | null, names: ParamName[]): string | null {
  for (const name of names) {
    const quote = paramOf(model, name)?.quote;
    if (quote) return quote;
  }
  return null;
}

function lastIndex<T>(items: T[], test: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (test(items[i])) return i;
  }
  return -1;
}

function replaceAt<T>(items: T[], index: number, item: T): T[] {
  return items.map((existing, i) => (i === index ? item : existing));
}

function updateExploit(
  exploits: ExploitView[],
  id: string,
  update: (e: ExploitView) => ExploitView,
): ExploitView[] {
  return exploits.map((e) => (e.exploit.id === id ? update(e) : e));
}

function reopenPatching(exploits: ExploitView[]): ExploitView[] {
  return exploits.map((e): ExploitView => (e.state === "patching" ? { ...e, state: "open" } : e));
}

function addRejected(
  activity: AgentActivity[],
  agent: AgentName,
  round: number,
  key: string,
  idea: RejectedIdea,
): AgentActivity[] {
  const index = lastIndex(activity, (a) => a.agent === agent);
  if (index === -1) {
    return [
      ...activity,
      { key, agent, round, running: false, ms: null, proposed: null, proven: null, note: null, rejected: [idea], checks: null },
    ];
  }
  const entry = activity[index];
  return replaceAt(activity, index, { ...entry, rejected: [...entry.rejected, idea] });
}

export function summariseFailures(failures: AuditFailure[]): string {
  if (failures.length === 0) return "The fix did not pass the replay.";
  return failures.map((f) => f.detail).join(" ");
}

export function applyEvent(state: RunView, event: RunEvent): RunView {
  if (event.type === "run_started") {
    if (state.runId === event.runId && event.seq <= state.lastSeq) return state;
    return {
      ...initialRunView,
      runId: event.runId,
      lastSeq: event.seq,
      status: "running",
      kind: event.kind,
      originalText: event.policyText,
      currentText: event.policyText,
      attemptsPerYear: event.attemptsPerYear,
      saved: event.saved ?? true,
    };
  }
  if (state.runId !== null && (state.runId !== event.runId || event.seq <= state.lastSeq)) {
    return state;
  }
  const next: RunView = { ...state, runId: event.runId, lastSeq: event.seq };
  const key = `${event.type}-${event.seq}`;

  switch (event.type) {
    case "phase": {
      const moveOn = event.phase === "attacking" || event.phase === "done" || event.phase === "failed";
      return {
        ...next,
        phase: event.phase,
        round: event.round,
        exploits: moveOn ? reopenPatching(next.exploits) : next.exploits,
      };
    }
    case "agent_started":
      return {
        ...next,
        activity: [
          ...next.activity,
          { key, agent: event.agent, round: event.round, running: true, ms: null, proposed: null, proven: null, note: null, rejected: [], checks: null },
        ],
      };
    case "agent_finished": {
      const finished = { running: false, ms: event.ms, proposed: event.proposed, proven: event.proven, note: event.note };
      const index = lastIndex(next.activity, (a) => a.agent === event.agent && a.round === event.round && a.running);
      if (index === -1) {
        return {
          ...next,
          activity: [...next.activity, { key, agent: event.agent, round: event.round, rejected: [], checks: null, ...finished }],
        };
      }
      return { ...next, activity: replaceAt(next.activity, index, { ...next.activity[index], ...finished }) };
    }
    case "model_unavailable":
      return { ...next, modelUnavailable: event.reason };
    case "policy_compiled":
      return {
        ...next,
        model: event.model,
        originalModel: next.originalModel ?? event.model,
        droppedQuotes: event.droppedQuotes,
      };
    case "plan_rejected":
      return {
        ...next,
        activity: addRejected(next.activity, event.agent, next.round, key, { title: event.title, reason: event.reason }),
      };
    case "exploit_proven": {
      const view: ExploitView = {
        exploit: event.exploit,
        round: event.round,
        clause: clauseFor(next.model, event.exploit.violation.params),
        model: next.model,
        state: "open",
        attempts: 0,
        lastFailure: null,
        patch: null,
      };
      // A hole that works again after a fix is proven a second time and goes back to open.
      if (next.exploits.some((e) => e.exploit.id === event.exploit.id)) {
        return { ...next, exploits: updateExploit(next.exploits, event.exploit.id, () => view) };
      }
      return { ...next, exploits: [...next.exploits, view] };
    }
    case "patch_proposed":
      return {
        ...next,
        exploits: updateExploit(next.exploits, event.patch.exploitId, (e) => ({
          ...e,
          state: e.state === "closed" ? e.state : "patching",
          attempts: Math.max(e.attempts, event.attempt),
        })),
      };
    case "patch_audited": {
      const { audit } = event;
      // Attempt 0 is a quick replay with no Auditor event of its own, so there is no entry to fill in.
      const auditIndex =
        event.attempt === 0 ? -1 : lastIndex(next.activity, (a) => a.agent === "auditor" && a.checks === null);
      const activity =
        auditIndex === -1
          ? next.activity
          : replaceAt(next.activity, auditIndex, {
              ...next.activity[auditIndex],
              checks: { replayed: audit.replayed, honest: audit.honestChecked, passed: audit.ok },
            });
      if (audit.ok) {
        // Attempt 0 means an earlier fix already closed this hole, so no patch_accepted follows.
        return {
          ...next,
          activity,
          exploits: updateExploit(next.exploits, event.exploitId, (e) => ({
            ...e,
            lastFailure: null,
            state: event.attempt === 0 ? "closed" : e.state,
          })),
        };
      }
      const reason = summariseFailures(audit.failures);
      const target = next.exploits.find((e) => e.exploit.id === event.exploitId);
      const idea: RejectedIdea = { title: target?.exploit.plan.title ?? event.exploitId, reason, fixTry: event.attempt };
      return {
        ...next,
        exploits: updateExploit(next.exploits, event.exploitId, (e) => ({ ...e, lastFailure: reason })),
        activity: addRejected(activity, "patcher", next.round, key, idea),
      };
    }
    case "patch_accepted":
      return {
        ...next,
        currentText: event.policyText,
        model: event.model,
        patches: [...next.patches.filter((p) => p.exploitId !== event.patch.exploitId), event.patch],
        exploits: updateExploit(next.exploits, event.patch.exploitId, (e) => ({
          ...e,
          state: "closed",
          patch: event.patch,
          lastFailure: null,
        })),
      };
    case "run_finished": {
      const open = new Set(event.openExploitIds);
      return {
        ...next,
        status: "done",
        phase: "done",
        found: event.found,
        closed: event.closed,
        currentText: event.policyText,
        model: event.model,
        exploits: next.exploits.map(
          (e): ExploitView => (open.has(e.exploit.id) || e.state === "patching" ? { ...e, state: "open" } : e),
        ),
      };
    }
    case "run_failed":
      return {
        ...next,
        status: "failed",
        phase: "failed",
        error: event.message,
        exploits: reopenPatching(next.exploits),
      };
    default:
      return next;
  }
}

export function reduceEvents(events: RunEvent[]): RunView {
  return [...events].sort((a, b) => a.seq - b.seq).reduce(applyEvent, initialRunView);
}

export function openLossPerAttempt(view: RunView): number {
  return view.exploits.reduce((sum, e) => (e.state === "closed" ? sum : sum + e.exploit.violation.loss), 0);
}

export function annualLoss(view: RunView, attemptsPerYear: number): number {
  const attempts = Number.isFinite(attemptsPerYear) ? Math.max(0, Math.round(attemptsPerYear)) : 0;
  return openLossPerAttempt(view) * attempts;
}

/** Yearly loss on the original policy: every proven loophole counted, open or closed. */
export function annualLossBeforeFixes(view: RunView, attemptsPerYear: number): number {
  const attempts = Number.isFinite(attemptsPerYear) ? Math.max(0, Math.round(attemptsPerYear)) : 0;
  return view.exploits.reduce((sum, e) => sum + e.exploit.violation.loss, 0) * attempts;
}

export function countExploits(view: RunView): { found: number; open: number; closed: number } {
  const closed = view.exploits.filter((e) => e.state === "closed").length;
  return { found: view.exploits.length, open: view.exploits.length - closed, closed };
}
