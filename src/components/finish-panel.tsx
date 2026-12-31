"use client";

import { useState } from "react";
import Link from "next/link";
import { isUnreadable, outcomeSentence, plural } from "@/components/format";
import { buildRegressionSuite } from "@/components/sheet-model";
import type { RunView } from "@/lib/run-state";
import type { Transport } from "@/lib/use-run";

interface FinishPanelProps {
  view: RunView;
  transport: Transport;
  /** True on the saved-run page itself, so the panel offers to copy its own link instead of linking to it. */
  onSavedPage: boolean;
}

const BUTTON =
  "min-h-11 border-2 border-ink bg-ink px-4 py-2 font-semibold text-sheet hover:bg-ink/85 " +
  "disabled:cursor-not-allowed disabled:border-ink/50 disabled:bg-ink/50";
const QUIET = "min-h-11 border-2 border-ink px-4 py-2 font-semibold hover:bg-ink hover:text-sheet";

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The closing panel at the top of the left column: the result and the three things to take away. */
export function FinishPanel({ view, transport, onSavedPage }: FinishPanelProps) {
  const [message, setMessage] = useState("");
  const outcome = outcomeSentence(view, transport);
  if (outcome === null) return null;
  if (isUnreadable(view)) {
    return (
      <section aria-labelledby="finish-title" className="border-l-8 border-ink bg-sheet px-5 py-4 sm:px-6">
        <h2 id="finish-title" className="text-xl font-bold">
          {outcome}
        </h2>
        <p className="mt-1">{view.error}</p>
      </section>
    );
  }

  const changed = view.currentText !== view.originalText;
  const href = view.runId && view.saved && (onSavedPage || transport === "finished") ? `/runs/${view.runId}` : null;

  const copy = async (text: string, done: string, fallback: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(done);
    } catch {
      setMessage(fallback);
    }
  };

  const download = () => {
    const suite = buildRegressionSuite(view);
    downloadJson(`loophole-tests-${view.runId ?? "run"}.json`, suite);
    setMessage(`Downloaded ${plural(suite.cases.length, "test case", "test cases")}.`);
  };

  return (
    <section aria-labelledby="finish-title" className="border-l-8 border-ink bg-sheet px-5 py-4 sm:px-6">
      <h2 id="finish-title" className="text-xl font-bold">
        {outcome}
      </h2>
      <p className="mt-1 text-sm">
        {changed
          ? "The fixed policy has the new wording in place. The tests file lets the replay command try every trick again on a later version."
          : "No wording changed. The tests file still lists every loophole found, so the replay command can try them on a later version."}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          className={BUTTON}
          disabled={!changed}
          onClick={() =>
            void copy(
              view.currentText,
              "The fixed policy is on your clipboard.",
              "Could not reach the clipboard. Open \u201CShow the whole fixed policy\u201D under Before and after, and copy it by hand.",
            )
          }
        >
          Copy fixed policy
        </button>
        <button type="button" className={BUTTON} disabled={view.exploits.length === 0} onClick={download}>
          Download tests
        </button>
        {onSavedPage && (
          <button
            type="button"
            className={QUIET}
            onClick={() =>
              void copy(
                window.location.href,
                "The link to this run is on your clipboard.",
                "Could not reach the clipboard. Copy the link from the address bar.",
              )
            }
          >
            Copy the link
          </button>
        )}
      </div>
      {href && (
        <p className="mt-3 text-sm">
          {onSavedPage ? (
            "This is the saved run. Anyone with the link can read it."
          ) : (
            <>
              <Link href={href} className="font-semibold underline underline-offset-2">
                Open the saved run
              </Link>{" "}
              to share it. Anyone with the link can read it.
            </>
          )}
        </p>
      )}
      <p role="status" className="mt-1 min-h-5 text-sm font-semibold">
        {message}
      </p>
    </section>
  );
}
