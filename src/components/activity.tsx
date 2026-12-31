import { AGENTS, count, plural } from "@/components/format";
import { plainNames, planTitle } from "@/components/names";
import type { AgentActivity, RejectedIdea } from "@/lib/run-state";

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

/** One sentence in the agent's own terms. Only attackers report "proven", because only their plans can be. */
export function agentSummary(entry: AgentActivity): string {
  const time = entry.ms !== null ? ` in ${seconds(entry.ms)}` : "";
  switch (entry.agent) {
    case "compiler":
      if (entry.running) return "Reading the policy.";
      return entry.proposed !== null ? `Read ${plural(entry.proposed, "rule", "rules")} from the policy${time}.` : `Done${time}.`;
    case "patcher":
      if (entry.running) return "Writing a fix.";
      if (entry.proposed === null) return `Done${time}.`;
      return entry.proposed > 0 ? `Wrote a fix${time}.` : `Could not write a fix${time}.`;
    case "auditor": {
      if (entry.running) return "Replaying tricks and honest customers.";
      const checks = entry.checks;
      if (checks) {
        const verdict = checks.passed ? "The fix passed." : "The fix failed.";
        return `Replayed ${plural(checks.replayed, "trick", "tricks")} and checked ${plural(checks.honest, "honest customer", "honest customers")}${time}. ${verdict}`;
      }
      return entry.proposed !== null ? `Replayed ${plural(entry.proposed, "trick", "tricks")}${time}.` : `Done${time}.`;
    }
    default: {
      if (entry.running) return "Trying ideas.";
      if (entry.proposed === null) return `Done${time}.`;
      const down = entry.rejected.length > 0 ? `, ${count(entry.rejected.length)} turned down` : "";
      return `Tried ${plural(entry.proposed, "idea", "ideas")}, ${count(entry.proven ?? 0)} proven by the simulator${down}${time}.`;
    }
  }
}

/** The orchestrator's note, minus the ones the summary already says in plain words. */
function noteFor(entry: AgentActivity): string | null {
  if (!entry.note) return null;
  if (entry.agent === "auditor" && /failure\(s\)$/.test(entry.note)) return null;
  if (/^\d+ already proven$/.test(entry.note)) {
    const n = Number.parseInt(entry.note, 10);
    return `${plural(n, "idea repeated a loophole", "ideas repeated loopholes")} already proven.`;
  }
  return entry.note;
}

function ideaTitle(idea: RejectedIdea): string {
  const title = planTitle(idea.title);
  return idea.fixTry !== undefined ? `Fix for \u201C${title}\u201D, try ${idea.fixTry}` : title;
}

function turnedDownLabel(entry: AgentActivity): string {
  return entry.agent === "patcher"
    ? `${plural(entry.rejected.length, "fix", "fixes")} failed the replay`
    : `${plural(entry.rejected.length, "idea", "ideas")} turned down`;
}

/** Quiet log of what each agent did and which ideas the simulator turned down. */
export function Activity({ activity }: { activity: AgentActivity[] }) {
  return (
    <section aria-labelledby="activity-title" className="bg-sheet/60 px-5 py-5 sm:px-8">
      <h2 id="activity-title" className="text-lg font-semibold">
        What the agents did
      </h2>
      {activity.length === 0 ? (
        <p className="mt-2 text-sm">Nothing yet. Each agent will show up here as it starts work.</p>
      ) : (
        <ol className="mt-3 space-y-3 text-sm">
          {activity.map((entry) => {
            const agent = AGENTS[entry.agent];
            const note = noteFor(entry);
            return (
              <li key={entry.key}>
                <p>
                  <span className="font-semibold">{agent.name}</span>
                  {entry.round > 0 ? `, round ${entry.round}` : ""}. {agentSummary(entry)}
                </p>
                {note && <p>{note}</p>}
                {entry.rejected.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer font-semibold underline underline-offset-2">{turnedDownLabel(entry)}</summary>
                    <ul className="mt-1 space-y-1 border-l-2 border-ink/25 pl-3">
                      {entry.rejected.map((idea, i) => (
                        <li key={`${entry.key}-${i}`} className="[overflow-wrap:anywhere]">
                          <span className="font-semibold">{ideaTitle(idea)}.</span> {plainNames.text(idea.reason)}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
