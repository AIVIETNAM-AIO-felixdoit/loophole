import { z } from "zod";
import { defaultFetch, postJson, ProviderResponseError, type FetchLike, type LlmProvider } from "@/llm/provider";

export interface OpenAiCompatibleConfig {
  /** For example https://api.openai.com/v1. `/chat/completions` is appended. */
  baseUrl: string;
  /** Null for local servers that need no key. */
  apiKey: string | null;
  model: string;
  fetchImpl?: FetchLike;
}

const NAME = "openai-compatible";

const responseSchema = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable().optional() }) }))
    .min(1),
});

export function createOpenAiCompatibleProvider(config: OpenAiCompatibleConfig): LlmProvider {
  const url = `${config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const fetchImpl = config.fetchImpl ?? defaultFetch();
  // Kept in the closure, not on the returned object, so it cannot be serialised by accident.
  const apiKey = config.apiKey;
  const model = config.model;

  return {
    name: NAME,
    model,
    async complete({ system, prompt, jsonSchema, signal }) {
      const headers: Record<string, string> = {};
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;

      const json = await postJson({
        provider: NAME,
        fetchImpl,
        url,
        headers,
        signal,
        body: {
          model,
          temperature: 0,
          // json_object is the mode most compatible servers support; the schema travels in the prompt.
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: `${system}\n\nReply with one JSON object and nothing else. It must conform to this JSON Schema:\n${JSON.stringify(jsonSchema)}`,
            },
            { role: "user", content: prompt },
          ],
        },
      });

      const parsed = responseSchema.safeParse(json);
      if (!parsed.success) throw new ProviderResponseError(NAME, "unexpected response shape");
      const content = parsed.data.choices[0].message.content;
      if (!content) throw new ProviderResponseError(NAME, "empty completion");
      return content;
    },
  };
}
