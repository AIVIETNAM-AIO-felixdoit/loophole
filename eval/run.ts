/**
 * Entry point for `npm run eval`. Vitest runs this file (see eval/vitest.config.ts) because it is the
 * project's TypeScript runner and already resolves the `@/` alias.
 */
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { createGenerator, systemClock, systemSleep } from "@/llm/generate";
import type { LlmProvider } from "@/llm/provider";
import { selectProvider } from "@/llm/select";
import type { ModelClient } from "@/orchestrator/schemas";
import { HOLDOUT } from "./holdout";
import { EVAL_POLICIES } from "./policies";
import { markdownReport } from "./report";
import { sumScores } from "./score";
import { mapLimit, runFullSystem, runFuzzer, runSinglePrompt } from "./systems";
import type { EvalPolicy, EvalResults, PolicyOutcome, SystemName, SystemResult } from "./types";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The fuzzer was tuned on the development set, so the held-out set is the default and the one to quote. */
const SET = process.env.EVAL_SET === "development" ? "development" : "held-out";
const POLICIES = SET === "development" ? EVAL_POLICIES : HOLDOUT;
const RESULTS_PATH = fileURLToPath(
  new URL(SET === "development" ? "./results.development.json" : "./results.json", import.meta.url),
);
const SYSTEMS: readonly SystemName[] = ["single_prompt", "fuzzer", "full_system"];

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

// Read before the test starts so the vitest timeout can be derived from them.
const TIME_LIMIT_MS = positiveInt(process.env.EVAL_TIME_LIMIT_MS, 120_000);
const CONCURRENCY = positiveInt(process.env.EVAL_CONCURRENCY, 3);
const WAVES = Math.ceil(POLICIES.length / CONCURRENCY);
const TEST_TIMEOUT_MS = SYSTEMS.length * WAVES * (TIME_LIMIT_MS + 5_000) + 30_000;

function loadEnvFiles(): void {
  // Existing variables win; process.loadEnvFile never overrides them.
  for (const name of [".env.local", ".env"]) {
    const path = `${ROOT}${name}`;
    if (existsSync(path)) process.loadEnvFile(path);
  }
}

type ProviderChoice = { provider: LlmProvider } | { skipped: string };

function chooseProvider(): ProviderChoice {
  try {
    const provider = selectProvider();
    if (provider) return { provider };
    return {
      skipped:
        "no model key is set (META_API_KEY, ANTHROPIC_API_KEY + ANTHROPIC_MODEL, or LLM_BASE_URL + LLM_MODEL), so this system was not run",
    };
  } catch (err) {
    return { skipped: `the model configuration is invalid (${err instanceof Error ? err.message : "unknown error"})` };
  }
}

async function runSystem(
  system: SystemName,
  policies: readonly EvalPolicy[],
  makeClient: (() => ModelClient) | null,
  skipReason: string | null,
): Promise<SystemResult> {
  const needsModel = system !== "fuzzer";
  if (needsModel && (makeClient === null || skipReason !== null)) {
    console.log(`[eval] ${system}: skipped, ${skipReason ?? "no model"}.`);
    return { system, skipped: skipReason ?? "no model", perPolicy: {}, totals: null };
  }
  const runOne = (policy: EvalPolicy): Promise<PolicyOutcome> => {
    // A fresh client per policy gives each run its own circuit breaker, as in the app.
    if (system === "fuzzer" || makeClient === null) return runFuzzer(policy, TIME_LIMIT_MS);
    const client = makeClient();
    return system === "single_prompt"
      ? runSinglePrompt(policy, client, TIME_LIMIT_MS)
      : runFullSystem(policy, client, TIME_LIMIT_MS);
  };
  const outcomes = await mapLimit(policies, CONCURRENCY, async (policy) => {
    const outcome = await runOne(policy);
    console.log(`[eval] ${system} ${policy.id}: ${outcome.status} in ${outcome.ms} ms`);
    return outcome;
  });
  const perPolicy: Record<string, PolicyOutcome> = {};
  policies.forEach((policy, i) => {
    perPolicy[policy.id] = outcomes[i];
  });
  const totals = sumScores(policies.map((policy, i) => ({ holes: policy.holes, score: outcomes[i].score })));
  return { system, skipped: null, perPolicy, totals };
}

test(
  "evaluation: single prompt, fuzzer alone, full system",
  async () => {
    loadEnvFiles();
    const choice = chooseProvider();
    const provider = "provider" in choice ? choice.provider : null;
    const skipReason = "skipped" in choice ? choice.skipped : null;
    const makeClient = provider
      ? () => createGenerator({ provider, clock: systemClock, sleep: systemSleep, random: Math.random })
      : null;

    const systems: SystemResult[] = [];
    for (const system of SYSTEMS) systems.push(await runSystem(system, POLICIES, makeClient, skipReason));

    const results: EvalResults = {
      date: new Date().toISOString(),
      policySet: SET,
      model: provider ? `${provider.name}/${provider.model}` : null,
      sampleSize: POLICIES.length,
      timeLimitMsPerPolicy: TIME_LIMIT_MS,
      concurrency: CONCURRENCY,
      note:
        "All policies are synthetic and were written for this evaluation. Ground truth comes from the policy wording. " +
        "Single-prompt findings are unverified model claims; fuzzer and full-system findings were reproduced by the simulator.",
      systems,
    };
    writeFileSync(RESULTS_PATH, `${JSON.stringify(results, null, 2)}\n`);
    console.log(`\n${markdownReport(results, POLICIES)}\n\n[eval] wrote ${RESULTS_PATH}`);
    expect(systems).toHaveLength(SYSTEMS.length);
  },
  TEST_TIMEOUT_MS,
);
