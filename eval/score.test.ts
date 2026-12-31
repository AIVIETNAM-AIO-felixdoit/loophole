import { describe, expect, it } from "vitest";
import { scorePolicy, sumScores, unfinishedScore } from "./score";
import type { PlantedHole } from "./types";

const holes: PlantedHole[] = [
  { invariant: "free_rental", params: ["returnRequiresUnused"], why: "condition not required" },
  { invariant: "threshold_dodged", params: ["couponProratedOnReturn"], why: "discount kept" },
];

describe("scorePolicy", () => {
  it("counts found and missed by invariant", () => {
    const score = scorePolicy(holes, [{ invariant: "free_rental", closed: null }]);
    expect(score.found).toEqual(["free_rental"]);
    expect(score.missed).toEqual(["threshold_dodged"]);
    expect(score.falseAlarms).toEqual([]);
    expect(score.closed).toEqual([]);
  });

  it("counts each unplanted invariant once as a false alarm", () => {
    const score = scorePolicy(holes, [
      { invariant: "benefit_reused", closed: null },
      { invariant: "benefit_reused", closed: null },
      { invariant: "free_rental", closed: null },
    ]);
    expect(score.falseAlarms).toEqual(["benefit_reused"]);
    expect(score.found).toEqual(["free_rental"]);
  });

  it("closes a hole only when every finding with its invariant was closed", () => {
    const score = scorePolicy(holes, [
      { invariant: "free_rental", closed: true },
      { invariant: "threshold_dodged", closed: true },
      { invariant: "threshold_dodged", closed: false },
    ]);
    expect(score.closed).toEqual(["free_rental"]);
    expect(score.found).toEqual(["free_rental", "threshold_dodged"]);
  });

  it("never counts a closed false alarm as a closed hole", () => {
    const score = scorePolicy(holes, [{ invariant: "double_reimbursed", closed: true }]);
    expect(score.closed).toEqual([]);
    expect(score.falseAlarms).toEqual(["double_reimbursed"]);
  });

  it("dedupes repeated planted invariants", () => {
    const twice = [...holes, holes[0]];
    expect(scorePolicy(twice, []).missed).toEqual(["free_rental", "threshold_dodged"]);
  });

  it("treats every finding on a tight policy as a false alarm", () => {
    const score = scorePolicy([], [{ invariant: "free_rental", closed: true }]);
    expect(score).toEqual({ found: [], missed: [], falseAlarms: ["free_rental"], closed: [] });
  });
});

describe("unfinishedScore", () => {
  it("misses everything and claims nothing", () => {
    expect(unfinishedScore(holes)).toEqual({
      found: [],
      missed: ["free_rental", "threshold_dodged"],
      falseAlarms: [],
      closed: [],
    });
  });
});

describe("sumScores", () => {
  it("adds counts and tracks tight policies with alarms", () => {
    const totals = sumScores([
      { holes, score: scorePolicy(holes, [{ invariant: "free_rental", closed: true }]) },
      { holes: [], score: scorePolicy([], [{ invariant: "benefit_reused", closed: null }]) },
      { holes: [], score: scorePolicy([], []) },
    ]);
    expect(totals).toEqual({
      policies: 3,
      planted: 2,
      found: 1,
      missed: 1,
      falseAlarms: 1,
      closed: 1,
      tightWithAlarm: 1,
      tightPolicies: 2,
    });
  });
});
