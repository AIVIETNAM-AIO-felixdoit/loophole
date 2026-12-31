import { fuzz, stillOpen } from "@/engine";
import type { AgentName, AuditFailure, AuditResult, Exploit, Patch, Plan, PolicyKind, PolicyModel } from "@/engine/types";
import { ATTACKERS, MAX_REJECTED_IDEAS, proposePlans, provePlans, type RejectedIdea } from "@/orchestrator/agents/attackers";
import { compileWithModel } from "@/orchestrator/agents/compiler";
import { proposePatch, readBack, verifyPatch, workingTemplate } from "@/orchestrator/agents/patcher";
import { NO_RULES_MESSAGE, type Phase, type RunEvent, type RunEventBody } from "@/orchestrator/events";
import { compileWithKeywords } from "@/orchestrator/fallback-compiler";
import { templatePatch } from "@/orchestrator/fallback-patcher";
import { isTerminal, PhaseMachine } from "@/orchestrator/machine";
import {
  errorMessage,
  getParam,
  MAX_POLICY_CHARS,
  paramNamesFor,
  publicReason,
  type CompileResult,
  type LlmRole,
  type ModelClient,
} from "@/orchestrator/schemas";

export const RUN_LIMITS = {
  budgetMs: 240_000,
  maxRounds: 3,
  triesPerHole: 3,
  maxPatchedExploits: 8,
  breakerThreshold: 3,
  fuzzMaxNodes: 4000,
  maxPlansPerAgent: 30,
  /** Patch drafts in flight at once. */
  maxParallelDrafts: 5,
} as const;

/** Sent to the client for any unexpected error. Details go to the server log only. */
export const RUN_FAILED_MESSAGE = "The run stopped because of an internal error.";
export const NO_MODEL_REASON = "No model is configured. Running without a model.";

export interface RunDeps {
  /** Null runs without a model: keyword compiler, fuzzer and template patches. */
  model: ModelClient | null;
  /** Shown to the client when `model` is null. */
  noModelReason?: string;
  now?: () => number;
  budgetMs?: number;
  fuzzMaxNodes?: number;
  /** Server-side log for error details. */
  log?: (message: string) => void;
}

export interface RunInput {
  runId: string;
  kind: PolicyKind;
  policyText: string;
  attemptsPerYear: number;
  /** False when nothing keeps this run, so the page must not offer a link to it. */
  saved?: boolean;
  deps: RunDeps;
  signal?: AbortSignal;
}

