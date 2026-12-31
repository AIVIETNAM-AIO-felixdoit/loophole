import type { EvalPolicy, EvalResults, PolicyOutcome, SystemName, SystemResult } from "./types";

export const SYSTEM_LABELS: Record<SystemName, string> = {
  single_prompt: "Single prompt",
  fuzzer: "Fuzzer alone (hand-written model)",
  full_system: "Full system (from policy text)",
};

function unfinished(result: SystemResult): number {
  return Object.values(result.perPolicy).filter((outcome) => outcome.status !== "ok").length;
}

function cell(outcome: PolicyOutcome | undefined, planted: number): string {
  if (!outcome) return "skipped";
  if (outcome.status !== "ok") return outcome.status;
  const { found, falseAlarms, closed } = outcome.score;
  const alarms = falseAlarms.length > 0 ? `, ${falseAlarms.length} FA` : "";
  const closedPart = outcome.findings.some((f) => f.closed !== null) ? `, ${closed.length} closed` : "";
  return `${found.length}/${planted}${alarms}${closedPart}`;
}

export function markdownReport(results: EvalResults, policies: readonly EvalPolicy[]): string {
  const lines: string[] = [
    `Evaluation on ${results.sampleSize} synthetic ${results.policySet} policies, ${results.date}, model: ${results.model ?? "none"}.`,
    `Time limit ${Math.round(results.timeLimitMsPerPolicy / 1000)} s per policy, concurrency ${results.concurrency}.`,
    "",
    "| System | Holes found | Missed | False alarms | Tight policies with an alarm | Holes closed | Timeouts or errors |",
    "|---|---|---|---|---|---|---|",
  ];
  for (const result of results.systems) {
    const label = SYSTEM_LABELS[result.system];
    if (result.skipped !== null || result.totals === null) {
      lines.push(`| ${label} | skipped: ${result.skipped ?? "not run"} | | | | | |`);
      continue;
    }
    const t = result.totals;
    const closed = result.system === "full_system" ? `${t.closed}/${t.planted}` : "n/a";
    lines.push(
      `| ${label} | ${t.found}/${t.planted} | ${t.missed} | ${t.falseAlarms} | ${t.tightWithAlarm}/${t.tightPolicies} | ${closed} | ${unfinished(result)} |`,
    );
  }

  lines.push("", "| Policy | Planted | " + results.systems.map((r) => SYSTEM_LABELS[r.system]).join(" | ") + " |");
  lines.push("|---|---|" + results.systems.map(() => "---|").join(""));
  for (const policy of policies) {
    const planted = policy.holes.length;
    const cells = results.systems.map((r) => (r.skipped !== null ? "skipped" : cell(r.perPolicy[policy.id], planted)));
    lines.push(`| ${policy.id} | ${planted === 0 ? "0 (tight)" : planted} | ${cells.join(" | ")} |`);
  }
  lines.push("", "Cells read found/planted. FA counts reported invariants that were not planted.");
  return lines.join("\n");
}
