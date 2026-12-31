import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  backoffMs, createGenerator, LLM_TIMEOUT_MS, LlmError, MAX_RETRY_AFTER_MS, type Sleep,
} from "@/llm/generate";
import { ProviderHttpError, ProviderNetworkError, type CompleteRequest, type LlmProvider } from "@/llm/provider";

const schema = z.object({ count: z.number().int() });
const NOW = 1_700_000_000_000;

type Step = (request: CompleteRequest) => Promise<string>;

function scripted(steps: Step[]): LlmProvider & { calls: CompleteRequest[] } {
  const calls: CompleteRequest[] = [];
  return {
    name: "fake",
    model: "fake-model",
    calls,
    complete(request) {
      calls.push(request);
      const step = steps[Math.min(calls.length - 1, steps.length - 1)];
      return step(request);
    },
  };
}

const ok = (text: string): Step => () => Promise.resolve(text);
const http = (status: number, extra: { retryAfter?: string; retryAfterMs?: number } = {}): Step => () =>
  Promise.reject(new ProviderHttpError({ provider: "fake", status, ...extra }));
/** Never answers; rejects only when its signal aborts. */
const hang: Step = (request) =>
  new Promise<string>((_, reject) => {
    request.signal.addEventListener("abort", () => reject(new ProviderNetworkError("fake")), { once: true });
  });

/** Backoff sleeps resolve at once and are recorded. Timeout sleeps stay pending unless `fireTimeouts`. */
function fakeSleep(options: { fireTimeouts: boolean } = { fireTimeouts: false }) {
  const delays: number[] = [];
  const sleep: Sleep = (ms, signal) => {
    if (ms !== LLM_TIMEOUT_MS) {
      delays.push(ms);
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      if (options.fireTimeouts) setTimeout(resolve, 0);
    });
  };
  return { sleep, delays };
}

function setup(steps: Step[], options?: { fireTimeouts: boolean }) {
  const provider = scripted(steps);
  const time = fakeSleep(options);
  const generator = createGenerator({ provider, clock: { now: () => NOW }, sleep: time.sleep, random: () => 0.5 });
  const run = () => generator.generateStructured({ role: "compiler", schema, system: "sys", prompt: "go" });
  return { provider, time, generator, run };
}

async function failure(promise: Promise<unknown>): Promise<LlmError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LlmError) return error;
    throw error;
  }
  throw new Error("expected a rejection");
}

describe("retries", () => {
  it("retries 5xx and 429 with jittered backoff, then succeeds", async () => {
    const { provider, time, run } = setup([http(503), http(429), ok('{"count":2}')]);
    await expect(run()).resolves.toEqual({ count: 2 });
    expect(provider.calls).toHaveLength(3);
    expect(time.delays).toEqual([750, 1500]);
  });

  it("stops after two retries", async () => {
    const { provider, run } = setup([http(500)]);
    const error = await failure(run());
    expect(error.kind).toBe("http");
    expect(error.status).toBe(500);
    expect(error.attempts).toBe(3);
    expect(provider.calls).toHaveLength(3);
  });

  it("does not retry other 4xx", async () => {
    const { provider, run } = setup([http(400)]);
    expect((await failure(run())).kind).toBe("http");
    expect(provider.calls).toHaveLength(1);
  });

  it("keeps jitter inside the upper half of the backoff window", () => {
    expect(backoffMs(1, () => 0)).toBe(500);
    expect(backoffMs(1, () => 0.999)).toBeLessThanOrEqual(1000);
    expect(backoffMs(2, () => 0)).toBe(1000);
  });
});

