"use client";

import { AGENTS, INVARIANT_LABELS, money, PARAM_LABELS, receiptLines } from "@/components/format";
import { describeAction, namesFor, planTitle, type PlanNames } from "@/components/names";
import { Replay } from "@/components/replay";
import type { ExploitView } from "@/lib/run-state";

interface SlipProps {
  view: ExploitView;
  n: number;
  /** Whole slip shown. Closed slips start folded down to one line. */
  expanded: boolean;
  onExpand: () => void;
  replayOpen: boolean;
  onToggleReplay: () => void;
  /** True once the run has ended, so an unfixed loophole reads as still open. */
  settled: boolean;
  domId: string;
}

function fixState(view: ExploitView, settled: boolean): string {
  if (view.state === "closed") return "Closed";
  if (view.state === "patching") return `Testing a fix, try ${Math.max(1, view.attempts)}`;
  return settled ? "Still open" : "Open";
}

function Amounts({ pays, gets, accepted }: { pays: number; gets: number; accepted: boolean }) {
  if (!accepted) return <span>refused</span>;
  if (pays === 0 && gets === 0) return <span>{money(0)}</span>;
  return (
    <span className="flex flex-col items-end">
      {pays > 0 && <span>{`\u2212${money(pays)}`}</span>}
      {gets > 0 && <span>{`+${money(gets)}`}</span>}
    </span>
  );
}

export function slipNames(view: ExploitView): PlanNames {
  const { steps, plan } = view.exploit;
  return namesFor(steps.length > 0 ? steps.map((s) => s.action) : plan.actions);
}

function SlipBody({ view, names, settled, replayOpen, onToggleReplay, domId }: Omit<SlipProps, "n" | "expanded" | "onExpand"> & { names: PlanNames }) {
  const { exploit } = view;
  const lines = receiptLines(exploit.steps);
  const firstParam = exploit.violation.params[0];
  const agent = AGENTS[exploit.foundBy];
  const replayId = `${domId}-replay`;
  return (
    <>
      <p className="mt-1 text-sm">
        Found by the {agent.name}, who {agent.role}, in round {view.round}.
        {exploit.foundBy !== "fuzzer" && <> Its idea: {"\u201C"}{planTitle(exploit.plan.title, names)}{"\u201D"}.</>}
      </p>
      <ul className="stretch-condensed mt-3 border-y-2 border-dashed border-ink/40 py-2 text-[0.95rem] tabular-nums">
        {lines.map(({ step, pays, gets }) => (
          <li key={step.index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-0.5">
            <span className={`[overflow-wrap:anywhere] ${step.accepted ? "" : "line-through decoration-1"}`}>
              {describeAction(step.action, names)}
            </span>
            <Amounts pays={pays} gets={gets} accepted={step.accepted} />
          </li>
        ))}
      </ul>
      <p className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
        <span className="font-semibold">Loss to you per attempt</span>
        <span className="stretch-expanded text-xl font-black text-stamp tabular-nums">{money(exploit.violation.loss)}</span>
      </p>
      <p className="mt-2 text-sm">{names.text(exploit.violation.explanation)}</p>
      <p className="mt-2 text-sm [overflow-wrap:anywhere]">
        {view.clause
          ? `Gap in: \u201C${view.clause}\u201D`
          : `Your policy says nothing about the ${firstParam ? PARAM_LABELS[firstParam] : "situation this uses"}.`}
      </p>

      {view.state === "closed" && (
        <div className="mt-3 bg-pink px-3 py-2 text-sm">
          {view.patch ? (
            <>
              <p className="font-semibold">New wording</p>
              <p className="[overflow-wrap:anywhere]">{view.patch.newClause}</p>
              <p className="mt-1">{view.patch.rationale}</p>
            </>
          ) : (
            <p>An earlier fix already closes this one. The Auditor replayed it and it no longer works.</p>
          )}
        </div>
      )}
      {view.state !== "closed" && view.lastFailure && (
        <p className="mt-2 text-sm">
          <span className="font-semibold">Last fix failed the replay:</span> {names.text(view.lastFailure)}
        </p>
      )}
      {settled && view.state !== "closed" && (
        <p className="mt-2 text-sm">No fix passed the replay. Treat this clause as needing a manual rewrite.</p>
      )}

      <button
        type="button"
        aria-expanded={replayOpen}
        aria-controls={replayId}
        onClick={onToggleReplay}
        className="mt-3 min-h-10 border-2 border-ink px-3 py-1.5 text-sm font-semibold hover:bg-ink hover:text-canary"
      >
        {replayOpen ? "Hide the replay" : "Replay step by step"}
      </button>
      <div id={replayId} hidden={!replayOpen}>
        {replayOpen && <Replay steps={exploit.steps} model={view.model} names={names} />}
      </div>
    </>
  );
}

/** The canary copy: one proven loophole, printed like a till receipt. Folds to one line once closed. */
export function Slip(props: SlipProps) {
  const { view, n, expanded, onExpand, settled, domId } = props;
  const names = slipNames(view);
  const bodyId = `${domId}-body`;
  const closed = view.state === "closed";

  return (
    <article
      id={domId}
      tabIndex={-1}
      aria-labelledby={`${domId}-title`}
      className={`receipt-edge scroll-mt-48 bg-canary px-4 sm:px-5 lg:scroll-mt-6 ${expanded ? "pt-3 pb-7" : "py-2"}`}
    >
      <h3 id={`${domId}-title`}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onExpand}
          className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-1 text-left"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Loophole {n}</span>
            <span className="block font-bold [overflow-wrap:anywhere]">{INVARIANT_LABELS[view.exploit.violation.invariant]}</span>
          </span>
          <span className="flex flex-col items-end gap-0.5">
            <span className="stretch-expanded font-black text-stamp tabular-nums">{money(view.exploit.violation.loss)}</span>
            <span className={`text-sm font-semibold ${closed ? "bg-pink px-1.5" : ""}`}>{fixState(view, settled)}</span>
          </span>
          <span aria-hidden="true" className="col-span-2 text-sm underline underline-offset-2">
            {expanded ? "Fold up" : "Show the slip"}
          </span>
        </button>
      </h3>
      <div id={bodyId} hidden={!expanded}>
        {expanded && <SlipBody {...props} names={names} />}
      </div>
    </article>
  );
}