/** Rejects as soon as `signal` aborts, even if `promise` ignores the signal. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e: unknown) => { signal.removeEventListener("abort", onAbort); reject(e); },
    );
  });
}

/** Lets I/O, timers and other requests run between long synchronous searches. */
const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Runs at most `max` tasks at once. A finished task hands its slot straight to the next waiter. */
export function createGate(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function gate<T>(task: () => Promise<T>): Promise<T> {
    if (active < max) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

interface Draft {
  patch: Patch | null;
  /** The new clause as an independent reader understood it. */
  reading?: PolicyModel | null;
  note: string | null;
  ms: number;
  /** Set instead of `patch` when a hand-written fix was chosen. */
  template?: Patch;
}

interface PendingDraft {
  promise: Promise<Draft>;
  launched: number;
}

const ALREADY_CLOSED: AuditResult = { ok: true, failures: [], replayed: 1, honestChecked: 0 };

export async function* runPipeline(input: RunInput): AsyncGenerator<RunEvent, void, undefined> {
  const { runId, kind, attemptsPerYear, deps } = input;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((message: string) => console.error(message));
  const policyText = input.policyText.slice(0, MAX_POLICY_CHARS);
  const budget = AbortSignal.timeout(deps.budgetMs ?? RUN_LIMITS.budgetMs);
  const callSignal = input.signal ? AbortSignal.any([budget, input.signal]) : budget;
  const clientGone = () => input.signal?.aborted === true;
  const outOfTime = () => budget.aborted;

  let seq = 0;
  let round = 0;
  const machine = new PhaseMachine("compiling");
  const ev = (body: RunEventBody): RunEvent => ({ ...body, runId, seq: seq++, at: new Date(now()).toISOString() });
  const goto = (to: Phase): RunEvent => {
    machine.transition(to);
    return ev({ type: "phase", phase: to, round });
  };
  const logError = (where: string, err: unknown) => log(`run ${runId} ${where}: ${errorMessage(err)}`);

  // Circuit breaker: after N failures in a row the rest of the run is model-free.
  let modelOn = deps.model !== null;
  let failuresInRow = 0;
  const pending: RunEventBody[] = [];
  function* drain(): Generator<RunEvent> {
    for (const body of pending.splice(0)) yield ev(body);
  }
  async function callModel<T>(fn: (client: ModelClient, signal: AbortSignal) => Promise<T>): Promise<T | null> {
    const client = deps.model;
    if (!modelOn || !client) return null;
    try {
      const value = await abortable(fn(client, callSignal), callSignal);
      failuresInRow = 0;
      return value;
    } catch (err) {
      if (!callSignal.aborted && ++failuresInRow >= RUN_LIMITS.breakerThreshold && modelOn) {
        modelOn = false;
        pending.push({
          type: "model_unavailable",
          reason: `The model failed ${failuresInRow} times in a row (${publicReason(err)}). Running without a model.`,
        });
      }
      throw err;
    }
  }

  try {
    yield ev({ type: "run_started", kind, policyText, attemptsPerYear, saved: input.saved ?? false });
    if (!deps.model) yield ev({ type: "model_unavailable", reason: deps.noModelReason ?? NO_MODEL_REASON });
    yield ev({ type: "phase", phase: "compiling", round });

    // ---- compile ----
    yield ev({ type: "agent_started", agent: "compiler", round });
    const compileStart = now();
    let compiled: CompileResult | null = null;
    let compileNote: string | null = null;
    try {
      compiled = await callModel((c, s) => compileWithModel(c, kind, policyText, s));
    } catch (err) {
      logError("compiler", err);
      compileNote = `Model output was unusable (${publicReason(err)}); used the keyword compiler.`;
    }
    if (clientGone()) return;
    yield* drain();
    if (!compiled) {
      compiled = compileWithKeywords(kind, policyText);
      compileNote ??= "Keyword compiler (no model).";
    }
    let policy = compiled.model;
    const original = policy;
    let text = policyText;
    const setParams = paramNamesFor(kind).filter((n) => (getParam(policy, n)?.value ?? null) !== null).length;
    yield ev({ type: "agent_finished", agent: "compiler", round, ms: now() - compileStart, proposed: setParams, proven: 0, note: compileNote });
    yield ev({ type: "policy_compiled", model: policy, droppedQuotes: compiled.droppedQuotes });
    if (setParams === 0) {
      // Silence everywhere would make every trick "work", so text without readable rules is refused, not attacked.
      yield goto("failed");
      yield ev({ type: "run_failed", message: NO_RULES_MESSAGE });
      return;
    }

    const exploits: Exploit[] = [];
    const known = new Set<string>();
    const closed = new Set<string>();
    const reopened = new Set<string>();
    const tries = new Map<string, number>();
    const rejectedIdeas: RejectedIdea[] = [];

    /** Never rejects. A null patch means the caller falls back to a template. */
    async function modelDraft(exploit: Exploit, against: PolicyModel, againstText: string, lastFailures: AuditFailure[]): Promise<Draft> {
      const started = now();
      try {
        const patch = await callModel((c, s) => proposePatch(c, { exploit, policy: against, policyText: againstText, lastFailures }, s));
        const reading = patch ? await callModel((c, s) => readBack(c, kind, patch.newClause, s)) : null;
        // The breaker can open between the two calls. Wording nobody has read back is not used.
        if (patch && !reading) return { patch: null, note: "The new wording could not be read back; used a template.", ms: now() - started };
        return { patch, reading, note: null, ms: now() - started };
      } catch (err) {
        if (callSignal.aborted) return { patch: null, note: "Stopped at the time limit.", ms: now() - started };
        logError(`patcher (${exploit.id})`, err);
        return { patch: null, note: `Model patch was unusable (${publicReason(err)}); used a template.`, ms: now() - started };
      }
    }

    for (round = 1; round <= RUN_LIMITS.maxRounds && !outOfTime(); round++) {
      // ---- attack ----
      yield goto("attacking");
      const target = policy;
      const attackers: readonly LlmRole[] = modelOn ? ATTACKERS[kind] : [];
      const names: AgentName[] = [...attackers, "fuzzer"];
      for (const agent of names) yield ev({ type: "agent_started", agent, round });
      const started = now();
      const ms = new Map<AgentName, number>();
      const timed = async (agent: AgentName, work: () => Promise<Plan[]>): Promise<Plan[]> => {
        try {
          return await work();
        } finally {
          ms.set(agent, now() - started);
        }
      };
      const earlierRejections = rejectedIdeas.slice(-MAX_REJECTED_IDEAS);
      const settled = await Promise.allSettled([
        ...attackers.map((agent) =>
          timed(agent, async () => (await callModel((c, s) => proposePlans(c, agent, target, exploits, s, earlierRejections))) ?? []),
        ),
        timed("fuzzer", async () => {
          // The model requests above are already sent; let them go out before the search blocks the thread.
          await tick();
          return fuzz(target, { maxNodes: deps.fuzzMaxNodes ?? RUN_LIMITS.fuzzMaxNodes }).map((e) => e.plan);
        }),
      ]);
      if (clientGone()) return;
      yield* drain();

      for (const [i, agent] of names.entries()) {
        const r = settled[i];
        const elapsed = ms.get(agent) ?? 0;
        if (r.status === "rejected") {
          if (!outOfTime()) logError(agent, r.reason);
          const note = outOfTime() ? "Stopped at the time limit." : `Failed: ${publicReason(r.reason)}`;
          yield ev({ type: "agent_finished", agent, round, ms: elapsed, proposed: 0, proven: 0, note });
          continue;
        }
        const plans = r.value.slice(0, RUN_LIMITS.maxPlansPerAgent);
        // A closed hole that works again on the patched policy is reopened, so its id must not count as known.
        for (const id of closed) if (!reopened.has(id)) known.delete(id);
        await tick();
        if (clientGone()) return;
        const proof = provePlans(target, plans, agent, known);
        for (const x of proof.rejected) {
          rejectedIdeas.push(x);
          yield ev({ type: "plan_rejected", agent, title: x.title, reason: x.reason });
        }
        for (const exploit of proof.proven) {
          if (closed.delete(exploit.id)) {
            reopened.add(exploit.id);
            exploits[exploits.findIndex((e) => e.id === exploit.id)] = exploit;
          } else exploits.push(exploit);
          yield ev({ type: "exploit_proven", exploit, round });
        }
        const note = proof.duplicates ? `${proof.duplicates} already proven` : null;
        yield ev({ type: "agent_finished", agent, round, ms: elapsed, proposed: plans.length, proven: proof.proven.length, note });
      }
      rejectedIdeas.splice(0, Math.max(0, rejectedIdeas.length - MAX_REJECTED_IDEAS));

      // ---- patch and verify ----
      const startedHoles = () => exploits.filter((e) => tries.has(e.id)).length;
      const queue = exploits.filter((e) => !closed.has(e.id) && (tries.get(e.id) ?? 0) < RUN_LIMITS.triesPerHole);
      if (queue.length === 0 || outOfTime()) break;
      yield goto("patching");
      let accepted = 0;

      // An earlier fix often closes a sibling hole too. One search checks the whole queue and saves model calls.
      await tick();
      if (clientGone()) return;
      const openNow = new Set(stillOpen(policy, queue).map((h) => h.exploit.id));
      const work: Exploit[] = [];
      for (const exploit of queue) {
        if (!openNow.has(exploit.id)) {
          closed.add(exploit.id);
          yield ev({ type: "patch_audited", exploitId: exploit.id, attempt: 0, audit: ALREADY_CLOSED });
          continue;
        }
        if (!tries.has(exploit.id) && startedHoles() >= RUN_LIMITS.maxPatchedExploits) continue;
        tries.set(exploit.id, (tries.get(exploit.id) ?? 0) + 1);
        work.push(exploit);
      }

      // Draft every hole at once against the same policy, then verify and apply in order.
      // Re-drafts share the same gate, so no more than maxParallelDrafts model calls run at once.
      const draftedAgainst = policy;
      const drafts = new Map<string, PendingDraft>();
      const gate = createGate(RUN_LIMITS.maxParallelDrafts);
      if (modelOn) {
        const draftText = text;
        for (const exploit of work) {
          yield ev({ type: "agent_started", agent: "patcher", round });
          drafts.set(exploit.id, { promise: gate(() => modelDraft(exploit, draftedAgainst, draftText, [])), launched: now() });
        }
      }

      for (const exploit of work) {
        if (outOfTime()) break;
        let draft: Promise<Draft> | null = drafts.get(exploit.id)?.promise ?? null;
        const launched = drafts.get(exploit.id)?.launched ?? now();
        drafts.delete(exploit.id);

        if (policy !== draftedAgainst) {
          await tick();
          if (clientGone()) return;
          if (stillOpen(policy, [exploit]).length === 0) {
            if (draft) {
              // The draft may still be running; its result is simply not used.
              const note = "Not needed: an earlier fix already closed this hole.";
              yield ev({ type: "agent_finished", agent: "patcher", round, ms: now() - launched, proposed: 0, proven: 0, note });
            }
            const before = (tries.get(exploit.id) ?? 1) - 1;
            if (before > 0) tries.set(exploit.id, before);
            else tries.delete(exploit.id);
            closed.add(exploit.id);
            yield ev({ type: "patch_audited", exploitId: exploit.id, attempt: 0, audit: ALREADY_CLOSED });
            continue;
          }
        }

        let lastFailures: AuditFailure[] = [];
        for (;;) {
          const attempt = tries.get(exploit.id) ?? 1;
          if (machine.phase !== "patching") yield goto("patching");
          const replay = [...exploits.filter((e) => closed.has(e.id)), exploit];
          const checks = { target: exploit, original, current: policy, policyText: text, exploits: replay };
          if (!draft && modelOn && attempt >= RUN_LIMITS.triesPerHole) {
            // The model's wording failed every earlier try, so the last one goes to a proven template.
            await tick();
            const fallback = workingTemplate(checks);
            if (fallback) {
              yield ev({ type: "agent_started", agent: "patcher", round });
              draft = Promise.resolve({ patch: null, note: "The model's wording kept failing, so a template was used.", ms: 0, template: fallback });
            }
          }
          if (!draft) {
            // A retry, or a draft made stale by an earlier fix: re-draft against the current policy with the failure.
            yield ev({ type: "agent_started", agent: "patcher", round });
            const current = policy;
            const currentText = text;
            const failures = lastFailures;
            draft = gate(() => modelDraft(exploit, current, currentText, failures));
          }
          const drafted = await draft;
          draft = null;
          if (clientGone()) return;
          yield* drain();
          let patch = drafted.patch ?? drafted.template ?? null;
          let note = drafted.note;
          const template = drafted.patch === null;
          if (!patch) {
            patch = templatePatch({ exploit, policy, policyText: text, attempt, lastFailures });
            note = patch ? (note ?? "Template patch (no model).") : "No template can tighten this hole further.";
          }
          yield ev({ type: "agent_finished", agent: "patcher", round, ms: drafted.ms, proposed: patch ? 1 : 0, proven: 0, note });
          if (!patch) break;
          yield ev({ type: "patch_proposed", patch, attempt });

          yield goto("verifying");
          yield ev({ type: "agent_started", agent: "auditor", round });
          const auditStart = now();
          await tick();
          if (clientGone()) return;
          const verified = verifyPatch({ ...checks, patch, reading: drafted.reading, template });
          const auditNote = verified.audit.ok ? null : `${verified.audit.failures.length} failure(s)`;
          yield ev({ type: "agent_finished", agent: "auditor", round, ms: now() - auditStart, proposed: verified.audit.replayed, proven: 0, note: auditNote });
          yield ev({ type: "patch_audited", exploitId: exploit.id, attempt, audit: verified.audit });

          if (verified.candidate) {
            policy = verified.candidate.model;
            text = verified.candidate.text;
            closed.add(exploit.id);
            accepted++;
            yield ev({ type: "patch_accepted", patch, policyText: text, model: policy });
            break;
          }
          lastFailures = verified.audit.failures;
          if (attempt >= RUN_LIMITS.triesPerHole || outOfTime()) break;
          tries.set(exploit.id, attempt + 1);
        }
      }
      // Drafts never consumed because the time ran out still need their agent_finished.
      for (const { launched } of drafts.values()) {
        yield ev({ type: "agent_finished", agent: "patcher", round, ms: now() - launched, proposed: 0, proven: 0, note: "Stopped at the time limit." });
      }
      // An unchanged policy would only reproduce the same results.
      if (accepted === 0) break;
    }

    round = Math.min(round, RUN_LIMITS.maxRounds);
    yield* drain();
    yield goto("done");
    yield ev({
      type: "run_finished",
      found: exploits.length,
      closed: closed.size,
      openExploitIds: exploits.filter((e) => !closed.has(e.id)).map((e) => e.id),
      policyText: text,
      model: policy,
    });
  } catch (err) {
    if (clientGone()) return;
    logError("pipeline", err);
    if (!isTerminal(machine.phase)) yield goto("failed");
    yield ev({ type: "run_failed", message: RUN_FAILED_MESSAGE });
  }
}
