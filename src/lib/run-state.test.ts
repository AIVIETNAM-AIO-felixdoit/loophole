import { describe, expect, it } from "vitest";
import type { ExpenseParams, Exploit, ParamName, Patch, PolicyModel, Step } from "@/engine/types";
import type { RunEvent, RunEventBody } from "@/orchestrator/events";
import {
  annualLoss,
  annualLossBeforeFixes,
  applyEvent,
  countExploits,
  extractEvents,
  initialRunView,
  isRunEvent,
  openLossPerAttempt,
  reduceEvents,
} from "@/lib/run-state";

const silent = { value: null, quote: null };

function expenseModel(overrides: Partial<ExpenseParams> = {}): PolicyModel {
  const params: ExpenseParams = {
    receiptThreshold: { value: 2500, quote: "Receipts are required above $25." },
    approvalThreshold: { value: 50000, quote: "Claims over $500 need approval." },
    splitClaimsAggregated: silent,
    perDiem: { value: 6000, quote: "The daily allowance is $60." },
    perDiemExcludesMealClaims: silent,
    mealCap: silent,
    duplicateCheck: silent,
    claimWindowDays: silent,
    mileageRate: silent,
    mileageExcludesFuel: silent,
    ...overrides,
  };
  return { kind: "expense", params };
}

const step: Step = {
  index: 0,
  day: 0,
  action: { type: "wait", days: 1 },
  accepted: true,
  reason: "Waiting is always allowed.",
  decidedBy: null,
  ledger: { cashOut: 0, cashIn: 0, storeCredit: 0, gifts: 0 },
};

function exploit(id: string, loss: number, params: ParamName[]): Exploit {
  return {
    id,
    plan: { title: `Plan ${id}`, actions: [{ type: "wait", days: 1 }] },
    violation: { invariant: "per_diem_plus_actuals", loss, params, explanation: "Paid twice for one day." },
    steps: [step],
    foundBy: "clerk",
  };
}

function patchFor(exploitId: string): Patch {
  return {
    exploitId,
    changes: [{ param: "perDiemExcludesMealClaims", value: true }],
    oldClause: "The daily allowance is $60.",
    newClause: "The daily allowance is $60 and replaces meal claims for that day.",
    rationale: "Stops double payment.",
  };
}

function stream(runId = "r1") {
  let seq = 0;
  return (body: RunEventBody): RunEvent => {
    seq += 1;
    return { ...body, runId, seq, at: "2026-01-01T00:00:00.000Z" };
  };
}

const text = "Receipts are required above $25. The daily allowance is $60.";

function fullRun(): RunEvent[] {
  const ev = stream();
  const fixed = "Receipts are required above $25. The daily allowance is $60 and replaces meal claims for that day.";
  const fixedModel = expenseModel({ perDiemExcludesMealClaims: { value: true, quote: "replaces meal claims for that day" } });
  return [
    ev({ type: "run_started", kind: "expense", policyText: text, attemptsPerYear: 100 }),
    ev({ type: "phase", phase: "compiling", round: 0 }),
    ev({ type: "policy_compiled", model: expenseModel(), droppedQuotes: ["made up quote"] }),
    ev({ type: "phase", phase: "attacking", round: 1 }),
    ev({ type: "agent_started", agent: "clerk", round: 1 }),
    ev({ type: "plan_rejected", agent: "clerk", title: "Claim twice", reason: "The duplicate claim was refused." }),
    ev({ type: "agent_finished", agent: "clerk", round: 1, ms: 1200, proposed: 3, proven: 2, note: null }),
    ev({ type: "exploit_proven", exploit: exploit("a", 4000, ["perDiem", "perDiemExcludesMealClaims"]), round: 1 }),
    ev({ type: "exploit_proven", exploit: exploit("b", 1000, ["mealCap"]), round: 1 }),
    ev({ type: "phase", phase: "patching", round: 1 }),
    ev({ type: "patch_proposed", patch: patchFor("a"), attempt: 1 }),
    ev({ type: "agent_started", agent: "auditor", round: 1 }),
    ev({ type: "agent_finished", agent: "auditor", round: 1, ms: 40, proposed: 2, proven: 0, note: "1 failure(s)" }),
    ev({
      type: "patch_audited",
      exploitId: "a",
      attempt: 1,
      audit: { ok: false, replayed: 2, honestChecked: 8, failures: [{ kind: "honest_customer_hurt", subject: "trip", detail: "A normal trip was paid less." }] },
    }),
    ev({ type: "patch_proposed", patch: patchFor("a"), attempt: 2 }),
    ev({ type: "agent_started", agent: "auditor", round: 1 }),
    ev({ type: "agent_finished", agent: "auditor", round: 1, ms: 30, proposed: 2, proven: 0, note: null }),
    ev({ type: "patch_audited", exploitId: "a", attempt: 2, audit: { ok: true, replayed: 2, honestChecked: 8, failures: [] } }),
    ev({ type: "patch_accepted", patch: patchFor("a"), policyText: fixed, model: fixedModel }),
    ev({ type: "run_finished", found: 2, closed: 1, openExploitIds: ["b"], policyText: fixed, model: fixedModel }),
  ];
}

