import type { PolicyKind } from "@/engine/types";
import type { RunEvent } from "@/orchestrator/events";

export interface NewRun {
  id: string;
  kind: PolicyKind;
  policyText: string;
  /** ISO 8601. */
  createdAt: string;
}

export interface RunSummary {
  id: string;
  kind: PolicyKind;
  createdAt: string;
  /** Start of the policy text, whitespace collapsed. */
  preview: string;
}

/** Events are append-only and unique on (runId, seq). */
export interface RunStore {
  /** True when runs outlive this process. */
  readonly durable: boolean;
  /** Runs created since `iso`, across every server instance that shares the store. */
  countSince(iso: string): Promise<number>;
  createRun(run: NewRun): Promise<void>;
  /** All or nothing: a duplicate or invalid event rejects the whole batch. */
  appendEvents(runId: string, events: readonly RunEvent[]): Promise<void>;
  /** Ordered by seq. Null when the run does not exist. */
  getEvents(runId: string): Promise<RunEvent[] | null>;
  /** Newest first. */
  listRecent(limit: number): Promise<RunSummary[]>;
}

export type StorageErrorKind = "duplicate_run" | "duplicate_seq" | "run_not_found" | "invalid_event" | "backend";

export class StorageError extends Error {
  readonly kind: StorageErrorKind;

  constructor(kind: StorageErrorKind, message: string) {
    super(message);
    this.name = "StorageError";
    this.kind = kind;
  }
}

export const MAX_RECENT = 50;
const PREVIEW_CHARS = 120;

export function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return MAX_RECENT;
  return Math.min(MAX_RECENT, Math.max(1, Math.floor(limit)));
}

export function previewOf(policyText: string): string {
  return policyText.replace(/\s+/g, " ").trim().slice(0, PREVIEW_CHARS);
}

/** Checks a batch on its own: right run, valid seq, no seq repeated inside the batch. */
export function validateBatch(runId: string, events: readonly RunEvent[]): void {
  const seen = new Set<number>();
  for (const event of events) {
    if (event.runId !== runId) {
      throw new StorageError("invalid_event", `Event ${event.seq} belongs to run ${event.runId}, not ${runId}`);
    }
    if (!Number.isSafeInteger(event.seq) || event.seq < 0) {
      throw new StorageError("invalid_event", `Event seq must be a non-negative integer, got ${event.seq}`);
    }
    if (seen.has(event.seq)) {
      throw new StorageError("duplicate_seq", `Run ${runId} batch repeats seq ${event.seq}`);
    }
    seen.add(event.seq);
  }
}
