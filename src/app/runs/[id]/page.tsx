import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { z } from "zod";
import { SavedRun } from "@/components/saved-run";
import type { RunEvent } from "@/orchestrator/events";
import { getRunStore } from "@/storage";

const idSchema = z.uuid();

type Loaded = { ok: true; events: RunEvent[] } | { ok: false; title: string; detail: string };

async function load(id: string): Promise<Loaded> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return { ok: false, title: "That link is not a saved run", detail: "Check that the whole link was copied." };
  }
  try {
    const events = await getRunStore().getEvents(parsed.data);
    if (!events || events.length === 0) {
      return {
        ok: false,
        title: "We could not find that run",
        detail: "It may have been made on a server that keeps runs only in memory, and that server has since restarted.",
      };
    }
    return { ok: true, events };
  } catch {
    return { ok: false, title: "Saved runs are unavailable right now", detail: "Try the link again in a few minutes." };
  }
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[90rem] px-3 pb-16 sm:px-6">
      <div className="max-w-2xl bg-sheet px-5 py-6 sm:px-8">
        <h2 className="text-xl font-semibold">{title}</h2>
        <div className="mt-2 space-y-3">{children}</div>
      </div>
    </div>
  );
}

async function SavedRunLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await load(id);
  if (!result.ok) {
    return (
      <Message title={result.title}>
        <p>{result.detail}</p>
        <p>
          <Link href="/" className="font-semibold underline underline-offset-2">
            Check a policy
          </Link>
        </p>
      </Message>
    );
  }
  return <SavedRun events={result.events} />;
}

export default function SavedRunPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <h1 className="sr-only">Saved loophole check</h1>
      <Suspense
        fallback={
          <Message title="Loading the saved run">
            <p>This takes a moment.</p>
          </Message>
        }
      >
        <SavedRunLoader params={params} />
      </Suspense>
    </>
  );
}
