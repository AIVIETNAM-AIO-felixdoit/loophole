"use client";

import { CoveredHole, Hole } from "@/components/hole";
import { INVARIANT_LABELS, PARAM_LABELS, wholeMoney } from "@/components/format";
import { layoutSheet, type SheetMark } from "@/components/sheet-model";
import { Strip } from "@/components/strip";
import type { ExploitView } from "@/lib/run-state";

interface SheetProps {
  text: string;
  exploits: ExploitView[];
  animate: boolean;
  /** Position in the slip list, starting at 1. */
  numberOf: (exploitId: string) => number;
  onOpen: (exploitId: string) => void;
}

function markLabel(mark: SheetMark, n: number): string {
  const { exploit } = mark.exploit;
  const what = `Loophole ${n}: ${INVARIANT_LABELS[exploit.violation.invariant]}`;
  if (mark.kind === "strip") return `${what}. Closed by a fix. Open slip ${n}.`;
  if (mark.kind === "covered") return `${what}. Closed by an earlier fix. Open slip ${n}.`;
  return `${what}, ${wholeMoney(exploit.violation.loss)} per attempt. Open slip ${n}.`;
}

function MarkButton({ mark, n, animate, onOpen }: { mark: SheetMark; n: number; animate: boolean; onOpen: () => void }) {
  const label = markLabel(mark, n);
  return mark.kind === "hole" ? (
    <Hole label={label} n={n} animate={animate} onOpen={onOpen} />
  ) : (
    <CoveredHole label={label} n={n} animate={animate} onOpen={onOpen} />
  );
}

function marginLabel(mark: SheetMark): string {
  const first = mark.exploit.exploit.violation.params[0];
  const topic = first ? PARAM_LABELS[first] : null;
  if (mark.kind === "strip") return topic ? `Now covers the ${topic}:` : "New wording:";
  if (mark.kind === "covered") return topic ? `The ${topic}, closed by an earlier fix.` : "Closed by an earlier fix.";
  return topic ? `Says nothing about the ${topic}.` : "No clause covers this.";
}

function SegmentText({ marks, text, animate }: { marks: SheetMark[]; text: string; animate: boolean }) {
  if (marks.some((m) => m.kind === "hole")) {
    return <span className="underline decoration-ink/60 decoration-dotted decoration-2 underline-offset-4">{text}</span>;
  }
  if (marks.some((m) => m.kind === "strip")) return <Strip animate={animate}>{text}</Strip>;
  return <span>{text}</span>;
}

/** Holes for rules the policy never mentions, punched in the sheet's right margin. */
function Gaps({ margin, animate, numberOf, onOpen }: { margin: SheetMark[] } & Omit<SheetProps, "text" | "exploits">) {
  // Open holes first and the newest at the top, so a fresh punch is seen at once.
  const holes = margin.filter((m) => m.kind === "hole").reverse();
  const ordered = [...holes, ...margin.filter((m) => m.kind !== "hole")];
  const open = holes.length;
  return (
    <aside
      aria-labelledby="gaps-title"
      className="border-t-2 border-dashed border-ink/30 pt-4 md:border-t-0 md:border-l-2 md:pt-0 md:pl-5"
    >
      <h3 id="gaps-title" className="font-semibold">
        Gaps the policy does not mention
      </h3>
      <p className="text-sm">
        {open > 0 ? "No sentence to punch, so the hole goes in the margin." : "Every gap here now has wording."}
      </p>
      <ul className="mt-3 space-y-4">
        {ordered.map((mark) => {
          const id = mark.exploit.exploit.id;
          return (
            <li key={`${id}-${mark.kind}`} className="flex items-start gap-2 leading-relaxed">
              <span className="shrink-0 pt-2.5">
                <MarkButton mark={mark} n={numberOf(id)} animate={animate} onOpen={() => onOpen(id)} />
              </span>
              <span className="min-w-0 text-[0.95rem] [overflow-wrap:anywhere]">
                {marginLabel(mark)}
                {mark.kind === "strip" && mark.exploit.patch && (
                  <>
                    {" "}
                    <Strip animate={animate}>{mark.exploit.patch.newClause}</Strip>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

/** The white copy: the policy text, with holes punched through clauses that were gamed. */
export function Sheet({ text, exploits, animate, numberOf, onOpen }: SheetProps) {
  const { segments, margin } = layoutSheet(text, exploits);
  const withMargin = margin.length > 0;
  return (
    <div
      className={`bg-sheet px-5 py-6 sm:px-8 sm:py-8 ${withMargin ? "grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(12rem,15rem)] md:items-start" : ""}`}
    >
      <p className="whitespace-pre-wrap text-[1.0625rem] leading-[1.9] [overflow-wrap:anywhere]">
        {segments.map((segment) => {
          if (segment.marks.length === 0) return <span key={segment.key}>{segment.text}</span>;
          return (
            <span key={segment.key}>
              {segment.marks.map((mark) => {
                const id = mark.exploit.exploit.id;
                return (
                  <MarkButton key={`${id}-${mark.kind}`} mark={mark} n={numberOf(id)} animate={animate} onOpen={() => onOpen(id)} />
                );
              })}
              <SegmentText marks={segment.marks} text={segment.text} animate={animate} />
            </span>
          );
        })}
      </p>
      {withMargin && <Gaps margin={margin} animate={animate} numberOf={numberOf} onOpen={onOpen} />}
    </div>
  );
}
