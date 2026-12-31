import type { InvariantId } from "@/engine/types";
import type { Finding, PlantedHole, PolicyScore, ScoreTotals } from "./types";

function unique(ids: readonly InvariantId[]): InvariantId[] {
  return [...new Set(ids)].sort();
}

/**
 * Matching is by invariant only. A planted hole is found when any finding shares its invariant,
 * and closed when it was found and every finding with that invariant was closed.
 * Findings whose invariant was never planted are false alarms, counted once per invariant.
 */
export function scorePolicy(holes: readonly PlantedHole[], findings: readonly Finding[]): PolicyScore {
  const planted = unique(holes.map((hole) => hole.invariant));
  const reported = unique(findings.map((finding) => finding.invariant));
  const found = planted.filter((id) => reported.includes(id));
  const closed = found.filter((id) =>
    findings.filter((finding) => finding.invariant === id).every((finding) => finding.closed === true),
  );
  return {
    found,
    missed: planted.filter((id) => !reported.includes(id)),
    falseAlarms: reported.filter((id) => !planted.includes(id)),
    closed,
  };
}

/** Score for a policy the system did not finish: every hole counts as missed, nothing else is claimed. */
export function unfinishedScore(holes: readonly PlantedHole[]): PolicyScore {
  return scorePolicy(holes, []);
}

export function sumScores(entries: readonly { holes: readonly PlantedHole[]; score: PolicyScore }[]): ScoreTotals {
  const totals: ScoreTotals = {
    policies: entries.length,
    planted: 0,
    found: 0,
    missed: 0,
    falseAlarms: 0,
    closed: 0,
    tightWithAlarm: 0,
    tightPolicies: 0,
  };
  for (const { holes, score } of entries) {
    totals.planted += unique(holes.map((hole) => hole.invariant)).length;
    totals.found += score.found.length;
    totals.missed += score.missed.length;
    totals.falseAlarms += score.falseAlarms.length;
    totals.closed += score.closed.length;
    if (holes.length === 0) {
      totals.tightPolicies += 1;
      if (score.falseAlarms.length > 0) totals.tightWithAlarm += 1;
    }
  }
  return totals;
}
