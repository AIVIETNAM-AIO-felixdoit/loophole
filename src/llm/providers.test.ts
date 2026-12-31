import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ANTHROPIC_TOOL_NAME, createAnthropicProvider } from "@/llm/anthropic";
import { createGenerator, type Sleep } from "@/llm/generate";
import { createOpenAiCompatibleProvider } from "@/llm/openai-compatible";
import type { FetchLike, LlmProvider } from "@/llm/provider";
import { LlmConfigError, selectProvider } from "@/llm/select";

const KEY = "sk-test-SECRET-0123456789abcdef";
const schema = z.object({ ok: z.boolean() });
const jsonSchema = { type: "object", properties: { ok: { type: "boolean" } } };
const instantSleep: Sleep = (ms, signal) =>
  ms === 25_000
    ? new Promise<void>((_, reject) => signal?.addEventListener("abort", () => reject(new Error("x")), { once: true }))
    : Promise.resolve();

interface Captured {
  url: string;
  init: RequestInit;
}

function stubFetch(respond: () => Response | Promise<Response>): { fetchImpl: FetchLike; captured: Captured[] } {
  const captured: Captured[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    captured.push({ url, init });
    return respond();
  };
  return { fetchImpl, captured };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function bodyOf(captured: Captured): Record<string, unknown> {
  const parsed: unknown = JSON.parse(String(captured.init.body));
  return z.record(z.string(), z.unknown()).parse(parsed);
}

function providers(fetchImpl: FetchLike): LlmProvider[] {
  return [
    createOpenAiCompatibleProvider({ baseUrl: "https://llm.example/v1/", apiKey: KEY, model: "m", fetchImpl }),
    createAnthropicProvider({ apiKey: KEY, model: "claude", fetchImpl }),
  ];
}

async function errorText(provider: LlmProvider): Promise<string> {
  const generator = createGenerator({ provider, clock: { now: () => 0 }, sleep: instantSleep, random: () => 0 });
  try {
    await generator.generateStructured({ role: "compiler", schema, system: "s", prompt: "p" });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return [error.message, error.stack ?? "", JSON.stringify(error), String(error.cause ?? "")].join("\n");
  }
  throw new Error("expected a rejection");
}

describe("keys never appear in errors", () => {
  it("drops an error body that echoes the key", async () => {
    const { fetchImpl } = stubFetch(() => jsonResponse({ error: { message: `Incorrect API key: ${KEY}` } }, 401));
    for (const provider of providers(fetchImpl)) {
      const text = await errorText(provider);
      expect(text).toContain("HTTP 401");
      expect(text).not.toContain(KEY);
    }
  });

  it("drops a network error message that contains the key", async () => {
    const fetchImpl: FetchLike = async () => {
      throw new Error(`connect failed with header ${KEY}`);
    };
    for (const provider of providers(fetchImpl)) {
      expect(await errorText(provider)).not.toContain(KEY);
    }
  });

  it("does not expose the key on the provider object", () => {
    const { fetchImpl } = stubFetch(() => jsonResponse({}));
    for (const provider of providers(fetchImpl)) expect(JSON.stringify(provider)).not.toContain(KEY);
  });
});

describe("openai-compatible provider", () => {
  it("uses JSON mode and returns the message content", async () => {
    const { fetchImpl, captured } = stubFetch(() => jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] }));
    const provider = createOpenAiCompatibleProvider({ baseUrl: "https://llm.example/v1/", apiKey: KEY, model: "m", fetchImpl });
    const text = await provider.complete({ system: "s", prompt: "p", jsonSchema, signal: new AbortController().signal });
    expect(text).toBe('{"ok":true}');
    expect(captured[0].url).toBe("https://llm.example/v1/chat/completions");
    expect(bodyOf(captured[0]).response_format).toEqual({ type: "json_object" });
    expect(new Headers(captured[0].init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
  });
});

describe("anthropic provider", () => {
  it("forces a tool call and returns its input as JSON", async () => {
    const { fetchImpl, captured } = stubFetch(() =>
      jsonResponse({ content: [{ type: "tool_use", name: ANTHROPIC_TOOL_NAME, input: { ok: true } }] }),
    );
    const provider = createAnthropicProvider({ apiKey: KEY, model: "claude", fetchImpl });
    const text = await provider.complete({ system: "s", prompt: "p", jsonSchema, signal: new AbortController().signal });
    expect(JSON.parse(text)).toEqual({ ok: true });
    const body = bodyOf(captured[0]);
    expect(body.tool_choice).toEqual({ type: "tool", name: ANTHROPIC_TOOL_NAME });
    expect(body.tools).toEqual([expect.objectContaining({ name: ANTHROPIC_TOOL_NAME, input_schema: jsonSchema })]);
    const headers = new Headers(captured[0].init.headers);
    expect(headers.get("x-api-key")).toBe(KEY);
    expect(headers.get("anthropic-version")).toBe("2023-06-01");
  });
});

describe("selectProvider", () => {
  it("returns null when nothing is configured", () => {
    expect(selectProvider({})).toBeNull();
  });

  it("prefers Anthropic, then the OpenAI-compatible endpoint", () => {
    const both = { ANTHROPIC_API_KEY: KEY, ANTHROPIC_MODEL: "claude", LLM_BASE_URL: "http://localhost:11434/v1", LLM_MODEL: "m" };
    expect(selectProvider(both)?.name).toBe("anthropic");
    expect(selectProvider({ LLM_BASE_URL: "http://localhost:11434/v1", LLM_MODEL: "m" })?.name).toBe("openai-compatible");
  });

  it("throws on partial config without echoing values", () => {
    expect(() => selectProvider({ ANTHROPIC_API_KEY: KEY })).toThrow(LlmConfigError);
    try {
      selectProvider({ ANTHROPIC_API_KEY: KEY });
    } catch (error) {
      expect(String(error)).not.toContain(KEY);
    }
  });
});
