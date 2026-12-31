import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { RunEvent } from "@/orchestrator/events";
import {
  clampLimit, previewOf, StorageError, validateBatch, type RunStore,
} from "@/storage/types";

export interface SupabaseRunStoreConfig {
  url: string;
  /** Service role key. Server-only: it bypasses row level security. */
  serviceRoleKey: string;
  /** Each HTTP request to Supabase is aborted after this long. supabase-js has no timeout of its own. */
  requestTimeoutMs?: number;
}

export const SUPABASE_REQUEST_TIMEOUT_MS = 5000;

type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Wraps fetch so every request aborts after `ms`, combined with any signal the caller passed. */
export function fetchWithTimeout(ms: number, base: FetchFn = fetch): FetchFn {
  return (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const timeout = AbortSignal.timeout(ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return base(input, { ...init, signal });
  };
}

/** PostgREST caps responses at max-rows (1000 by default), so events are read in pages of that size. */
const PAGE_SIZE = 1000;
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

const runRowSchema = z.object({
  id: z.string(),
  kind: z.enum(["store", "expense"]),
  policy_text: z.string(),
  created_at: z.string(),
});

const eventRowSchema = z.object({
  seq: z.number().int(),
  payload: z.looseObject({ runId: z.string(), seq: z.number().int(), type: z.string(), at: z.string() }),
});

/** Only the operation and Postgres code are reported; driver messages can quote row data. */
function backendError(operation: string, code: string | undefined): StorageError {
  return new StorageError("backend", `Supabase ${operation} failed${code ? ` (code ${code})` : ""}`);
}

export function createSupabaseRunStore(config: SupabaseRunStoreConfig): RunStore {
  const client = createClient(config.url, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout(config.requestTimeoutMs ?? SUPABASE_REQUEST_TIMEOUT_MS) },
  });

  return {
    durable: true,

    async countSince(iso) {
      const { count, error } = await client.from("runs").select("id", { count: "exact", head: true }).gte("created_at", iso);
      if (error) throw backendError("count runs", error.code);
      return count ?? 0;
    },

    async createRun(run) {
      const { error } = await client.from("runs").insert({
        id: run.id,
        kind: run.kind,
        policy_text: run.policyText,
        created_at: run.createdAt,
      });
      if (!error) return;
      if (error.code === UNIQUE_VIOLATION) throw new StorageError("duplicate_run", `Run ${run.id} already exists`);
      throw backendError("insert run", error.code);
    },

    async appendEvents(runId, events) {
      validateBatch(runId, events);
      if (events.length === 0) return;
      // One insert statement, so the batch is atomic.
      const { error } = await client.from("run_events").insert(
        events.map((event) => ({ run_id: runId, seq: event.seq, type: event.type, at: event.at, payload: event })),
      );
      if (!error) return;
      if (error.code === UNIQUE_VIOLATION) {
        throw new StorageError("duplicate_seq", `Run ${runId} already has one of these seq values`);
      }
      if (error.code === FOREIGN_KEY_VIOLATION) throw new StorageError("run_not_found", `Run ${runId} does not exist`);
      throw backendError("insert events", error.code);
    },

    async getEvents(runId) {
      const found = await client.from("runs").select("id").eq("id", runId).maybeSingle();
      if (found.error) throw backendError("read run", found.error.code);
      if (!found.data) return null;

      const events: RunEvent[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const page = await client
          .from("run_events")
          .select("seq, payload")
          .eq("run_id", runId)
          .order("seq", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (page.error) throw backendError("read events", page.error.code);
        const rows = z.array(eventRowSchema).safeParse(page.data ?? []);
        if (!rows.success) throw new StorageError("invalid_event", `Run ${runId} has a malformed event row`);
        for (const row of rows.data) {
          if (row.payload.runId !== runId || row.payload.seq !== row.seq) {
            throw new StorageError("invalid_event", `Run ${runId} event ${row.seq} does not match its row`);
          }
          // Payloads are written only by appendEvents with a full RunEvent, and RLS blocks every other writer.
          events.push(row.payload as unknown as RunEvent);
        }
        if (rows.data.length < PAGE_SIZE) return events;
      }
    },

    async listRecent(limit) {
      const result = await client
        .from("runs")
        .select("id, kind, policy_text, created_at")
        .order("created_at", { ascending: false })
        .limit(clampLimit(limit));
      if (result.error) throw backendError("list runs", result.error.code);
      const rows = z.array(runRowSchema).safeParse(result.data ?? []);
      if (!rows.success) throw new StorageError("invalid_event", "A run row is malformed");
      return rows.data.map((row) => ({
        id: row.id,
        kind: row.kind,
        createdAt: row.created_at,
        preview: previewOf(row.policy_text),
      }));
    },
  };
}
