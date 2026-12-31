import type { AgentName, PolicyKind } from "@/engine/types";
import { AGENTS, plural } from "@/components/format";
import type { AgentActivity, RunView } from "@/lib/run-state";

/** Same as RUN_LIMITS.maxRounds in src/orchestrator/run.ts. Copied so the client bundle does not pull in the orchestrator. */
export const MAX_ROUNDS = 3;

export type StopId = AgentName | "simulator";
/** Off means the stop never ran: no model for an attacker, or the check ended while it worked. */
export type StopState = "waiting" | "working" | "done" | "off";

export interface StopCount {
  label: string;
  value: number;
}

export interface TeamStop {
  id: StopId;
  name: string;
  state: StopState;
  /** A few plain words on what the stop is doing now. */
  doing: string;
  counts: StopCount[];
}

export interface TeamModel {
  compiler: TeamStop;
  /** Run side by side: the model attackers for this kind of policy, then the Fuzzer. */
  attackers: TeamStop[];
  simulator: TeamStop & { proven: number; turnedDown: number };
  patcher: TeamStop;
  auditor: TeamStop;
  round: number;
  roundText: string;
  ended: boolean;
}

export const ATTACKER_LINEUP: Record<PolicyKind, AgentName[]> = {
  store: ["collector", "returner", "stacker", "fuzzer"],
  expense: ["clerk", "fuzzer"],
};

const ATTACKING: Partial<Record<AgentName, string>> = {
  collector: "Opening extra accounts",
  returner: "Timing returns and refunds",
  stacker: "Stacking offers together",
  clerk: "Filing expense claims",
  fuzzer: "Searching every combination",
};

function sum(entries: AgentActivity[], pick: (a: AgentActivity) => number): number {
  return entries.reduce((total, a) => total + pick(a), 0);
}

function stateOf(entries: AgentActivity[], ended: boolean): StopState | null {
  const last = entries[entries.length - 1];
  if (!last) return null;
  if (last.running) return ended ? "off" : "working";
  return "done";
}

function stop(id: StopId, state: StopState, doing: string, counts: StopCount[]): TeamStop {
  return { id, name: id === "simulator" ? "Simulator" : AGENTS[id].name, state, doing, counts };
}

function attackerStop(view: RunView, agent: AgentName, ended: boolean, rulesRead: boolean): TeamStop {
  const entries = view.activity.filter((a) => a.agent === agent);
  const counts: StopCount[] = [
    { label: "ideas tried", value: sum(entries, (a) => a.proposed ?? 0) },
    { label: "proven", value: sum(entries, (a) => a.proven ?? 0) },
    { label: "turned down", value: sum(entries, (a) => a.rejected.length) },
  ];
  const state = stateOf(entries, ended);
  if (state === "working") {
    const verb = ATTACKING[agent] ?? "Trying ideas";
    return stop(agent, state, view.round > 1 ? `${verb} on the new wording` : verb, counts);
  }
  if (state === "off") return stop(agent, state, "Stopped before finishing", counts);
  if (state === "done") {
    const last = entries[entries.length - 1];
    return stop(agent, state, ended ? "Finished" : `Done with round ${Math.max(1, last.round)}`, counts);
  }
  if (agent !== "fuzzer" && view.modelUnavailable) return stop(agent, "off", "Skipped, no model", counts);
  if (ended) return stop(agent, "off", "Not reached", counts);
  return stop(agent, "waiting", rulesRead ? "Waits for its turn" : "Waits for the rules", counts);
}

function roundText(view: RunView, ended: boolean): string {
  if (ended) {
    if (view.round === 0) return "The check ended before the first round.";
    return view.status === "done"
      ? `Finished after ${plural(view.round, "round", "rounds")}.`
      : `Stopped in round ${view.round}.`;
  }
  if (view.round === 0) return "Round 1 starts once the rules are read.";
  return `Round ${view.round} of up to ${MAX_ROUNDS}.`;
}

