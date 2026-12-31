import { fuzz } from "@/engine";
import type { InvariantId } from "@/engine/types";
import { runPipeline } from "@/orchestrator/run";
import { errorMessage, type ModelClient } from "@/orchestrator/schemas";
import { runBaseline } from "./baseline";
import { scorePolicy, unfinishedScore } from "./score";
import type { EvalPolicy, Finding, PolicyOutcome } from "./types";

interface Work {
  findings: Finding[];
  note: string | null;
}

export class TimeLimitError extends Error {
  constructor(ms: number) {
    super(`stopped at the ${Math.round(ms / 1000)} s time limit`);
    this.name = "TimeLimitError";
  }
}

/** Rejects at the limit and aborts the signal handed to `work`, even if `work` ignores it. */
async function withTimeLimit<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeLimitError(ms));
    }, ms);
  });
  try {
    return await Promise.race([work(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function measure(
  policy: EvalPolicy,
  timeLimitMs: number,
  work: (signal: AbortSignal) => Promise<Work>,
): Promise<PolicyOutcome> {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  try {
    const { findings, note } = await withTimeLimit(timeLimitMs, work);
    return { status: "ok", ms: elapsed(), findings, score: scorePolicy(policy.holes, findings), note };
  } catch (err) {
    const status = err instanceof TimeLimitError ? "timeout" : "error";
    return { status, ms: elapsed(), message: errorMessage(err), score: unfinishedScore(policy.holes) };
  }
}

export function runSinglePrompt(policy: EvalPolicy, client: ModelClient, timeLimitMs: number): Promise<PolicyOutcome> {
  return measure(policy, timeLimitMs, async (signal) => {
    const { findings } = await runBaseline(client, policy.kind, policy.text, signal);
    return { findings, note: "Model answers taken at face value, not simulated." };
  });
}

/** Fuzzer on the hand-written model, so the engine is measured apart from compilation. */
export function runFuzzer(policy: EvalPolicy, timeLimitMs: number): Promise<PolicyOutcome> {
  return measure(policy, timeLimitMs, async () => {
    const start = performance.now();
    const exploits = fuzz(policy.model);
    // fuzz is synchronous, so the timer cannot interrupt it; a slow search is still reported as a timeout.
    if (performance.now() - start > timeLimitMs) throw new TimeLimitError(timeLimitMs);
    const findings = exploits.map((e) => ({ invariant: e.violation.invariant, closed: null }));
    return { findings, note: `${exploits.length} proven exploit(s) on the hand-written model.` };
  });
}

/** The whole pipeline from policy text: model compiler, attackers, fuzzer, patcher and auditor. */
export function runFullSystem(policy: EvalPolicy, client: ModelClient, timeLimitMs: number): Promise<PolicyOutcome> {
  return measure(policy, timeLimitMs, async (signal) => {
    const proven = new Map<string, InvariantId>();
    let open: Set<string> | null = null;
    let note: string | null = null;
    // The pipeline's own budget ends early enough for it to report before the hard limit.
    const budgetMs = Math.floor(timeLimitMs * 0.85);
    const events = runPipeline({
      runId: `eval-${policy.id}`,
      kind: policy.kind,
      policyText: policy.text,
      attemptsPerYear: 1,
      deps: { model: client, budgetMs },
      signal,
    });
    for await (const event of events) {
      if (event.type === "exploit_proven") proven.set(event.exploit.id, event.exploit.violation.invariant);
      else if (event.type === "model_unavailable") note = event.reason;
      else if (event.type === "run_failed") throw new Error(event.message);
      else if (event.type === "run_finished") open = new Set(event.openExploitIds);
    }
    if (open === null) throw new Error("the run ended without a run_finished event");
    const stillOpen = open;
    const findings = [...proven].map(([id, invariant]) => ({ invariant, closed: !stillOpen.has(id) }));
    return { findings, note };
  });
}

/** Runs `fn` over `items` with at most `limit` in flight, keeping input order in the result. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}
