import { describe, expect, it } from "vitest";
import type { RunEvent } from "@/orchestrator/events";
import { createMemoryRunStore } from "@/storage/memory";
import { CANCELLED_MESSAGE, createRunRecorder } from "@/storage/recorder";
import { StorageError, type NewRun, type RunStore } from "@/storage/types";

const RUN: NewRun = { id: "r1", kind: "store", policyText: "Returns within 30 days.", createdAt: "2026-12-31T08:00:00.000Z" };

function phase(seq: number): RunEvent {
  return { type: "phase", phase: "attacking", round: 1, runId: RUN.id, seq, at: "2026-12-31T08:00:00.000Z" };
}

function finished(seq: number): RunEvent {
  return {
    type: "run_failed",
    message: "done",
    runId: RUN.id,
    seq,
    at: "2026-12-31T08:00:00.000Z",
  };
}

/** Memory store with hooks around appendEvents. */
function spyStore(before?: (call: number, events: readonly RunEvent[]) => Promise<void>) {
  const inner = createMemoryRunStore();
  const batches: number[][] = [];
  let calls = 0;
  const store: RunStore = {
    durable: false,
    countSince: (iso) => inner.countSince(iso),
    createRun: (run) => inner.createRun(run),
    async appendEvents(runId, events) {
      calls++;
      if (before) await before(calls, events);
      await inner.appendEvents(runId, events);
      batches.push(events.map((e) => e.seq));
    },
    getEvents: (runId) => inner.getEvents(runId),
    listRecent: (limit) => inner.listRecent(limit),
  };
  return { store, batches, calls: () => calls };
}

const quiet = { log: () => undefined };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise<void>(() => undefined);

describe("createRunRecorder", () => {
  it("batches events instead of writing one at a time", async () => {
    const { store, batches } = spyStore();
    const recorder = createRunRecorder(store, RUN, { ...quiet, flushMs: 20 });
    for (let i = 0; i < 5; i++) recorder.save(phase(i));
    await sleep(60);
    recorder.save(phase(5));
    recorder.save(finished(6));
    await recorder.close();
    expect(batches).toEqual([[0, 1, 2, 3, 4], [5, 6]]);
    expect((await store.getEvents(RUN.id))?.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("retries a timed-out write once", async () => {
    const { store, calls } = spyStore((call) => (call === 1 ? never() : Promise.resolve()));
    const recorder = createRunRecorder(store, RUN, { ...quiet, flushMs: 5, writeTimeoutMs: 20 });
    recorder.save(phase(0));
    recorder.save(finished(1));
    await recorder.close();
    expect(calls()).toBe(2);
    expect((await store.getEvents(RUN.id))?.map((e) => e.seq)).toEqual([0, 1]);
  });

  it("treats a duplicate on the retry as a write that landed", async () => {
    const inner = createMemoryRunStore();
    let calls = 0;
    const store: RunStore = {
    durable: false,
    countSince: (iso) => inner.countSince(iso),
      createRun: (run) => inner.createRun(run),
      async appendEvents(runId, events) {
        calls++;
        await inner.appendEvents(runId, events);
        // The first write lands, but its answer never arrives.
        if (calls === 1) await never();
      },
      getEvents: (runId) => inner.getEvents(runId),
      listRecent: (limit) => inner.listRecent(limit),
    };
    const logs: string[] = [];
    const recorder = createRunRecorder(store, RUN, { log: (m) => logs.push(m), flushMs: 5, writeTimeoutMs: 20 });
    recorder.save(phase(0));
    recorder.save(phase(1));
    await sleep(10);
    recorder.save(finished(2));
    await recorder.close();
    expect(calls).toBe(3);
    expect((await store.getEvents(RUN.id))?.map((e) => e.seq)).toEqual([0, 1, 2]);
    expect(logs.some((m) => m.includes("stopped"))).toBe(false);
  });

  it("stops after a batch fails twice, so stored events stay a gapless prefix", async () => {
    const { store } = spyStore((call) => (call <= 2 ? Promise.reject(new StorageError("backend", "boom")) : Promise.resolve()));
    const recorder = createRunRecorder(store, RUN, { ...quiet, flushMs: 5 });
    recorder.save(phase(0));
    await sleep(30);
    recorder.save(phase(1));
    recorder.save(finished(2));
    await recorder.close();
    expect(await store.getEvents(RUN.id)).toEqual([]);
  });

  it("records a final cancelled event with the next seq when the client leaves", async () => {
    const { store } = spyStore();
    const recorder = createRunRecorder(store, RUN, { ...quiet, flushMs: 5 });
    recorder.save(phase(0));
    recorder.save(phase(1));
    await recorder.cancel();
    const events = (await store.getEvents(RUN.id)) ?? [];
    expect(events.map((e) => e.seq)).toEqual([0, 1, 2]);
    const last = events[2];
    expect(last.type === "run_failed" && last.message).toBe(CANCELLED_MESSAGE);
  });

  it("adds nothing on cancel when the run already ended", async () => {
    const { store } = spyStore();
    const recorder = createRunRecorder(store, RUN, { ...quiet, flushMs: 5 });
    recorder.save(phase(0));
    recorder.save(finished(1));
    await recorder.cancel();
    expect((await store.getEvents(RUN.id))?.map((e) => e.seq)).toEqual([0, 1]);
  });

  it("never holds close() longer than the wait limit", async () => {
    const hanging: RunStore = { durable: false, countSince: async () => 0, createRun: never, appendEvents: never, getEvents: async () => null, listRecent: async () => [] };
    const recorder = createRunRecorder(hanging, RUN, { ...quiet, flushMs: 5, writeTimeoutMs: 1000, closeWaitMs: 40 });
    recorder.save(phase(0));
    const started = Date.now();
    await recorder.close();
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("does nothing without a store", async () => {
    const recorder = createRunRecorder(null, RUN);
    recorder.save(phase(0));
    await expect(recorder.cancel()).resolves.toBeUndefined();
  });
});
