import { selectProvider, type LlmEnv } from "@/llm/select";

export interface HealthReport {
  /** False when a model or storage setting is half configured. */
  ok: boolean;
  /** A model provider is configured and valid. */
  model: boolean;
  /** Runs are saved to Supabase rather than kept in memory. */
  storage: boolean;
}

/** Booleans only: no provider name, model id or variable names reach the client. */
export function healthReport(env: LlmEnv = process.env): HealthReport {
  let model = false;
  let modelBroken = false;
  try {
    model = selectProvider(env) !== null;
  } catch {
    modelBroken = true;
  }
  const hasUrl = Boolean(env.SUPABASE_URL?.trim());
  const hasKey = Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  return { ok: !modelBroken && hasUrl === hasKey, model, storage: hasUrl && hasKey };
}
