import { z } from "zod";
import { defaultFetch, postJson, ProviderResponseError, type FetchLike, type LlmProvider } from "@/llm/provider";

/** "none" is left out on purpose: Muse models always reason and answer it with HTTP 400. */
export const META_EFFORTS = ["minimal", "low", "medium", "high", "xhigh"] as const;
export type MetaEffort = (typeof META_EFFORTS)[number];

export interface MetaConfig {
  apiKey: string;
  model: string;
  effort?: MetaEffort;
  maxCompletionTokens?: number;
  fetchImpl?: FetchLike;
}

const NAME = "meta";
export const META_API_URL = "https://api.meta.ai/v1/chat/completions";

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({ content: z.string().nullable().optional() }),
      }),
    )
    .min(1),
});

/** Meta Model API. Temperature is unset because Meta tunes Muse for its default. */
export function createMetaProvider(config: MetaConfig): LlmProvider {
  const fetchImpl = config.fetchImpl ?? defaultFetch();
  // Kept in the closure, not on the returned object, so it cannot be serialised by accident.
  const apiKey = config.apiKey;
  const { model } = config;
  const effort = config.effort ?? "low";
  // Reasoning tokens count toward this limit, and the whole limit is reserved against the rate limit.
  const maxCompletionTokens = config.maxCompletionTokens ?? 8192;

  return {
    name: NAME,
    model,
    async complete({ system, prompt, jsonSchema, signal }) {
      const json = await postJson({
        provider: NAME,
        fetchImpl,
        url: META_API_URL,
        headers: { authorization: `Bearer ${apiKey}` },
        signal,
        body: {
          model,
          reasoning_effort: effort,
          max_completion_tokens: maxCompletionTokens,
          // strict stays false: strict mode rejects schemas with optional fields or oneOf.
          response_format: { type: "json_schema", json_schema: { name: "result", strict: false, schema: jsonSchema } },
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
        },
      });

      const parsed = responseSchema.safeParse(json);
      if (!parsed.success) throw new ProviderResponseError(NAME, "unexpected response shape");
      const [choice] = parsed.data.choices;
      if (choice.finish_reason === "length") throw new ProviderResponseError(NAME, "the reply hit the token limit");
      if (!choice.message.content) throw new ProviderResponseError(NAME, "empty completion");
      return choice.message.content;
    },
  };
}
