/** Transport layer shared by every model provider. Errors here never carry keys or response bodies. */

export type JsonSchema = Record<string, unknown>;

export interface CompleteRequest {
  system: string;
  prompt: string;
  /** Root is always an object schema. */
  jsonSchema: JsonSchema;
  signal: AbortSignal;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  /** Resolves to the raw text the model produced, expected to be one JSON object. */
  complete(request: CompleteRequest): Promise<string>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class ProviderHttpError extends Error {
  readonly status: number;
  /** Raw `retry-after` header: seconds or an HTTP date. */
  readonly retryAfter: string | null;
  /** Parsed `retry-after-ms` header, which some OpenAI-compatible servers send. */
  readonly retryAfterMs: number | null;

  constructor(init: { provider: string; status: number; retryAfter?: string | null; retryAfterMs?: number | null }) {
    super(`${init.provider} returned HTTP ${init.status}`);
    this.name = "ProviderHttpError";
    this.status = init.status;
    this.retryAfter = init.retryAfter ?? null;
    this.retryAfterMs = init.retryAfterMs ?? null;
  }
}

export class ProviderNetworkError extends Error {
  constructor(provider: string) {
    super(`${provider} request failed before a response arrived`);
    this.name = "ProviderNetworkError";
  }
}

export class ProviderResponseError extends Error {
  constructor(provider: string, detail: string) {
    super(`${provider} sent an unusable response: ${detail}`);
    this.name = "ProviderResponseError";
  }
}

export function defaultFetch(): FetchLike {
  return (input, init) => fetch(input, init);
}

function readRetryAfterMs(headers: Headers): number | null {
  const raw = headers.get("retry-after-ms");
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export async function postJson(options: {
  provider: string;
  fetchImpl: FetchLike;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
}): Promise<unknown> {
  const { provider, signal } = options;
  let response: Response;
  try {
    response = await options.fetchImpl(options.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...options.headers },
      body: JSON.stringify(options.body),
      signal,
    });
  } catch {
    // The underlying error is dropped on purpose: its message or cause may include request details.
    throw new ProviderNetworkError(provider);
  }

  if (!response.ok) {
    // The body is discarded because some APIs echo part of the key in auth errors.
    await response.body?.cancel().catch(() => undefined);
    throw new ProviderHttpError({
      provider,
      status: response.status,
      retryAfter: response.headers.get("retry-after"),
      retryAfterMs: readRetryAfterMs(response.headers),
    });
  }

  try {
    const json: unknown = await response.json();
    return json;
  } catch {
    if (signal.aborted) throw new ProviderNetworkError(provider);
    throw new ProviderResponseError(provider, "body was not JSON");
  }
}
