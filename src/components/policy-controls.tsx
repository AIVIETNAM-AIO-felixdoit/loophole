"use client";

import { useId } from "react";
import type { PolicyKind } from "@/engine/types";
import type { SamplePolicy } from "@/orchestrator/samples";

export const OWN_POLICY = "own";

interface PolicyControlsProps {
  samples: readonly SamplePolicy[];
  choice: string;
  onChoice: (id: string) => void;
  kind: PolicyKind;
  onKind: (kind: PolicyKind) => void;
  running: boolean;
  /** True while the editor is showing, so the policy can still be changed. */
  editing: boolean;
  canStart: boolean;
  startHint: string | null;
  onStart: () => void;
  onStop: () => void;
  onEdit: () => void;
}

const CHOICE =
  "flex min-h-11 cursor-pointer items-center border-2 border-ink px-2.5 py-1.5 text-[0.95rem] font-semibold " +
  "has-[:checked]:bg-ink has-[:checked]:text-sheet has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 " +
  "has-[:focus-visible]:outline-ink has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60";

const PRIMARY =
  "min-h-12 shrink-0 border-2 border-ink bg-ink px-5 py-2 text-lg font-bold text-sheet hover:bg-ink/85 " +
  "disabled:cursor-not-allowed disabled:border-ink/50 disabled:bg-ink/50";
const SECONDARY =
  "min-h-12 shrink-0 border-2 border-ink bg-transparent px-5 py-2 text-lg font-bold hover:bg-ink hover:text-sheet";

export function PolicyControls(props: PolicyControlsProps) {
  const { samples, choice, onChoice, kind, onKind, running, editing, canStart, startHint, onStart, onStop, onEdit } = props;
  const baseId = useId();
  const locked = running || !editing;
  const showHint = startHint !== null && editing && !running;
  const options = [...samples.map((s) => ({ id: s.id, title: s.title })), { id: OWN_POLICY, title: "Your own policy" }];

  return (
    <div className="flex flex-col gap-2 bg-sheet/60 px-4 py-3 sm:px-5">
      {/* Sample choice and the main button share one row when there is room. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <fieldset disabled={locked} className="min-w-0">
          <legend className="sr-only">Start from a sample or paste your own</legend>
          <div className="flex flex-wrap gap-2">
            {options.map((option) => (
              <label key={option.id} className={CHOICE}>
                <input
                  type="radio"
                  name={`${baseId}-sample`}
                  value={option.id}
                  checked={choice === option.id}
                  onChange={() => onChoice(option.id)}
                  className="sr-only"
                />
                {option.title}
              </label>
            ))}
          </div>
        </fieldset>
        {/* One element for all three states, so keyboard focus survives the run starting and ending. */}
        <button
          type="button"
          onClick={running ? onStop : editing ? onStart : onEdit}
          disabled={editing && !running && !canStart}
          aria-describedby={showHint ? `${baseId}-hint` : undefined}
          className={`self-start lg:self-auto ${running || editing ? PRIMARY : SECONDARY}`}
        >
          {running ? "Stop the check" : editing ? "Find the loopholes" : "Edit the policy"}
        </button>
      </div>

      {choice === OWN_POLICY && editing && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label htmlFor={`${baseId}-kind`} className="font-semibold">
            What the policy covers
          </label>
          <select
            id={`${baseId}-kind`}
            value={kind}
            disabled={running}
            onChange={(e) => onKind(e.target.value === "expense" ? "expense" : "store")}
            className="min-h-11 w-full max-w-xs border-2 border-ink bg-sheet px-3 py-2"
          >
            <option value="store">Shop returns, coupons and referrals</option>
            <option value="expense">Staff travel and expense claims</option>
          </select>
        </div>
      )}

      {choice === OWN_POLICY && editing && (
        <p className="text-sm">
          The text goes to an AI model and is saved with the run. Anyone with the run&apos;s link can read it, so leave out anything confidential.
        </p>
      )}

      {showHint && (
        <p id={`${baseId}-hint`} className="text-sm">
          {startHint}
        </p>
      )}
    </div>
  );
}
