import { z } from "zod";
import type { AgentName } from "@/engine/types";
import {
  ProviderHttpError, ProviderNetworkError, ProviderResponseError, type JsonSchema, type LlmProvider,
} from "@/llm/provider";
import { wrapUntrusted } from "@/llm/untrusted";

export const LLM_TIMEOUT_MS = 25_000;
export const LLM_MAX_RETRIES = 2;
export const BREAKER_THRESHOLD = 3;
/** A server asking for a longer wait fails the call rather than stalling the run. */
export const MAX_RETRY_AFTER_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 8_000;
const MAX_ISSUES = 8;

export type LlmRole = Extract<AgentName, "compiler" | "collector" | "returner" | "stacker" | "clerk" | "patcher">;

export type LlmErrorKind =
  | "timeout" | "rate_limited" | "http" | "network" | "bad_response"
  | "schema" | "invalid_schema" | "circuit_open" | "aborted";

/** Messages are built only from our own strings, so they never contain keys. */
export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly role: LlmRole;
  readonly attempts: number;
  readonly status: number | null;

  constructor(init: { kind: LlmErrorKind; role: LlmRole; message: string; attempts: number; status?: number | null }) {
    super(`${init.role}: ${init.message}`);
    this.name = "LlmError";
    this.kind = init.kind;
    this.role = init.role;
    this.attempts = init.attempts;
    this.status = init.status ?? null;
  }
}

export interface Clock {
  now(): number;
}

/** Resolves after `ms`; rejects early when `signal` aborts. */
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export const systemClock: Clock = { now: () => Date.now() };

