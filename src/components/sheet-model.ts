import { INVARIANT_LABELS } from "@/components/format";
import type { ExploitView, RunView } from "@/lib/run-state";

export interface SheetMark {
  exploit: ExploitView;
  /**
   * A hole is an open loophole. A strip is an accepted fix pasted over the clause.
   * Covered means an earlier fix for another hole also closed this one, so it has no strip of its own.
   */
  kind: "hole" | "strip" | "covered";
}

export interface SheetSegment {
  key: string;
  text: string;
  marks: SheetMark[];
}

export interface SheetLayout {
  segments: SheetSegment[];
  /** Marks with no clause in the text, usually because the policy is silent. */
  margin: SheetMark[];
}

function markFor(exploit: ExploitView): { mark: SheetMark; anchor: string | null } {
  if (exploit.state === "closed" && exploit.patch) {
    return { mark: { exploit, kind: "strip" }, anchor: exploit.patch.newClause };
  }
  if (exploit.state === "closed") return { mark: { exploit, kind: "covered" }, anchor: exploit.clause };
  return { mark: { exploit, kind: "hole" }, anchor: exploit.clause };
}

interface Range {
  start: number;
  end: number;
  marks: SheetMark[];
}

export function layoutSheet(text: string, exploits: ExploitView[]): SheetLayout {
  const margin: SheetMark[] = [];
  const found: Range[] = [];
  for (const exploit of exploits) {
    const { mark, anchor } = markFor(exploit);
    const start = anchor && anchor.trim() !== "" ? text.indexOf(anchor) : -1;
    if (anchor === null || start === -1) {
      margin.push(mark);
      continue;
    }
    found.push({ start, end: start + anchor.length, marks: [mark] });
  }

  // Overlapping clauses merge into one marked span so the text is never repeated.
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const ranges: Range[] = [];
  for (const range of found) {
    const last = ranges[ranges.length - 1];
    if (last && range.start < last.end) {
      last.end = Math.max(last.end, range.end);
      last.marks.push(...range.marks);
    } else {
      ranges.push({ ...range, marks: [...range.marks] });
    }
  }

  const segments: SheetSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) {
      segments.push({ key: `text-${cursor}`, text: text.slice(cursor, range.start), marks: [] });
    }
    const ids = range.marks.map((m) => m.exploit.exploit.id).sort();
    segments.push({ key: `mark-${ids.join("+")}`, text: text.slice(range.start, range.end), marks: range.marks });
    cursor = range.end;
  }
  if (cursor < text.length || segments.length === 0) {
    segments.push({ key: `text-${cursor}`, text: text.slice(cursor), marks: [] });
  }
  return { segments, margin };
}

export interface RegressionCase {
  id: string;
  title: string;
  invariant: string;
  explanation: string;
  foundBy: string;
  lossPerAttemptCents: number;
  deciding: string[];
  actions: ExploitView["exploit"]["plan"]["actions"];
  expected: { originalPolicy: "violates"; fixedPolicy: "blocked" | "still_open" };
}

export interface RegressionSuite {
  format: "loophole-regression-v1";
  runId: string | null;
  kind: RunView["kind"];
  originalPolicy: string;
  fixedPolicy: string;
  /** The typed rules the simulator ran, so `npm run replay` needs no model for the recorded versions. */
  rules: { original: RunView["originalModel"]; fixed: RunView["model"] };
  cases: RegressionCase[];
}

export function buildRegressionSuite(view: RunView): RegressionSuite {
  return {
    format: "loophole-regression-v1",
    runId: view.runId,
    kind: view.kind,
    originalPolicy: view.originalText,
    fixedPolicy: view.currentText,
    rules: { original: view.originalModel, fixed: view.model },
    cases: view.exploits.map(({ exploit, state }) => ({
      id: exploit.id,
      title: INVARIANT_LABELS[exploit.violation.invariant],
      invariant: exploit.violation.invariant,
      explanation: exploit.violation.explanation,
      foundBy: exploit.foundBy,
      lossPerAttemptCents: exploit.violation.loss,
      deciding: exploit.violation.params,
      actions: exploit.plan.actions,
      expected: { originalPolicy: "violates", fixedPolicy: state === "closed" ? "blocked" : "still_open" },
    })),
  };
}
