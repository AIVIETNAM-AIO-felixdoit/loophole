"use client";

import { useId, useState, type ReactNode } from "react";
import type { AgentName, PolicyKind } from "@/engine/types";
import { Activity } from "@/components/activity";
import { BeforeAfter } from "@/components/before-after";
import { Counter } from "@/components/counter";
import { FinishPanel } from "@/components/finish-panel";
import { count, outcomeSentence, statusSentence } from "@/components/format";
import { parseAttempts } from "@/components/palette";
import { Sheet } from "@/components/sheet";
import { Slip } from "@/components/slip";
import { TeamBand } from "@/components/team-band";
import { teamModel } from "@/components/team-model";
import { annualLoss, annualLossBeforeFixes, countExploits, openLossPerAttempt, type RunView } from "@/lib/run-state";
import type { Transport } from "@/lib/use-run";

interface BoardProps {
  view: RunView;
  transport: Transport;
  attemptsText: string;
  onAttemptsText: (text: string) => void;
  /** Policy kind chosen before the server confirms it, so the routing slip shows the right attackers. */
  kind?: PolicyKind;
  /** Sample picker and run button, shown above the sheet. */
  controls?: ReactNode;
  /** Shown in place of the marked sheet while the policy is being edited. */
  editor?: ReactNode;
  /** Shown on the sheet until the server echoes the policy back. */
  fallbackText?: string;
  notices?: ReactNode;
  /** Play the punch and strip animations for events as they arrive. */
  animate: boolean;
  /** True on the saved-run page. */
  onSavedPage?: boolean;
}

const NOT_ATTACKERS: ReadonlySet<AgentName> = new Set<AgentName>(["compiler", "patcher", "auditor"]);

function slipsEmptyText(view: RunView, transport: Transport): string {
  if (view.status === "idle" && transport !== "connecting") {
    return "Each proven loophole prints here as a receipt: the steps someone takes, the money in and out, and what it costs you.";
  }
  if (view.status === "done") {
    const tried = view.activity.filter((a) => !NOT_ATTACKERS.has(a.agent)).reduce((sum, a) => sum + (a.proposed ?? 0), 0);
    return tried > 0
      ? `No loopholes were proven. The attackers tried ${count(tried)} ideas and the simulator turned every one down.`
      : "No loopholes were proven against this policy.";
  }
  if (view.status === "failed" || transport === "cancelled" || transport === "error") {
    return "Nothing was proven before the check ended.";
  }
  return "Nothing proven yet. An idea only shows up here after the simulator reproduces it.";
}

/** Folded state the person chose for a slip. Without a choice, open slips are expanded and closed ones folded. */
type Choices = Record<string, boolean>;

export function Board({
  view,
  transport,
  attemptsText,
  onAttemptsText,
  kind = "store",
  controls,
  editor,
  fallbackText = "",
  notices,
  animate,
  onSavedPage = false,
}: BoardProps) {
  const [expandedChoice, setExpandedChoice] = useState<Choices>({});
  const [replayId, setReplayId] = useState<string | null>(null);
  const baseId = useId();
  const attemptsId = `${baseId}-attempts`;
  const attempts = parseAttempts(attemptsText);
  const { open } = countExploits(view);
  const settled =
    view.status === "done" || view.status === "failed" || transport === "cancelled" || transport === "error";
  const running = !settled && (view.status === "running" || transport === "connecting" || transport === "streaming");
  const indexOf = new Map(view.exploits.map((e, i) => [e.exploit.id, i]));
  const domIdFor = (i: number) => `${baseId}-slip-${i}`;
  const status = statusSentence(view, transport) || "Not checked yet.";
  const showTeam = view.status !== "idle" || transport === "connecting" || transport === "streaming";

  // Newest on top while the attackers work; in number order once the check has ended.
  const ordered = view.exploits.map((e, i) => ({ e, i }));
  if (running) ordered.reverse();

  // Keyed by state too, so a slip folds when its hole closes and opens again if the hole reopens.
  const choiceKey = (id: string, state: string) => `${id}:${state === "closed" ? "closed" : "open"}`;
  const isExpanded = (id: string, state: string) => expandedChoice[choiceKey(id, state)] ?? state !== "closed";

  // Only runs on a click or key press on a hole, so nothing scrolls by itself while a check is on.
  const openSlip = (exploitId: string) => {
    const index = indexOf.get(exploitId);
    if (index === undefined) return;
    const state = view.exploits[index].state;
    setExpandedChoice((c) => ({ ...c, [choiceKey(exploitId, state)]: true }));
    requestAnimationFrame(() => document.getElementById(domIdFor(index))?.focus());
  };

  return (
    <div className="mx-auto flex w-full max-w-[90rem] flex-col gap-5 px-3 pb-16 sm:px-6 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-8">
      <div className="contents lg:col-start-1 lg:row-start-1 lg:flex lg:flex-col lg:gap-5">
        <section aria-labelledby="sheet-title" className="order-2 flex flex-col gap-3">
          <h2 id="sheet-title" className="sr-only">
            Your policy
          </h2>
          <FinishPanel view={view} transport={transport} onSavedPage={onSavedPage} />
          {controls}
          {showTeam && <TeamBand team={teamModel(view, kind, settled)} />}
          {notices}
          {editor ?? (
            <Sheet
              text={view.currentText || fallbackText}
              exploits={view.exploits}
              animate={animate}
              numberOf={(id) => (indexOf.get(id) ?? 0) + 1}
              onOpen={openSlip}
            />
          )}
        </section>
        <div className="order-4 flex flex-col gap-5">
          {view.status !== "idle" && <BeforeAfter view={view} />}
          {view.status !== "idle" && <Activity activity={view.activity} />}
        </div>
      </div>

      <div className="contents lg:col-start-2 lg:row-start-1 lg:block lg:self-stretch">
        <div className="sticky top-0 z-20 order-1 -mx-3 sm:-mx-6 lg:top-4 lg:mx-0">
          <Counter
            annual={annualLoss(view, attempts)}
            beforeFixes={annualLossBeforeFixes(view, attempts)}
            perAttempt={openLossPerAttempt(view)}
            open={open}
            status={status}
            outcome={outcomeSentence(view, transport)}
            idle={view.status === "idle"}
            attemptsId={attemptsId}
            attemptsText={attemptsText}
            onAttemptsText={onAttemptsText}
          />
        </div>
        <section aria-labelledby="slips-title" className="order-3 flex flex-col gap-4 lg:mt-5">
          <h2 id="slips-title" className="text-lg font-semibold">
            Proven loopholes
          </h2>
          {view.exploits.length === 0 ? (
            <p className="text-sm">{slipsEmptyText(view, transport)}</p>
          ) : (
            <ol className="flex flex-col gap-4">
              {ordered.map(({ e, i }) => {
                const id = e.exploit.id;
                const expanded = isExpanded(id, e.state);
                return (
                  <li key={id} value={i + 1}>
                    <Slip
                      view={e}
                      n={i + 1}
                      expanded={expanded}
                      onExpand={() => setExpandedChoice((c) => ({ ...c, [choiceKey(id, e.state)]: !expanded }))}
                      replayOpen={replayId === id}
                      onToggleReplay={() => setReplayId((current) => (current === id ? null : id))}
                      settled={settled}
                      domId={domIdFor(i)}
                    />
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