describe("run-state reducer", () => {
  it("starts idle", () => {
    expect(reduceEvents([])).toEqual(initialRunView);
  });

  it("follows a full run from start to finish", () => {
    const view = reduceEvents(fullRun());
    expect(view.status).toBe("done");
    expect(view.runId).toBe("r1");
    expect(view.originalText).toBe(text);
    expect(view.currentText).toContain("replaces meal claims");
    expect(view.droppedQuotes).toEqual(["made up quote"]);
    expect(view.patches).toHaveLength(1);

    const [a, b] = view.exploits;
    expect(a.state).toBe("closed");
    expect(a.attempts).toBe(2);
    expect(a.lastFailure).toBeNull();
    expect(a.clause).toBe("The daily allowance is $60.");
    expect(b.state).toBe("open");
    expect(b.clause).toBeNull();

    expect(openLossPerAttempt(view)).toBe(1000);
    expect(annualLoss(view, 100)).toBe(100000);
    expect(annualLoss(view, -5)).toBe(0);
    expect(countExploits(view)).toEqual({ found: 2, open: 1, closed: 1 });
  });

  it("records agent work and rejected ideas", () => {
    const view = reduceEvents(fullRun());
    const clerk = view.activity.find((a) => a.agent === "clerk");
    expect(clerk).toMatchObject({ running: false, ms: 1200, proposed: 3, proven: 2 });
    expect(clerk?.rejected).toEqual([{ title: "Claim twice", reason: "The duplicate claim was refused." }]);
    const patcher = view.activity.find((a) => a.agent === "patcher");
    expect(patcher?.rejected[0]).toEqual({ title: "Plan a", reason: "A normal trip was paid less.", fixTry: 1 });
  });

  it("records what each Auditor replay covered", () => {
    const view = reduceEvents(fullRun());
    const audits = view.activity.filter((a) => a.agent === "auditor").map((a) => a.checks);
    expect(audits).toEqual([
      { replayed: 2, honest: 8, passed: false },
      { replayed: 2, honest: 8, passed: true },
    ]);
  });

  it("keeps the loss before fixes for comparison", () => {
    const view = reduceEvents(fullRun());
    expect(annualLossBeforeFixes(view, 100)).toBe(500000);
    expect(annualLoss(view, 100)).toBe(100000);
  });

  it("raises the loss when an exploit is proven and lowers it when the patch lands", () => {
    const events = fullRun();
    const proven = events.findIndex((e) => e.type === "exploit_proven");
    const accepted = events.findIndex((e) => e.type === "patch_accepted");
    expect(openLossPerAttempt(reduceEvents(events.slice(0, proven)))).toBe(0);
    expect(openLossPerAttempt(reduceEvents(events.slice(0, accepted)))).toBe(5000);
    expect(openLossPerAttempt(reduceEvents(events.slice(0, accepted + 1)))).toBe(1000);
  });

  it("ignores duplicates and sorts out-of-order events", () => {
    const events = fullRun();
    const shuffled = [...events].reverse();
    const withDupes = [...events, ...events.slice(5, 9)];
    expect(reduceEvents(shuffled)).toEqual(reduceEvents(events));
    let live = initialRunView;
    for (const e of withDupes) live = applyEvent(live, e);
    expect(live.exploits).toHaveLength(2);
  });

  it("resets on a new run and ignores stray events from the old one", () => {
    const old = stream("old");
    const fresh = stream("new");
    let view = applyEvent(initialRunView, old({ type: "run_started", kind: "store", policyText: "Old", attemptsPerYear: 5 }));
    view = applyEvent(view, fresh({ type: "run_started", kind: "expense", policyText: text, attemptsPerYear: 50 }));
    view = applyEvent(view, old({ type: "model_unavailable", reason: "old run" }));
    expect(view.runId).toBe("new");
    expect(view.kind).toBe("expense");
    expect(view.modelUnavailable).toBeNull();
  });

  it("notes when the model is unavailable", () => {
    const ev = stream();
    const view = reduceEvents([
      ev({ type: "run_started", kind: "store", policyText: "x", attemptsPerYear: 1 }),
      ev({ type: "model_unavailable", reason: "Three model calls failed in a row." }),
    ]);
    expect(view.modelUnavailable).toBe("Three model calls failed in a row.");
    expect(view.status).toBe("running");
  });

  it("closes a hole that an earlier fix already covered, with no patch of its own", () => {
    const ev = stream();
    const view = reduceEvents([
      ev({ type: "run_started", kind: "expense", policyText: text, attemptsPerYear: 10 }),
      ev({ type: "exploit_proven", exploit: exploit("a", 300, ["perDiem"]), round: 1 }),
      ev({ type: "patch_audited", exploitId: "a", attempt: 0, audit: { ok: true, failures: [], replayed: 1, honestChecked: 0 } }),
    ]);
    expect(view.exploits[0].state).toBe("closed");
    expect(view.exploits[0].patch).toBeNull();
    expect(openLossPerAttempt(view)).toBe(0);
  });

  it("reopens a closed hole when it is proven again", () => {
    const events = fullRun().filter((e) => e.type !== "run_finished");
    const again: RunEvent = {
      type: "exploit_proven",
      exploit: exploit("a", 4000, ["perDiem"]),
      round: 2,
      runId: "r1",
      seq: 100,
      at: "2026-01-01T00:00:00.000Z",
    };
    const view = reduceEvents([...events, again]);
    const a = view.exploits.find((e) => e.exploit.id === "a");
    expect(a?.state).toBe("open");
    expect(a?.round).toBe(2);
    expect(a?.patch).toBeNull();
    expect(view.exploits).toHaveLength(2);
  });

  it("marks failures and reopens exploits whose patch was still being tested", () => {
    const ev = stream();
    const view = reduceEvents([
      ev({ type: "run_started", kind: "expense", policyText: text, attemptsPerYear: 10 }),
      ev({ type: "policy_compiled", model: expenseModel(), droppedQuotes: [] }),
      ev({ type: "exploit_proven", exploit: exploit("a", 300, ["perDiem"]), round: 1 }),
      ev({ type: "patch_proposed", patch: patchFor("a"), attempt: 1 }),
      ev({ type: "run_failed", message: "Storage is down" }),
    ]);
    expect(view.status).toBe("failed");
    expect(view.error).toBe("Storage is down");
    expect(view.exploits[0].state).toBe("open");
  });
});

describe("event parsing", () => {
  it("accepts only well-formed known events", () => {
    expect(isRunEvent({ type: "phase", seq: 1, runId: "r", phase: "done", round: 1, at: "" })).toBe(true);
    expect(isRunEvent({ type: "toString", seq: 1, runId: "r" })).toBe(false);
    expect(isRunEvent({ type: "phase", seq: "1", runId: "r" })).toBe(false);
    expect(isRunEvent(null)).toBe(false);
  });

  it("extracts events from a bare array or an object", () => {
    const events = fullRun();
    expect(extractEvents(events)).toHaveLength(events.length);
    expect(extractEvents({ run: { id: "r1" }, events: [...events, { junk: true }] })).toHaveLength(events.length);
    expect(extractEvents("nope")).toEqual([]);
  });
});
