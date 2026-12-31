import { z } from "zod";
import { createGenerator, systemClock, systemSleep, type StructuredGenerator } from "@/llm/generate";
import { selectProvider } from "@/llm/select";
import { checkRunRequest, clientIp, getRunLimiters, MODEL_CAP_REASON, RATE_LIMITS, takeModelRun } from "@/lib/rate-limit";
import { runPipeline } from "@/orchestrator/run";
import { MAX_POLICY_CHARS } from "@/orchestrator/schemas";
import { getRunStore, type RunStore } from "@/storage";
import { createRunRecorder } from "@/storage/recorder";

// Node.js is the default runtime. With cacheComponents enabled, Next.js rejects an explicit
// `runtime` export (even "nodejs"), so it is deliberately left out.
export const maxDuration = 300;

const bodySchema = z.object({
  kind: z.enum(["store", "expense"]),
  policyText: z.string().trim().min(20).max(MAX_POLICY_CHARS),
  attemptsPerYear: z.number().int().min(1).max(1_000_000),
});

function createModel(): StructuredGenerator | null {
  try {
    const provider = selectProvider();
    if (!provider) return null;
    return createGenerator({ provider, clock: systemClock, sleep: systemSleep, random: Math.random });
  } catch (err) {
    console.error("Model provider misconfigured; running without a model:", err instanceof Error ? err.name : "error");
    return null;
  }
}

function safeStore(): RunStore | null {
  try {
    return getRunStore();
  } catch {
    console.error("Run store unavailable; events will not be saved.");
    return null;
  }
}

/** True when all instances together are past the hourly cap. A store that cannot answer does not block runs. */
async function overallCapReached(store: RunStore | null): Promise<boolean> {
  if (!store?.durable) return false;
  try {
    return (await store.countSince(new Date(Date.now() - RATE_LIMITS.windowMs).toISOString())) >= RATE_LIMITS.modelRunsOverall;
  } catch {
    console.error("Could not count recent runs; only the per-instance cap applies.");
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Body must be JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
    return Response.json({ error: "Invalid request body.", issues }, { status: 400 });
  }

  const limiters = getRunLimiters();
  const limit = checkRunRequest(limiters, clientIp(request.headers));
  if (!limit.ok) {
    return Response.json(
      { error: "Too many runs from this address. Try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  // Past a cap the run still happens, just without a model.
  const store = safeStore();
  let model = createModel();
  let noModelReason: string | undefined;
  if (model && (!takeModelRun(limiters) || (await overallCapReached(store)))) {
    model = null;
    noModelReason = MODEL_CAP_REASON;
  }

  const { kind, policyText, attemptsPerYear } = parsed.data;
  const runId = crypto.randomUUID();
  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });

  const recorder = createRunRecorder(store, { id: runId, kind, policyText, createdAt: new Date().toISOString() });
  // The memory store keeps a run only on this instance, which is enough for a link in development.
  const saved = store !== null && (store.durable || process.env.NODE_ENV === "development");
  const events = runPipeline({ runId, kind, policyText, attemptsPerYear, saved, deps: { model, noModelReason }, signal: abort.signal });
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) {
          // The page was closed: the stream is already cancelled, so only the saved run needs an ending.
          if (abort.signal.aborted) {
            await recorder.cancel();
            return;
          }
          // Bounded: the recorder stops waiting after 5 s.
          await recorder.close();
          controller.close();
          return;
        }
        recorder.save(next.value);
        controller.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));
      } catch (err) {
        console.error(`Run ${runId} stream failed:`, err instanceof Error ? err.name : "unknown error");
        await recorder.close();
        controller.error(new Error("The run stream failed."));
      }
    },
    async cancel() {
      abort.abort();
      await events.return(undefined);
      await recorder.cancel();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Run-Id": runId,
    },
  });
}
