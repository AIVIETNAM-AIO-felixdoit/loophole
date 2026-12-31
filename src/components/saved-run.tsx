"use client";

import { useState } from "react";
import Link from "next/link";
import type { RunEvent } from "@/orchestrator/events";
import { Board } from "@/components/board";
import { Notices } from "@/components/notices";
import { reduceEvents } from "@/lib/run-state";
import type { Transport } from "@/lib/use-run";

/** A finished run rebuilt from its stored events. Nothing animates on load. */
export function SavedRun({ events }: { events: RunEvent[] }) {
  const [view] = useState(() => reduceEvents(events));
  const [attemptsText, setAttemptsText] = useState(String(Math.max(1, view.attemptsPerYear)));
  const unfinished = view.status === "running" || view.status === "idle";
  const transport: Transport = unfinished ? "error" : "finished";
  const error = unfinished ? "This run was saved before it finished, so it shows only what was found up to that point." : null;

  return (
    <Board
      view={view}
      transport={transport}
      attemptsText={attemptsText}
      onAttemptsText={setAttemptsText}
      kind={view.kind ?? "store"}
      animate={false}
      onSavedPage
      controls={
        <div className="flex flex-wrap items-center justify-between gap-3 bg-sheet/60 px-4 py-3 sm:px-5">
          <p className="font-semibold">Saved run</p>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center border-2 border-ink px-4 py-2 font-semibold hover:bg-ink hover:text-sheet"
          >
            Check another policy
          </Link>
        </div>
      }
      notices={<Notices view={view} transport={transport} error={error} />}
    />
  );
}