describe("retry-after", () => {
  it("waits the number of seconds given", async () => {
    const { time, run } = setup([http(429, { retryAfter: "3" }), ok('{"count":1}')]);
    await run();
    expect(time.delays).toEqual([3000]);
  });

  it("accepts an HTTP date", async () => {
    const at = new Date(NOW + 5000).toUTCString();
    const { time, run } = setup([http(503, { retryAfter: at }), ok('{"count":1}')]);
    await run();
    expect(time.delays).toEqual([5000]);
  });

  it("prefers retry-after-ms", async () => {
    const { time, run } = setup([http(429, { retryAfter: "9", retryAfterMs: 1200 }), ok('{"count":1}')]);
    await run();
    expect(time.delays).toEqual([1200]);
  });

  it("gives up when the server asks for too long a wait", async () => {
    const seconds = String(MAX_RETRY_AFTER_MS / 1000 + 1);
    const { provider, run } = setup([http(429, { retryAfter: seconds })]);
    expect((await failure(run())).kind).toBe("rate_limited");
    expect(provider.calls).toHaveLength(1);
  });
});

describe("timeout", () => {
  it("aborts a slow call, retries it, and reports a timeout", async () => {
    const { provider, run } = setup([hang], { fireTimeouts: true });
    const error = await failure(run());
    expect(error.kind).toBe("timeout");
    expect(provider.calls).toHaveLength(3);
    expect(provider.calls.every((call) => call.signal.aborted)).toBe(true);
  });

  it("recovers when a retry answers in time", async () => {
    const { run } = setup([hang, ok('{"count":4}')], { fireTimeouts: true });
    await expect(run()).resolves.toEqual({ count: 4 });
  });

  it("stops at once when the caller cancels, without tripping the breaker", async () => {
    const { provider, generator } = setup([hang]);
    const controller = new AbortController();
    const pending = generator.generateStructured({
      role: "patcher", schema, system: "s", prompt: "p", signal: controller.signal,
    });
    controller.abort();
    expect((await failure(pending)).kind).toBe("aborted");
    expect(provider.calls).toHaveLength(1);
    expect(generator.isOpen()).toBe(false);
  });
});

describe("repair", () => {
  it("makes one repair call with the problems and the previous reply", async () => {
    const { provider, run } = setup([ok('{"count":"many"}'), ok('```json\n{"count":3}\n```')]);
    await expect(run()).resolves.toEqual({ count: 3 });
    expect(provider.calls).toHaveLength(2);
    const repair = provider.calls[1].prompt;
    expect(repair).toContain("count:");
    expect(repair).toContain('{"count":"many"}');
    expect(repair).toMatch(/<<<END PREVIOUS_REPLY:[0-9a-f]+>>>/);
  });

  it("repairs a reply that is not JSON", async () => {
    const { run } = setup([ok("Sure! Here it is."), ok('{"count":1}')]);
    await expect(run()).resolves.toEqual({ count: 1 });
  });

  it("fails with a schema error after a single failed repair", async () => {
    const { provider, run } = setup([ok('{"count":1.5}')]);
    expect((await failure(run())).kind).toBe("schema");
    expect(provider.calls).toHaveLength(2);
  });

  it("rejects schemas whose root is not an object", async () => {
    const { provider, generator } = setup([ok("[]")]);
    const pending = generator.generateStructured({ role: "clerk", schema: z.array(z.string()), system: "s", prompt: "p" });
    expect((await failure(pending)).kind).toBe("invalid_schema");
    expect(provider.calls).toHaveLength(0);
  });

  it("sends a JSON Schema without $schema", async () => {
    const { provider, run } = setup([ok('{"count":1}')]);
    await run();
    expect(provider.calls[0].jsonSchema.type).toBe("object");
    expect(provider.calls[0].jsonSchema).not.toHaveProperty("$schema");
  });
});

describe("circuit breaker", () => {
  it("opens after three failed calls in a row and stops calling the provider", async () => {
    const { provider, generator, run } = setup([http(401)]);
    for (let i = 0; i < 3; i += 1) await failure(run());
    expect(generator.isOpen()).toBe(true);
    const error = await failure(run());
    expect(error.kind).toBe("circuit_open");
    expect(provider.calls).toHaveLength(3);
  });

  it("resets the count after a success", async () => {
    const { generator, run } = setup([http(401), http(401), ok('{"count":1}'), http(401), http(401)]);
    await failure(run());
    await failure(run());
    await run();
    await failure(run());
    await failure(run());
    expect(generator.isOpen()).toBe(false);
  });
});
