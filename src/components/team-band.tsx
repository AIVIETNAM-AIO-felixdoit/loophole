"use client";

import { motion, useReducedMotion } from "motion/react";
import { count } from "@/components/format";
import type { StopCount, StopState, TeamModel, TeamStop } from "@/components/team-model";

const STATE_WORD: Record<StopState, string> = {
  waiting: "Waiting",
  working: "Working",
  done: "Done",
  off: "Idle",
};

/** The initials box on a routing slip: empty, being filled in, or ticked. */
function StateBox({ state }: { state: StopState }) {
  const base = "relative inline-block size-4 shrink-0 border-2 border-ink align-[-0.15em]";
  if (state === "done") {
    return (
      <span aria-hidden="true" className={`${base} bg-ink`}>
        <svg viewBox="0 0 12 12" className="absolute inset-0 size-full text-sheet">
          <path d="M2.5 6.2 5 8.6 9.6 3.4" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </span>
    );
  }
  if (state === "working") return <span aria-hidden="true" className={`${base} working-box bg-canary`} />;
  if (state === "off") {
    return (
      <span aria-hidden="true" className={`${base} border-ink/70`}>
        <svg viewBox="0 0 12 12" className="absolute inset-0 size-full text-ink/70">
          <path d="M1 11 11 1" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </span>
    );
  }
  return <span aria-hidden="true" className={`${base} bg-sheet`} />;
}

/** A number that drops in when it changes, so new work is visible without a spinner. */
function Tally({ value }: { value: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      key={value}
      className="inline-block font-bold tabular-nums"
      initial={reduce ? false : { y: -6, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
    >
      {count(value)}
    </motion.span>
  );
}

function Counts({ counts }: { counts: StopCount[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 text-sm">
      {counts.map((c) => (
        <li key={c.label}>
          <Tally value={c.value} /> {c.label}
        </li>
      ))}
    </ul>
  );
}

function StopHead({ stop }: { stop: TeamStop }) {
  return (
    <p className="flex items-center gap-2 font-semibold">
      <StateBox state={stop.state} />
      <span>{stop.name}</span>
      <span className="text-sm font-normal">{STATE_WORD[stop.state]}</span>
    </p>
  );
}

function cellTone(state: StopState): string {
  return state === "working" ? "bg-canary" : "";
}

/** One line of the slip for a single stop. Stacks on phones, one row on wider screens. */
function Row({ n, stop, extra }: { n: number; stop: TeamStop; extra?: string }) {
  return (
    <li className={`grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2 border-b border-desk px-3 py-2 sm:px-4 ${cellTone(stop.state)}`}>
      <span aria-hidden="true" className="pt-0.5 text-sm font-semibold tabular-nums">
        {n}
      </span>
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-[11rem_minmax(0,1fr)_auto] md:items-baseline">
        <StopHead stop={stop} />
        <p className="text-sm">
          {stop.doing}
          {extra ? <span className="block">{extra}</span> : null}
        </p>
        <Counts counts={stop.counts} />
      </div>
    </li>
  );
}

function AttackerCell({ stop }: { stop: TeamStop }) {
  return (
    <li className={`flex min-w-0 flex-col gap-0.5 px-2 py-2 sm:border-l sm:border-desk sm:first:border-l-0 ${cellTone(stop.state)}`}>
      <StopHead stop={stop} />
      <p className="text-sm">{stop.doing}</p>
      <Counts counts={stop.counts} />
    </li>
  );
}

/**
 * The team drawn as a routing slip: each stop initials the work and passes it on.
 * Not a live region; the counter's status line already announces progress.
 */
export function TeamBand({ team }: { team: TeamModel }) {
  const { simulator } = team;
  const wide = team.attackers.length > 2;
  return (
    <section aria-labelledby="team-title" className="bg-sheet">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b-2 border-ink px-3 py-2 sm:px-4">
        <h2 id="team-title" className="font-semibold">
          Routing slip
        </h2>
        <p className="text-sm">{team.roundText}</p>
      </div>
      <ol>
        <Row n={1} stop={team.compiler} />
        <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2 border-b border-desk px-3 py-2 sm:px-4">
          <span aria-hidden="true" className="pt-0.5 text-sm font-semibold tabular-nums">
            2
          </span>
          <div className="min-w-0">
            <p className="text-sm">Attackers, side by side. Each one proposes plans to game the policy.</p>
            <ul
              aria-label="Attackers"
              className={`-mx-2 mt-1 grid grid-cols-1 sm:grid-cols-2 ${wide ? "xl:grid-cols-4" : ""}`}
            >
              {team.attackers.map((stop) => (
                <AttackerCell key={stop.id} stop={stop} />
              ))}
            </ul>
          </div>
        </li>
        <Row
          n={3}
          stop={simulator}
          extra={`Models propose, code decides: ${count(simulator.proven)} proven against ${count(simulator.turnedDown)} turned down.`}
        />
        <Row n={4} stop={team.patcher} />
        <Row n={5} stop={team.auditor} />
      </ol>
      <p className="px-3 py-2 text-sm sm:px-4">
        {team.ended
          ? "Every stop has signed off."
          : "After the fixes, the work goes back to the attackers (stop 2) for the next round."}
      </p>
    </section>
  );
}
