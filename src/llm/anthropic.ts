import { z } from "zod";
import { defaultFetch, postJson, ProviderResponseError, type FetchLike, type LlmProvider } from "@/llm/provider";

export interface AnthropicConfig {
  apiKey: string;
  model: string;
  maxTokens?: number;
  fetchImpl?: FetchLike;
}

const NAME = "anthropic";
const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";
export const ANTHROPIC_TOOL_NAME = "submit_result";

const responseSchema = z.object({
  content: z.array(
    z.object({
      type: z.string(),
      name: z.string().optional(),
      input: z.unknown().optional(),
    }),
  ),
});

/** Structured output comes from a forced tool call: the tool's input schema is the output schema. */
export function createAnthropicProvider(config: AnthropicConfig): LlmProvider {
  const fetchImpl = config.fetchImpl ?? defaultFetch();
  // Kept in the closure, not on the returned object, so it cannot be serialised by accident.
  const apiKey = config.apiKey;
  const model = config.model;
  const maxTokens = config.maxTokens ?? 4096;

  return {
    name: NAME,
    model,
    async complete({ system, prompt, jsonSchema, signal }) {
      const json = await postJson({
        provider: NAME,
        fetchImpl,
        url: API_URL,
        headers: { "x-api-key": apiKey, "anthropic-version": API_VERSION },
        signal,
        body: {
          model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: "user", content: prompt }],
          tools: [
            {
              name: ANTHROPIC_TOOL_NAME,
              description: "Submit the result. The input must follow the schema exactly.",
              input_schema: jsonSchema,
            },
          ],
          tool_choice: { type: "tool", name: ANTHROPIC_TOOL_NAME },
        },
      });

      const parsed = responseSchema.safeParse(json);
      if (!parsed.success) throw new ProviderResponseError(NAME, "unexpected response shape");
      const call = parsed.data.content.find(
        (block) => block.type === "tool_use" && block.name === ANTHROPIC_TOOL_NAME,
      );
      if (!call || call.input === undefined) throw new ProviderResponseError(NAME, "no tool call in response");
      return JSON.stringify(call.input);
    },
  };
}
