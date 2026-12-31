import { describe, expect, it } from "vitest";
import type { RunEvent, RunEventBody } from "@/orchestrator/events";
import { reduceEvents } from "@/lib/run-state";
import { teamModel } from "@/components/team-model";

function stream() {
  let seq = 0;
  return (body: RunEventBody): RunEvent => ({ ...body, runId: "r1", seq: seq++, at: "2026-01-01T00:00:00.000Z" });
}

function opening(): RunEvent[] {
  const ev = stream();
  return [
    ev({ type: "run_started", kind: "store", policyText: "Returns within 30 days.", attemptsPerYear: 10 }),
    ev({ type: "phase", phase: "compiling", round: 0 }),
    ev({ type: "agent_started", agent: "compiler", round: 0 }),
    ev({ type: "agent_finished", agent: "compiler", round: 0, ms: 900, proposed: 7, proven: 0, note: null }),
    ev({ type: "phase", phase: "attacking", round: 1 }),
    ev({ type: "agent_started", agent: "collector", round: 1 }),
    ev({ type: "agent_started", agent: "fuzzer", round: 1 }),
    ev({ type: "plan_rejected", agent: "collector", title: "Two accounts", reason: "Step 2 was refused." }),
    ev({ type: "agent_finished", agent: "collector", round: 1, ms: 3000, proposed: 4, proven: 1, note: null }),
  ];
}

describe("team model", () => {
  it("shows every stop waiting before the run starts", () => {
    const team = teamModel(reduceEvents([]), "store", false);
    expect(team.compiler.state).toBe("waiting");
    expect(team.attackers.map((s) => s.name)).toEqual(["Collector", "Returner", "Stacker", "Fuzzer"]);
    expect(team.attackers.every((s) => s.state === "waiting")).toBe(true);
    expect(team.simulator.state).toBe("waiting");
  });

  it("uses the Clerk for expense policies", () => {
    expect(teamModel(reduceEvents([]), "expense", false).attackers.map((s) => s.name)).toEqual(["Clerk", "Fuzzer"]);
  });

  it("counts rules read, ideas tried and turned down while attackers work", () => {
    const team = teamModel(reduceEvents(opening()), "store", false);
    expect(team.compiler).toMatchObject({ state: "done", doing: "Read 7 rules" });
    const [collector, returner, , fuzzer] = team.attackers;
    expect(collector.state).toBe("done");
    expect(collector.counts).toEqual([
      { label: "ideas tried", value: 4 },
      { label: "proven", value: 1 },
      { label: "turned down", value: 1 },
    ]);
    expect(returner.state).toBe("waiting");
    expect(fuzzer.state).toBe("working");
    expect(team.simulator).toMatchObject({ state: "working", proven: 1, turnedDown: 1 });
    expect(team.roundText).toMatch(/^Round 1 of up to 3/);
  });

  it("marks unfinished stops as off once the check ends", () => {
    const team = teamModel(reduceEvents(opening()), "store", true);
    expect(team.attackers[3].state).toBe("off");
    expect(team.patcher.state).toBe("off");
  });

  it("reports the Auditor's replay in its own terms", () => {
    const ev = stream();
    const events = [
      ...opening(),
      ev({ type: "phase", phase: "verifying", round: 1 }),
    ].map((e, i) => ({ ...e, seq: i }));
    let seq = events.length;
    const more = (body: RunEventBody): RunEvent => ({ ...body, runId: "r1", seq: seq++, at: "" });
    const view = reduceEvents([
      ...events,
      more({ type: "agent_started", agent: "auditor", round: 1 }),
      more({ type: "agent_finished", agent: "auditor", round: 1, ms: 20, proposed: 3, proven: 0, note: null }),
      more({ type: "patch_audited", exploitId: "x", attempt: 1, audit: { ok: true, failures: [], replayed: 3, honestChecked: 9 } }),
    ]);
    const team = teamModel(view, "store", false);
    expect(team.auditor.doing).toBe("Replayed 3 tricks, checked 9 honest customers");
    expect(team.auditor.counts[0]).toEqual({ label: "checks passed", value: 1 });
  });
});
