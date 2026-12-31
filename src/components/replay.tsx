"use client";

import { useState } from "react";
import type { ParamName, PolicyModel, Step } from "@/engine/types";
import { PARAM_LABELS, receiptLines, signedMoney } from "@/components/format";
import { describeAction, type PlanNames } from "@/components/names";
import { paramOf } from "@/lib/run-state";

interface ReplayProps {
  steps: Step[];
  /** Policy model the exploit ran against, used to quote the deciding clause. */
  model: PolicyModel | null;
  names: PlanNames;
}

function decidingClause(model: PolicyModel | null, name: ParamName | null): string {
  if (name === null) return "No clause applies to this step.";
  const quote = paramOf(model, name)?.quote;
  return quote ? `\u201C${quote}\u201D` : `Your policy says nothing about the ${PARAM_LABELS[name]}.`;
}

const BUTTON =
  "min-h-10 border-2 border-ink px-3 py-1.5 text-sm font-semibold hover:bg-ink hover:text-sheet disabled:cursor-not-allowed disabled:border-ink/40 disabled:text-ink/60 disabled:hover:bg-transparent";

/** Walks through the simulator's trace one step at a time. */
export function Replay({ steps, model, names }: ReplayProps) {
  const lines = receiptLines(steps);
  const [shown, setShown] = useState(Math.min(1, lines.length));
  const visible = lines.slice(0, shown);
  const latest = visible[visible.length - 1];

  if (lines.length === 0) return <p className="mt-3 text-sm">The simulator recorded no steps for this loophole.</p>;

  return (
    <div className="mt-3 border-t-2 border-dashed border-ink/40 pt-3">
      <h4 className="text-base font-semibold">Step-by-step replay</h4>
      <ol className="mt-2 space-y-3">
        {visible.map(({ step, balance }) => (
          <li key={step.index} className="border-l-4 border-ink/25 pl-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold">
                Step {step.index + 1}, day {step.day}: {describeAction(step.action, names)}
              </p>
              <p className="tabular-nums">
                Balance <span className="font-semibold">{signedMoney(balance)}</span>
              </p>
            </div>
            <p className="text-sm">
              <span className="font-semibold">{step.accepted ? "Accepted." : "Refused."}</span> {names.text(step.reason)}
            </p>
            <p className="text-sm">Decided by: {decidingClause(model, step.decidedBy)}</p>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">
        {latest
          ? `Step ${latest.step.index + 1}: ${latest.step.accepted ? "accepted" : "refused"}. ${names.text(latest.step.reason)}`
          : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={shown >= lines.length} onClick={() => setShown((n) => n + 1)}>
          Next step
        </button>
        <button type="button" className={BUTTON} disabled={shown >= lines.length} onClick={() => setShown(lines.length)}>
          Show all steps
        </button>
        <button type="button" className={BUTTON} disabled={shown <= 1} onClick={() => setShown(1)}>
          Start over
        </button>
      </div>
      <p className="mt-2 text-sm">
        Showing {shown} of {lines.length} steps. Balance is what the person has gained so far, gifts included.
      </p>
    </div>
  );
}
