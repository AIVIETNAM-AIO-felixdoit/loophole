import { describe, expect, it } from "vitest";
import type { Exploit, Patch } from "@/engine/types";
import { initialRunView, type ExploitView } from "@/lib/run-state";
import { buildRegressionSuite, layoutSheet } from "@/components/sheet-model";

function view(id: string, clause: string | null, state: ExploitView["state"] = "open", patch: Patch | null = null): ExploitView {
  const exploit: Exploit = {
    id,
    plan: { title: `Plan ${id}`, actions: [{ type: "wait", days: 1 }] },
    violation: { invariant: "free_rental", loss: 500, params: ["returnRequiresUnused"], explanation: "Used then returned." },
    steps: [],
    foundBy: "returner",
  };
  return { exploit, round: 1, clause, model: null, state, attempts: 0, lastFailure: null, patch };
}

const text = "Returns within 30 days. Refunds go to the original card. Coupons cannot be combined.";

describe("layoutSheet", () => {
  it("keeps the text intact around marked clauses", () => {
    const layout = layoutSheet(text, [view("a", "Refunds go to the original card.")]);
    expect(layout.segments.map((s) => s.text).join("")).toBe(text);
    const marked = layout.segments.filter((s) => s.marks.length > 0);
    expect(marked).toHaveLength(1);
    expect(marked[0].text).toBe("Refunds go to the original card.");
    expect(marked[0].marks[0].kind).toBe("hole");
  });

  it("puts silent or missing clauses in the margin", () => {
    const layout = layoutSheet(text, [view("a", null), view("b", "Not in the text.")]);
    expect(layout.margin.map((m) => m.exploit.exploit.id)).toEqual(["a", "b"]);
    expect(layout.segments).toHaveLength(1);
  });

  it("anchors a closed exploit on its new clause as a strip", () => {
    const patch: Patch = {
      exploitId: "a",
      changes: [{ param: "returnRequiresUnused", value: true }],
      oldClause: "Returns within 30 days.",
      newClause: "Unused items can be returned within 30 days.",
      rationale: "Blocks free rentals.",
    };
    const fixed = text.replace("Returns within 30 days.", patch.newClause);
    const layout = layoutSheet(fixed, [view("a", "Returns within 30 days.", "closed", patch)]);
    const strip = layout.segments.find((s) => s.marks.length > 0);
    expect(strip?.text).toBe(patch.newClause);
    expect(strip?.marks[0].kind).toBe("strip");
  });

  it("marks a hole closed by an earlier fix as covered, without a strip", () => {
    const layout = layoutSheet(text, [view("a", "Coupons cannot be combined.", "closed")]);
    const marked = layout.segments.find((s) => s.marks.length > 0);
    expect(marked?.marks[0].kind).toBe("covered");
    expect(layoutSheet(text, [view("b", null, "closed")]).margin[0].kind).toBe("covered");
  });

  it("merges overlapping clauses into one span", () => {
    const layout = layoutSheet(text, [view("a", "Returns within 30 days."), view("b", "30 days. Refunds")]);
    expect(layout.segments.map((s) => s.text).join("")).toBe(text);
    const marked = layout.segments.filter((s) => s.marks.length > 0);
    expect(marked).toHaveLength(1);
    expect(marked[0].marks).toHaveLength(2);
    expect(marked[0].key).toBe("mark-a+b");
  });

  it("handles empty text", () => {
    expect(layoutSheet("", []).segments).toEqual([{ key: "text-0", text: "", marks: [] }]);
  });
});

describe("buildRegressionSuite", () => {
  it("records each exploit with its expected outcome", () => {
    const suite = buildRegressionSuite({
      ...initialRunView,
      runId: "r1",
      kind: "store",
      originalText: text,
      currentText: text,
      exploits: [view("a", null, "closed"), view("b", null)],
    });
    expect(suite.cases.map((c) => c.expected.fixedPolicy)).toEqual(["blocked", "still_open"]);
    expect(suite.cases[0].actions).toEqual([{ type: "wait", days: 1 }]);
  });
});
