import { describe, expect, it } from "vitest";
import { validatePolicy } from "@/engine";
import type { Param, ParamValue } from "@/engine/types";
import { EXPENSE_INVARIANTS, STORE_INVARIANTS } from "../types";
import { EVAL_POLICIES } from "./index";

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word.length > 0).length;
}

describe("eval policy set", () => {
  it("has 7 store and 5 expense policies with unique ids", () => {
    expect(EVAL_POLICIES.filter((p) => p.kind === "store")).toHaveLength(7);
    expect(EVAL_POLICIES.filter((p) => p.kind === "expense")).toHaveLength(5);
    expect(new Set(EVAL_POLICIES.map((p) => p.id)).size).toBe(EVAL_POLICIES.length);
  });

  it("has exactly two tight policies, one of each kind", () => {
    const tight = EVAL_POLICIES.filter((p) => p.holes.length === 0);
    expect(tight.map((p) => p.kind).sort()).toEqual(["expense", "store"]);
  });
});

for (const policy of EVAL_POLICIES) describe(policy.id, () => {
  it("is labelled synthetic in data and text", () => {
    expect(policy.synthetic).toBe(true);
    expect(policy.text.toLowerCase()).toContain("synthetic");
  });

  it("is 100 to 220 words", () => {
    const words = wordCount(policy.text);
    expect(words).toBeGreaterThanOrEqual(100);
    expect(words).toBeLessThanOrEqual(220);
  });

  it("has a model of the same kind that the engine accepts", () => {
    expect(policy.model.kind).toBe(policy.kind);
    expect(validatePolicy(policy.model)).toEqual([]);
  });

  it("backs every set parameter with a verbatim quote and leaves silent ones unquoted", () => {
    const params: Record<string, Param<ParamValue>> = { ...policy.model.params };
    for (const [name, param] of Object.entries(params)) {
      if (param.value === null) {
        expect(param.quote, name).toBeNull();
      } else {
        expect(param.quote, name).not.toBeNull();
        expect(policy.text.includes(param.quote ?? ""), `${name}: ${param.quote}`).toBe(true);
      }
    }
  });

  it("plants 0 to 5 holes with distinct invariants of its kind", () => {
    expect(policy.holes.length).toBeLessThanOrEqual(5);
    const allowed = policy.kind === "store" ? STORE_INVARIANTS : EXPENSE_INVARIANTS;
    const ids = policy.holes.map((hole) => hole.invariant);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(allowed).toContain(id);
  });

  it("names only parameters of its kind in the ground truth", () => {
    for (const hole of policy.holes) {
      expect(hole.params.length).toBeGreaterThan(0);
      expect(hole.why.length).toBeGreaterThan(20);
      for (const param of hole.params) expect(Object.keys(policy.model.params)).toContain(param);
    }
  });
});
