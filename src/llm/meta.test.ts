import { describe, expect, it } from "vitest";
import { createMetaProvider, META_API_URL } from "@/llm/meta";
import type { FetchLike } from "@/llm/provider";
import { LlmConfigError, selectProvider } from "@/llm/select";

const KEY = "meta-secret-key";
const request = { system: "s", prompt: "p", jsonSchema: { type: "object" }, signal: new AbortController().signal };

function replying(body: unknown, seen: { url: string; init: RequestInit | undefined }[] = []): FetchLike {
  return async (url, init) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
}

describe("meta provider", () => {
  it("sends a JSON schema, a reasoning effort and no temperature", async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl = replying({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }, seen);
    const provider = createMetaProvider({ apiKey: KEY, model: "muse-spark-1.3", fetchImpl });
    await expect(provider.complete(request)).resolves.toBe("{}");
    expect(seen[0].url).toBe(META_API_URL);
    const body: unknown = JSON.parse(String(seen[0].init?.body));
    expect(body).toMatchObject({
      model: "muse-spark-1.3",
      reasoning_effort: "low",
      response_format: { type: "json_schema", json_schema: { strict: false, schema: { type: "object" } } },
    });
    expect(body).not.toHaveProperty("temperature");
    expect(JSON.stringify(provider)).not.toContain(KEY);
  });

  it("reports a cut-off or empty reply instead of returning it", async () => {
    const cut = replying({ choices: [{ finish_reason: "length", message: { content: "{\"a\":" } }] });
    await expect(createMetaProvider({ apiKey: KEY, model: "m", fetchImpl: cut }).complete(request)).rejects.toThrow(/token limit/);
    const empty = replying({ choices: [{ message: { content: null } }] });
    await expect(createMetaProvider({ apiKey: KEY, model: "m", fetchImpl: empty }).complete(request)).rejects.toThrow(/empty/);
  });
});

describe("selecting meta", () => {
  it("needs only the key, prefers it over other providers and allows a model override", () => {
    expect(selectProvider({ META_API_KEY: KEY })).toMatchObject({ name: "meta", model: "muse-spark-1.3" });
    const both = { META_API_KEY: KEY, META_MODEL: "muse-ember-1.1", ANTHROPIC_API_KEY: "a", ANTHROPIC_MODEL: "b" };
    expect(selectProvider(both)).toMatchObject({ name: "meta", model: "muse-ember-1.1" });
  });

  it("rejects an unsupported effort without printing the key", () => {
    const pick = () => selectProvider({ META_API_KEY: KEY, META_REASONING_EFFORT: "none" });
    expect(pick).toThrow(LlmConfigError);
    expect(pick).not.toThrow(new RegExp(KEY));
  });
});
