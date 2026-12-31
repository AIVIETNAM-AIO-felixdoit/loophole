"use client";

import { useId, useState } from "react";
import type { PolicyKind } from "@/engine/types";
import type { SamplePolicy } from "@/orchestrator/samples";
import { Board } from "@/components/board";
import { count } from "@/components/format";
import { Notices } from "@/components/notices";
import { MAX_POLICY_CHARS, MIN_POLICY_CHARS, parseAttempts } from "@/components/palette";
import { OWN_POLICY, PolicyControls } from "@/components/policy-controls";
import { useRun } from "@/lib/use-run";

function startHint(text: string): string | null {
  const length = text.trim().length;
  if (length < MIN_POLICY_CHARS) return `Write or paste at least ${MIN_POLICY_CHARS} characters of policy first.`;
  if (length > MAX_POLICY_CHARS) return `The policy is ${count(length)} characters. Keep it under ${count(MAX_POLICY_CHARS)}.`;
  return null;
}

export function Workbench({ samples }: { samples: readonly SamplePolicy[] }) {
  const first = samples[0];
  const [choice, setChoice] = useState<string>(first?.id ?? OWN_POLICY);
  // Edits are kept per choice, so switching samples never throws work away.
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = { [OWN_POLICY]: "" };
    for (const s of samples) initial[s.id] = s.text;
    return initial;
  });
  const [ownKind, setOwnKind] = useState<PolicyKind>("store");
  const [attemptsText, setAttemptsText] = useState(String(first?.attemptsPerYear ?? 100));
  const { view, transport, error, start, cancel, reset } = useRun();
  const editorId = useId();

  const sample = samples.find((s) => s.id === choice);
  const text = drafts[choice] ?? "";
  const kind = sample?.kind ?? ownKind;
  const running = transport === "connecting" || transport === "streaming";
  const editing = transport === "idle";
  const hint = startHint(text);

  const chooseSample = (id: string) => {
    setChoice(id);
    const next = samples.find((s) => s.id === id);
    if (next) setAttemptsText(String(next.attemptsPerYear));
  };

  const run = () => {
    if (startHint(text)) return;
    start({ policyText: text, kind, attemptsPerYear: Math.max(1, parseAttempts(attemptsText)) });
  };

  const editor = (
    <div className="bg-sheet px-5 py-5 sm:px-8 sm:py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <label htmlFor={editorId} className="font-semibold">
          {sample ? `${sample.title} policy, ready to edit` : "Paste your policy"}
        </label>
        {sample && text !== sample.text && (
          <button
            type="button"
            onClick={() => setDrafts((d) => ({ ...d, [choice]: sample.text }))}
            className="text-sm font-semibold underline underline-offset-2"
          >
            Undo my edits
          </button>
        )}
      </div>
      <textarea
        id={editorId}
        value={text}
        onChange={(e) => {
          const value = e.target.value;
          setDrafts((d) => ({ ...d, [choice]: value }));
        }}
        aria-describedby={`${editorId}-count`}
        spellCheck
        rows={16}
        placeholder="Paste the policy exactly as your customers or staff see it."
        className="mt-2 block min-h-80 w-full resize-y border-2 border-desk bg-sheet px-3 py-3 text-[1.0625rem] leading-[1.9] placeholder:text-ink-soft focus:border-ink"
      />
      <p id={`${editorId}-count`} className="mt-1 text-sm tabular-nums">
        {count(text.length)} of {count(MAX_POLICY_CHARS)} characters
      </p>
    </div>
  );

  return (
    <Board
      view={view}
      transport={transport}
      attemptsText={attemptsText}
      onAttemptsText={setAttemptsText}
      kind={kind}
      animate
      fallbackText={text}
      editor={editing ? editor : undefined}
      controls={
        <PolicyControls
          samples={samples}
          choice={choice}
          onChoice={chooseSample}
          kind={kind}
          onKind={setOwnKind}
          running={running}
          editing={editing}
          canStart={hint === null}
          startHint={hint}
          onStart={run}
          onStop={cancel}
          onEdit={reset}
        />
      }
      notices={<Notices view={view} transport={transport} error={error} onRetry={run} />}
    />
  );
}
