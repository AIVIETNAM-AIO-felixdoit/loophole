import { describe, expect, it } from "vitest";
import { fuzz, newHoles } from "@/engine";
import { HOLDOUT } from "../../eval/holdout";
import { compileWithKeywords } from "@/orchestrator/fallback-compiler";
import { SAMPLES } from "@/orchestrator/samples";
import { withParam } from "@/orchestrator/schemas";

const model = compileWithKeywords("store", SAMPLES[0].text).model;

describe("newHoles", () => {
  it("reports nothing when the policy did not change", () => {
    expect(newHoles(model, model)).toEqual([]);
  });

  it("reports a hole that only the changed policy has", () => {
    let tight = model;
    for (const e of fuzz(model)) if (e.violation.invariant === "free_rental") tight = withParam(tight, "returnRequiresUnused", true, "x");
    const opened = newHoles(tight, model);
    expect(opened.map((e) => e.violation.invariant)).toContain("free_rental");
  });
});

describe("a policy that accepts no returns", () => {
  it("has no return tricks, not even on the day of purchase", () => {
    const orbit = HOLDOUT.find((p) => p.id.includes("orbit-audio"));
    expect(orbit?.holes).toEqual([]);
    expect(orbit && fuzz(orbit.model)).toEqual([]);
  });
});
