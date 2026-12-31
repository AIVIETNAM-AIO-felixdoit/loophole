import type { FetchLike, LlmProvider } from "@/llm/provider";
import { createAnthropicProvider } from "@/llm/anthropic";
import { createMetaProvider, META_EFFORTS } from "@/llm/meta";
import { createOpenAiCompatibleProvider } from "@/llm/openai-compatible";

export type LlmEnv = Readonly<Record<string, string | undefined>>;

/** Messages name variables, never their values. */
export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

function read(env: LlmEnv, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Meta wins when its key is set, then Anthropic when both of its variables are set, then the OpenAI-compatible endpoint.
 * Returns null when nothing is configured and throws when a provider is only half configured.
 */
export function selectProvider(env: LlmEnv = process.env, fetchImpl?: FetchLike): LlmProvider | null {
  const metaKey = read(env, "META_API_KEY");
  if (metaKey) {
    const raw = read(env, "META_REASONING_EFFORT") ?? "low";
    const effort = META_EFFORTS.find((value) => value === raw);
    if (!effort) throw new LlmConfigError(`META_REASONING_EFFORT must be one of ${META_EFFORTS.join(", ")}`);
    return createMetaProvider({ apiKey: metaKey, model: read(env, "META_MODEL") ?? "muse-spark-1.3", effort, fetchImpl });
  }

  const anthropicKey = read(env, "ANTHROPIC_API_KEY");
  const anthropicModel = read(env, "ANTHROPIC_MODEL");
  if (anthropicKey && anthropicModel) {
    return createAnthropicProvider({ apiKey: anthropicKey, model: anthropicModel, fetchImpl });
  }

  const baseUrl = read(env, "LLM_BASE_URL");
  const model = read(env, "LLM_MODEL");
  const apiKey = read(env, "LLM_API_KEY");
  if (baseUrl && model) {
    if (!isHttpUrl(baseUrl)) throw new LlmConfigError("LLM_BASE_URL must be an http or https URL");
    return createOpenAiCompatibleProvider({ baseUrl, apiKey, model, fetchImpl });
  }

  if (anthropicKey || anthropicModel) {
    throw new LlmConfigError("Set both ANTHROPIC_API_KEY and ANTHROPIC_MODEL, or neither");
  }
  if (baseUrl || model || apiKey) {
    throw new LlmConfigError("Set both LLM_BASE_URL and LLM_MODEL (LLM_API_KEY is optional), or none of them");
  }
  return null;
}