export function teamModel(view: RunView, fallbackKind: PolicyKind, ended: boolean): TeamModel {
  const kind = view.kind ?? fallbackKind;
  const lineup = ATTACKER_LINEUP[kind];

  const compilerEntries = view.activity.filter((a) => a.agent === "compiler");
  const rules = sum(compilerEntries, (a) => a.proposed ?? 0);
  const compilerState = stateOf(compilerEntries, ended) ?? (ended ? "off" : "waiting");
  const compilerCounts: StopCount[] = [{ label: "rules read", value: rules }];
  if (view.droppedQuotes.length > 0) compilerCounts.push({ label: "quotes dropped", value: view.droppedQuotes.length });
  const compiler = stop(
    "compiler",
    compilerState,
    compilerState === "working"
      ? "Reading the policy"
      : compilerState === "done"
        ? `Read ${plural(rules, "rule", "rules")}`
        : compilerState === "off"
          ? "Stopped before finishing"
          : "Waits for the policy",
    compilerCounts,
  );
  const rulesRead = compilerState === "done";

  const attackers = lineup.map((agent) => attackerStop(view, agent, ended, rulesRead));
  const attackerEntries = view.activity.filter((a) => lineup.includes(a.agent));
  const proven = sum(attackerEntries, (a) => a.proven ?? 0);
  const turnedDown = sum(attackerEntries, (a) => a.rejected.length);

  const patcherEntries = view.activity.filter((a) => a.agent === "patcher");
  const auditorEntries = view.activity.filter((a) => a.agent === "auditor");
  const patcherState = stateOf(patcherEntries, ended);
  const auditorState = stateOf(auditorEntries, ended);
  const attacking = !ended && view.phase === "attacking";
  const plansIn = attackerEntries.some((a) => a.round === view.round && !a.running);

  const simCounts: StopCount[] = [
    { label: "proven", value: proven },
    { label: "turned down", value: turnedDown },
  ];
  const simulator = {
    ...(auditorState === "working"
      ? stop("simulator", "working", "Replaying for the Auditor", simCounts)
      : attacking && plansIn
        ? stop("simulator", "working", "Replaying every plan", simCounts)
        : attackerEntries.length > 0 && !attacking
          ? stop("simulator", "done", "Only what it reproduces counts", simCounts)
          : stop("simulator", ended ? "off" : "waiting", ended ? "Not reached" : "Waits for plans", simCounts)),
    proven,
    turnedDown,
  };

  const written = sum(patcherEntries, (a) => a.proposed ?? 0);
  const patcherCounts: StopCount[] = [
    { label: "fixes written", value: written },
    { label: "kept", value: view.patches.length },
  ];
  const patcher =
    patcherState === "working"
      ? stop("patcher", "working", "Rewriting a clause", patcherCounts)
      : patcherState === "done"
        ? stop("patcher", "done", auditorState === "working" ? "Fix sent to the Auditor" : ended ? "Finished" : "Done for now", patcherCounts)
        : patcherState === "off"
          ? stop("patcher", "off", "Stopped before finishing", patcherCounts)
          : stop(
              "patcher",
              ended ? "off" : "waiting",
              ended ? (view.exploits.length === 0 ? "Nothing to fix" : "Not reached") : "Waits for a proven loophole",
              patcherCounts,
            );

  const checked = auditorEntries.filter((a) => a.checks !== null);
  const auditorCounts: StopCount[] = [
    { label: "checks passed", value: checked.filter((a) => a.checks?.passed).length },
    { label: "checks failed", value: checked.filter((a) => !a.checks?.passed).length },
  ];
  const lastCheck = checked[checked.length - 1]?.checks ?? null;
  const auditor =
    auditorState === "working"
      ? stop("auditor", "working", "Replaying tricks and honest customers", auditorCounts)
      : auditorState === "done"
        ? stop(
            "auditor",
            "done",
            lastCheck
              ? `Replayed ${plural(lastCheck.replayed, "trick", "tricks")}, checked ${plural(lastCheck.honest, "honest customer", "honest customers")}`
              : "Done for now",
            auditorCounts,
          )
        : auditorState === "off"
          ? stop("auditor", "off", "Stopped before finishing", auditorCounts)
          : stop("auditor", ended ? "off" : "waiting", ended ? "Not reached" : "Waits for a fix", auditorCounts);

  return { compiler, attackers, simulator, patcher, auditor, round: view.round, roundText: roundText(view, ended), ended };
}
