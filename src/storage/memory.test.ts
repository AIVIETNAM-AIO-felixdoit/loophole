import { beforeEach, describe, expect, it } from "vitest";
import type { RunEvent } from "@/orchestrator/events";
import { createRunStoreFromEnv } from "@/storage/index";
import { createMemoryRunStore } from "@/storage/memory";
import { StorageError, type RunStore } from "@/storage/types";

function event(runId: string, seq: number): RunEvent {
  return { type: "phase", phase: "attacking", round: 1, runId, seq, at: "2026-12-31T08:00:00.000Z" };
}

async function storageError(promise: Promise<unknown>): Promise<StorageError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof StorageError) return error;
    throw error;
  }
  throw new Error("expected a rejection");
}

let store: RunStore;

beforeEach(async () => {
  store = createMemoryRunStore();
  await store.createRun({ id: "r1", kind: "store", policyText: "Returns  within\n30 days.", createdAt: "2026-12-31T08:00:00.000Z" });
});

describe("memory store ordering", () => {
  it("returns events sorted by seq whatever the append order", async () => {
    await store.appendEvents("r1", [event("r1", 2), event("r1", 0)]);
    await store.appendEvents("r1", [event("r1", 1)]);
    const events = await store.getEvents("r1");
    expect(events?.map((e) => e.seq)).toEqual([0, 1, 2]);
  });

  it("returns null for an unknown run and an empty list for a run with no events", async () => {
    expect(await store.getEvents("missing")).toBeNull();
    expect(await store.getEvents("r1")).toEqual([]);
  });

  it("lists newest runs first and honours the limit", async () => {
    await store.createRun({ id: "r2", kind: "expense", policyText: "Meals", createdAt: "2026-12-31T09:00:00.000Z" });
    await store.createRun({ id: "r3", kind: "store", policyText: "Coupons", createdAt: "2026-12-31T07:00:00.000Z" });
    const recent = await store.listRecent(2);
    expect(recent.map((r) => r.id)).toEqual(["r2", "r1"]);
    expect(recent[1].preview).toBe("Returns within 30 days.");
  });

  it("stores copies, so caller mutation does not change history", async () => {
    const original = event("r1", 0);
    await store.appendEvents("r1", [original]);
    original.seq = 99;
    const events = await store.getEvents("r1");
    events?.splice(0);
    expect((await store.getEvents("r1"))?.map((e) => e.seq)).toEqual([0]);
  });
});

describe("memory store duplicate seq", () => {
  it("rejects a seq that already exists and writes nothing from that batch", async () => {
    await store.appendEvents("r1", [event("r1", 0)]);
    const error = await storageError(store.appendEvents("r1", [event("r1", 1), event("r1", 0)]));
    expect(error.kind).toBe("duplicate_seq");
    expect((await store.getEvents("r1"))?.map((e) => e.seq)).toEqual([0]);
  });

  it("rejects a seq repeated inside one batch", async () => {
    const error = await storageError(store.appendEvents("r1", [event("r1", 3), event("r1", 3)]));
    expect(error.kind).toBe("duplicate_seq");
    expect(await store.getEvents("r1")).toEqual([]);
  });

  it("rejects events for another run, unknown runs and duplicate run ids", async () => {
    expect((await storageError(store.appendEvents("r1", [event("r2", 0)]))).kind).toBe("invalid_event");
    expect((await storageError(store.appendEvents("nope", [event("nope", 0)]))).kind).toBe("run_not_found");
    const again = store.createRun({ id: "r1", kind: "store", policyText: "x", createdAt: "2026-12-31T08:00:00.000Z" });
    expect((await storageError(again)).kind).toBe("duplicate_run");
  });
});

describe("createRunStoreFromEnv", () => {
  it("falls back to memory and refuses half a Supabase config", () => {
    expect(createRunStoreFromEnv({})).toBeDefined();
    expect(() => createRunStoreFromEnv({ SUPABASE_URL: "https://x.supabase.co" })).toThrow();
  });
});

describe("memory store limits", () => {
  it("keeps only the newest runs and counts them by time", async () => {
    const small = createMemoryRunStore(2);
    for (const hour of ["07", "08", "09"]) {
      await small.createRun({ id: hour, kind: "store", policyText: "x", createdAt: `2026-12-31T${hour}:00:00.000Z` });
    }
    expect(await small.getEvents("07")).toBeNull();
    expect(await small.getEvents("09")).toEqual([]);
    expect(await small.countSince("2026-12-31T08:30:00.000Z")).toBe(1);
  });
});
