import type { ReactNode } from "react";
import { isUnreadable } from "@/components/format";
import type { RunView } from "@/lib/run-state";
import type { Transport } from "@/lib/use-run";

interface NoticesProps {
  view: RunView;
  transport: Transport;
  error: string | null;
  /** Shown on error and cancelled notices. Omit on saved runs. */
  onRetry?: () => void;
}

function Notice({ title, children, alert = false }: { title: string; children: ReactNode; alert?: boolean }) {
  return (
    <div role={alert ? "alert" : undefined} className="border-l-4 border-ink bg-sheet px-4 py-3">
      <p className="font-semibold">{title}</p>
      <div className="mt-1 space-y-2 text-sm">{children}</div>
    </div>
  );
}

function RetryButton({ onRetry }: { onRetry?: () => void }) {
  if (!onRetry) return null;
  return (
    <button type="button" onClick={onRetry} className="min-h-10 border-2 border-ink px-3 py-1.5 font-semibold hover:bg-ink hover:text-sheet">
      Run the check again
    </button>
  );
}

export function Notices({ view, transport, error, onRetry }: NoticesProps) {
  const items: ReactNode[] = [];

  if (view.modelUnavailable) {
    items.push(
      <Notice key="model" title="Running without a model">
        <p>
          This check is running without the AI model, so a built-in search, a keyword reader and template fixes are doing the work.
          It may find fewer loopholes. Every loophole shown is still proven by the simulator.
        </p>
        <p>Reason given: {view.modelUnavailable}</p>
      </Notice>,
    );
  }

  if (transport === "error" && error) {
    items.push(
      <Notice key="error" title="The check did not finish" alert>
        <p>{error}</p>
        <RetryButton onRetry={onRetry} />
      </Notice>,
    );
  } else if (view.status === "failed" && !isUnreadable(view)) {
    items.push(
      <Notice key="failed" title="The check stopped early" alert>
        <p>{view.error ?? "Something went wrong on the server."} Loopholes found before it stopped are still shown.</p>
        <RetryButton onRetry={onRetry} />
      </Notice>,
    );
  } else if (transport === "cancelled") {
    items.push(
      <Notice key="cancelled" title="You stopped the check">
        <p>What was found before you stopped is still shown. Fixes that were being tested were not applied.</p>
        <RetryButton onRetry={onRetry} />
      </Notice>,
    );
  }

  if (view.droppedQuotes.length > 0) {
    items.push(
      <Notice key="dropped" title="Some rules were ignored">
        <p>
          These quotes did not match your text word for word, so the simulator treats those topics as not covered by the
          policy.
        </p>
        <ul className="list-disc pl-5">
          {view.droppedQuotes.map((quote, i) => (
            <li key={`${i}-${quote}`} className="[overflow-wrap:anywhere]">
              {`\u201C${quote}\u201D`}
            </li>
          ))}
        </ul>
      </Notice>,
    );
  }

  if (items.length === 0) return null;
  return <div className="space-y-3">{items}</div>;
}
