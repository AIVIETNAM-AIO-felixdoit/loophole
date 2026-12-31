"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { money, plural, wholeMoney } from "@/components/format";

interface CounterProps {
  /** Estimated cents lost per year across open loopholes. */
  annual: number;
  /** The same estimate on the original policy, before any fix. */
  beforeFixes: number;
  perAttempt: number;
  open: number;
  status: string;
  /** Plain closing line once the check has ended, such as "Found 5 loopholes and closed all 5." */
  outcome: string | null;
  /** No check has run yet, so zero means unknown rather than safe. */
  idle: boolean;
  attemptsId: string;
  attemptsText: string;
  onAttemptsText: (text: string) => void;
}

/** Eases the shown number toward the target so the loss visibly climbs and falls. */
function useTweened(target: number, reduce: boolean): number {
  const [display, setDisplay] = useState(target);
  const current = useRef(target);

  useEffect(() => {
    if (reduce) {
      current.current = target;
      return;
    }
    const from = current.current;
    if (from === target) return;
    const start = performance.now();
    const duration = 900;
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + (target - from) * eased);
      current.current = value;
      setDisplay(value);
      if (t < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, reduce]);

  return reduce ? target : display;
}

/** Announces the settled figure once, after changes stop, instead of every frame. */
function useSettledAnnouncement(text: string): string {
  const [announced, setAnnounced] = useState("");
  const first = useRef(text);
  useEffect(() => {
    if (text === first.current) return;
    first.current = "";
    const timer = setTimeout(() => setAnnounced(text), 1200);
    return () => clearTimeout(timer);
  }, [text]);
  return announced;
}

export function Counter(props: CounterProps) {
  const { annual, beforeFixes, perAttempt, open, status, outcome, idle, attemptsId, attemptsText, onAttemptsText } = props;
  const reduce = useReducedMotion() ?? false;
  const shown = useTweened(annual, reduce);
  const losing = annual > 0;
  const fixed = beforeFixes > annual;
  const was = `Was ${wholeMoney(beforeFixes)} a year before the fixes.`;
  const summary = idle
    ? "Not checked yet."
    : `${losing ? `Estimated loss ${wholeMoney(annual)} a year from ${plural(open, "open loophole", "open loopholes")}.` : "No open loopholes. Estimated loss is zero."}${fixed ? ` ${was}` : ""}`;
  const announcement = useSettledAnnouncement(summary);

  return (
    <div className="border-b-2 border-ink/15 bg-sheet px-5 py-3 sm:px-6 lg:border-b-0 lg:py-5">
      <h2 className="text-sm font-semibold">{fixed ? "Estimated loss a year, after the fixes" : "Estimated loss a year"}</h2>
      <p
        aria-hidden="true"
        className={`stretch-expanded text-[clamp(1.75rem,9vw,2.25rem)] leading-none font-black tabular-nums sm:text-5xl lg:mt-1 lg:text-6xl ${losing ? "text-stamp" : "text-ink"}`}
      >
        {wholeMoney(shown)}
      </p>
      {fixed && (
        <p aria-hidden="true" className="mt-1 font-semibold tabular-nums">
          {was.slice(0, -1)}
        </p>
      )}
      <p className="sr-only">{summary}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
        {losing && <span className="tabular-nums">{money(perAttempt)} per attempt at</span>}
        <input
          id={attemptsId}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          value={attemptsText}
          onChange={(e) => onAttemptsText(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
          className="min-h-9 w-24 border-2 border-ink bg-sheet px-2 py-1 tabular-nums"
        />
        <label htmlFor={attemptsId}>attempts per year (your assumption)</label>
      </p>
      <p role="status" className="mt-1 min-h-5 text-sm font-semibold">
        {outcome ?? status}
      </p>
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
