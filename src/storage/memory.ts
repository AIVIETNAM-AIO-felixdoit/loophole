import type { RunEvent } from "@/orchestrator/events";
import {
  clampLimit, previewOf, StorageError, validateBatch, type NewRun, type RunStore, type RunSummary,
} from "@/storage/types";

interface StoredRun {
  run: NewRun;
  events: Map<number, RunEvent>;
  /** Insertion order, used to break ties between equal timestamps. */
  order: number;
}

/** Process-local store for development and tests. Data is lost on restart, and only the newest runs are kept. */
export function createMemoryRunStore(maxRuns = 100): RunStore {
  const runs = new Map<string, StoredRun>();
  let inserted = 0;

  return {
    durable: false,

    async countSince(iso) {
      const since = Date.parse(iso);
      return [...runs.values()].filter(({ run }) => Date.parse(run.createdAt) >= since).length;
    },

    async createRun(run) {
      if (runs.has(run.id)) throw new StorageError("duplicate_run", `Run ${run.id} already exists`);
      runs.set(run.id, { run: { ...run }, events: new Map(), order: inserted });
      inserted += 1;
      for (const oldest of runs.keys()) {
        if (runs.size <= maxRuns) break;
        runs.delete(oldest);
      }
    },

    async appendEvents(runId, events) {
      validateBatch(runId, events);
      const stored = runs.get(runId);
      if (!stored) throw new StorageError("run_not_found", `Run ${runId} does not exist`);
      for (const event of events) {
        if (stored.events.has(event.seq)) {
          throw new StorageError("duplicate_seq", `Run ${runId} already has seq ${event.seq}`);
        }
      }
      // Cloned so later mutation by the caller cannot rewrite history.
      for (const event of events) stored.events.set(event.seq, structuredClone(event));
    },

    async getEvents(runId) {
      const stored = runs.get(runId);
      if (!stored) return null;
      return [...stored.events.values()].sort((a, b) => a.seq - b.seq).map((event) => structuredClone(event));
    },

    async listRecent(limit) {
      const summaries: RunSummary[] = [...runs.values()]
        .sort((a, b) => Date.parse(b.run.createdAt) - Date.parse(a.run.createdAt) || b.order - a.order)
        .slice(0, clampLimit(limit))
        .map(({ run }) => ({ id: run.id, kind: run.kind, createdAt: run.createdAt, preview: previewOf(run.policyText) }));
      return summaries;
    },
  };
}
