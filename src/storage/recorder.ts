import type { RunEvent } from "@/orchestrator/events";
import { StorageError, type NewRun, type RunStore } from "@/storage/types";

export const RECORDER_DEFAULTS = {
  /** Buffered events are written this long after the first one arrives. */
  flushMs: 500,
  /** Each write gives up after this long, then is retried once. */
  writeTimeoutMs: 5000,
  /** close() and cancel() return after this long even if writes are still running. */
  closeWaitMs: 5000,
} as const;

export const CANCELLED_MESSAGE = "The run was cancelled because the page was closed.";

export interface RecorderOptions {
  flushMs?: number;
  writeTimeoutMs?: number;
  closeWaitMs?: number;
  now?: () => number;
  log?: (message: string) => void;
}

export interface RunRecorder {
  /** Buffers an event. Never throws and never waits. */
  save(event: RunEvent): void;
  /** Writes what is buffered and stops accepting events. Resolves within closeWaitMs. */
  close(): Promise<void>;
  /** The client left: records a final run_failed "cancelled" event unless the run already ended, then closes. */
  cancel(): Promise<void>;
}

const NOOP: RunRecorder = { save() {}, close: async () => {}, cancel: async () => {} };

class WriteTimeout extends Error {
  constructor(ms: number) {
    super(`no answer within ${ms} ms`);
    this.name = "WriteTimeout";
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new WriteTimeout(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function describe(err: unknown): string {
  if (err instanceof StorageError) return `${err.kind}: ${err.message}`;
  return err instanceof Error ? err.name : "unknown error";
}

const isTerminal = (event: RunEvent) => event.type === "run_finished" || event.type === "run_failed";

/**
 * Saves a run's events in batches, in order, without blocking or failing the stream.
 * A batch that fails twice stops all later writes, so the stored events stay a gapless prefix.
 */
export function createRunRecorder(store: RunStore | null, run: NewRun, options: RecorderOptions = {}): RunRecorder {
  if (!store) return NOOP;
  const target: RunStore = store;
  const flushMs = options.flushMs ?? RECORDER_DEFAULTS.flushMs;
  const writeTimeoutMs = options.writeTimeoutMs ?? RECORDER_DEFAULTS.writeTimeoutMs;
  const closeWaitMs = options.closeWaitMs ?? RECORDER_DEFAULTS.closeWaitMs;
  const now = options.now ?? Date.now;
  const log = options.log ?? ((message: string) => console.error(message));

  let buffer: RunEvent[] = [];
  let lastSeq = -1;
  let ended = false;
  let closed = false;
  let broken = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function writeTwice(op: () => Promise<void>, what: string): Promise<boolean> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await withTimeout(op(), writeTimeoutMs);
        return true;
      } catch (err) {
        // A timed-out first try may have landed. Writes are atomic, so a duplicate on the retry means it did.
        const landed = err instanceof StorageError && (err.kind === "duplicate_seq" || err.kind === "duplicate_run");
        if (attempt === 2 && landed) return true;
        log(`Run store ${what} for run ${run.id} failed (try ${attempt} of 2): ${describe(err)}`);
      }
    }
    return false;
  }

  function enqueue(op: () => Promise<void>, what: string) {
    chain = chain.then(async () => {
      if (broken) return;
      if (!(await writeTwice(op, what))) {
        broken = true;
        log(`Run store writes for run ${run.id} stopped; later events are not saved.`);
      }
    });
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    enqueue(() => target.appendEvents(run.id, batch), `write of ${batch.length} event(s)`);
  }

  function save(event: RunEvent) {
    if (closed) return;
    buffer.push(event);
    lastSeq = Math.max(lastSeq, event.seq);
    if (isTerminal(event)) {
      ended = true;
      flush();
    } else if (!timer) {
      timer = setTimeout(flush, flushMs);
    }
  }

  async function close() {
    closed = true;
    flush();
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<boolean>((resolve) => {
      waitTimer = setTimeout(() => resolve(true), closeWaitMs);
    });
    const timedOut = await Promise.race([chain.then(() => false), gaveUp]);
    clearTimeout(waitTimer);
    if (timedOut) log(`Run store writes for run ${run.id} still running after ${closeWaitMs} ms; not waiting.`);
  }

  enqueue(() => target.createRun(run), "create run");

  return {
    save,
    close,
    async cancel() {
      if (!closed && !ended) {
        save({ type: "run_failed", message: CANCELLED_MESSAGE, runId: run.id, seq: lastSeq + 1, at: new Date(now()).toISOString() });
      }
      await close();
    },
  };
}
