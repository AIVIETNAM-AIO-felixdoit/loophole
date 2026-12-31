import { describe, expect, it } from "vitest";
import { fetchWithTimeout } from "@/storage/supabase";

/** A fetch that only ends when its signal aborts. */
const hangingFetch = (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
  new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init?.signal?.reason), { once: true });
  });

describe("fetchWithTimeout", () => {
  it("aborts a request that does not answer in time", async () => {
    const started = Date.now();
    await expect(fetchWithTimeout(30, hangingFetch)("https://example.supabase.co/rest/v1/run_events")).rejects.toBeDefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("still honours the caller's own signal", async () => {
    const abort = new AbortController();
    const pending = fetchWithTimeout(10_000, hangingFetch)("https://example.supabase.co", { signal: abort.signal });
    abort.abort(new Error("caller cancelled"));
    await expect(pending).rejects.toThrow("caller cancelled");
  });

  it("passes the answer through when it arrives in time", async () => {
    const ok = async () => new Response("[]", { status: 200 });
    const response = await fetchWithTimeout(1000, ok)("https://example.supabase.co");
    expect(response.status).toBe(200);
  });
});