export const systemSleep: Sleep = (ms, signal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("sleep aborted"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("sleep aborted"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export interface GeneratorDeps {
  provider: LlmProvider;
  clock: Clock;
  sleep: Sleep;
  /** Returns a number in [0, 1). Used for jitter and delimiter nonces. */
  random: () => number;
  timeoutMs?: number;
  maxRetries?: number;
  breakerThreshold?: number;
}

export interface GenerateRequest<T> {
  role: LlmRole;
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  signal?: AbortSignal;
}

export interface StructuredGenerator {
  generateStructured<T>(request: GenerateRequest<T>): Promise<T>;
  /** True once the breaker has tripped. It stays open for the generator's lifetime (one run). */
  isOpen(): boolean;
}

interface CallInput {
  system: string;
  prompt: string;
  jsonSchema: JsonSchema;
  signal: AbortSignal | undefined;
}

interface Failure {
  kind: LlmErrorKind;
  message: string;
  status: number | null;
  retryable: boolean;
  retryAfterMs: number | null;
}

type AttemptResult = { ok: true; text: string } | { ok: false; failure: Failure };
type Checked<T> = { ok: true; value: T } | { ok: false; issues: string };

export function parseRetryAfterMs(error: ProviderHttpError, nowMs: number): number | null {
  if (error.retryAfterMs !== null) return error.retryAfterMs;
  const raw = error.retryAfter?.trim();
  if (!raw) return null;
  if (/^\d+(\.\d+)?$/.test(raw)) return Math.round(Number(raw) * 1000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? null : Math.max(0, date - nowMs);
}

/** Exponential backoff with jitter over the upper half: retry 1 waits 500-1000 ms, retry 2 1000-2000 ms. */
export function backoffMs(retry: number, random: () => number): number {
  const ceiling = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (retry - 1));
  return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}

function stripFences(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  return fenced ? fenced[1] : trimmed;
}

function checkOutput<T>(schema: z.ZodType<T>, text: string): Checked<T> {
  let data: unknown;
  try {
    data = JSON.parse(stripFences(text));
  } catch {
    return { ok: false, issues: "(root): the reply was not valid JSON" };
  }
  const parsed = schema.safeParse(data);
  if (parsed.success) return { ok: true, value: parsed.data };
  const issues = parsed.error.issues
    .slice(0, MAX_ISSUES)
    .map((issue) => `${issue.path.map((part) => String(part)).join(".") || "(root)"}: ${issue.message}`);
  return { ok: false, issues: issues.join("\n") };
}

export function createGenerator(deps: GeneratorDeps): StructuredGenerator {
  const { provider, clock, sleep, random } = deps;
  const timeoutMs = deps.timeoutMs ?? LLM_TIMEOUT_MS;
  const maxRetries = deps.maxRetries ?? LLM_MAX_RETRIES;
  const breakerThreshold = deps.breakerThreshold ?? BREAKER_THRESHOLD;
  let consecutiveFailures = 0;

  function classify(error: unknown, timedOut: boolean, cancelled: boolean): Failure {
    const base = { status: null, retryable: false, retryAfterMs: null };
    if (cancelled) return { ...base, kind: "aborted", message: "the request was cancelled" };
    if (timedOut) return { ...base, kind: "timeout", message: `no answer within ${timeoutMs} ms`, retryable: true };
    if (error instanceof ProviderHttpError) {
      const retryable = error.status === 429 || error.status >= 500;
      return {
        kind: error.status === 429 ? "rate_limited" : "http",
        message: error.message,
        status: error.status,
        retryable,
        retryAfterMs: retryable ? parseRetryAfterMs(error, clock.now()) : null,
      };
    }
    if (error instanceof ProviderResponseError) return { ...base, kind: "bad_response", message: error.message };
    if (error instanceof ProviderNetworkError) return { ...base, kind: "network", message: error.message, retryable: true };
    // Unknown errors may come from a custom provider; their text is not trusted to be key-free.
    return { ...base, kind: "network", message: "the provider failed with an unexpected error" };
  }

  function toError(failure: Failure, role: LlmRole, attempts: number): LlmError {
    return new LlmError({ kind: failure.kind, role, message: failure.message, attempts, status: failure.status });
  }

  async function attemptOnce(input: CallInput): Promise<AttemptResult> {
    const { signal } = input;
    if (signal?.aborted) return { ok: false, failure: classify(null, false, true) };

    const attempt = new AbortController();
    const timer = new AbortController();
    let timedOut = false;
    const cancel = () => attempt.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    void sleep(timeoutMs, timer.signal).then(
      () => {
        if (timer.signal.aborted) return;
        timedOut = true;
        attempt.abort();
      },
      () => undefined,
    );
    // Racing keeps a provider that ignores its signal from holding the call open.
    const stopped = new Promise<never>((_, reject) => {
      attempt.signal.addEventListener("abort", () => reject(new Error("attempt aborted")), { once: true });
    });

    try {
      const text = await Promise.race([
        provider.complete({ system: input.system, prompt: input.prompt, jsonSchema: input.jsonSchema, signal: attempt.signal }),
        stopped,
      ]);
      return { ok: true, text };
    } catch (error) {
      return { ok: false, failure: classify(error, timedOut, signal?.aborted === true) };
    } finally {
      timer.abort();
      signal?.removeEventListener("abort", cancel);
    }
  }

  async function callWithRetries(role: LlmRole, input: CallInput): Promise<string> {
    for (let attempt = 1; ; attempt += 1) {
      const result = await attemptOnce(input);
      if (result.ok) return result.text;
      const { failure } = result;
      const waitTooLong = failure.retryAfterMs !== null && failure.retryAfterMs > MAX_RETRY_AFTER_MS;
      if (!failure.retryable || attempt > maxRetries || waitTooLong) throw toError(failure, role, attempt);

      const delay = failure.retryAfterMs ?? backoffMs(attempt, random);
      const cancelled = new LlmError({ kind: "aborted", role, message: "the request was cancelled", attempts: attempt });
      try {
        await sleep(delay, input.signal);
      } catch {
        throw cancelled;
      }
      if (input.signal?.aborted) throw cancelled;
    }
  }

  function objectJsonSchema<T>(schema: z.ZodType<T>, role: LlmRole): JsonSchema {
    let json: JsonSchema;
    try {
      json = { ...z.toJSONSchema(schema, { io: "input" }) };
    } catch {
      throw new LlmError({ kind: "invalid_schema", role, message: "schema cannot be expressed as JSON Schema", attempts: 0 });
    }
    delete json.$schema;
    // Both providers need an object at the root (JSON mode and tool input).
    if (json.type !== "object") {
      throw new LlmError({ kind: "invalid_schema", role, message: "schema root must be an object", attempts: 0 });
    }
    return json;
  }

  async function produce<T>(role: LlmRole, schema: z.ZodType<T>, input: CallInput): Promise<T> {
    const first = await callWithRetries(role, input);
    const checked = checkOutput(schema, first);
    if (checked.ok) return checked.value;

    const previous = wrapUntrusted(first, { label: "PREVIOUS_REPLY", random });
    const repairPrompt = [
      input.prompt,
      "",
      "Your previous reply did not match the required JSON Schema.",
      "Problems:",
      checked.issues,
      "",
      previous.instruction,
      previous.block,
      "",
      "Reply again with one corrected JSON object only.",
    ].join("\n");

    const second = await callWithRetries(role, { ...input, prompt: repairPrompt });
    const rechecked = checkOutput(schema, second);
    if (rechecked.ok) return rechecked.value;
    throw new LlmError({
      kind: "schema",
      role,
      message: `output failed the schema after one repair: ${rechecked.issues.slice(0, 500)}`,
      attempts: 2,
    });
  }

  async function generateStructured<T>(request: GenerateRequest<T>): Promise<T> {
    const { role, schema, system, prompt, signal } = request;
    if (consecutiveFailures >= breakerThreshold) {
      const message = "the model is disabled for this run after repeated failures";
      throw new LlmError({ kind: "circuit_open", role, message, attempts: 0 });
    }
    const jsonSchema = objectJsonSchema(schema, role);

    try {
      const value = await produce(role, schema, { system, prompt, jsonSchema, signal });
      consecutiveFailures = 0;
      return value;
    } catch (error) {
      const llmError =
        error instanceof LlmError
          ? error
          : new LlmError({ kind: "network", role, message: "unexpected failure", attempts: 0 });
      // A cancelled call says nothing about the model's health.
      if (llmError.kind !== "aborted") consecutiveFailures += 1;
      throw llmError;
    }
  }

  return { generateStructured, isOpen: () => consecutiveFailures >= breakerThreshold };
}
