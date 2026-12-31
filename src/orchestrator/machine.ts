import type { Phase } from "@/orchestrator/events";

/**
 * Legal phase transitions. `done` and `failed` are reachable from every live phase
 * because the time budget or an error can end a run at any point.
 * `verifying -> patching` is a retry or the next hole; `patching -> attacking` happens
 * when no patch could be drafted for the last hole of a round that closed others.
 */
export const TRANSITIONS: Readonly<Record<Phase, readonly Phase[]>> = {
  compiling: ["attacking", "done", "failed"],
  attacking: ["patching", "done", "failed"],
  patching: ["verifying", "attacking", "done", "failed"],
  verifying: ["patching", "attacking", "done", "failed"],
  done: [],
  failed: [],
};

export class IllegalTransitionError extends Error {
  constructor(
    readonly from: Phase,
    readonly to: Phase,
  ) {
    super(`Illegal phase transition: ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export function canTransition(from: Phase, to: Phase): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(phase: Phase): boolean {
  return TRANSITIONS[phase].length === 0;
}

export class PhaseMachine {
  private current: Phase;

  constructor(initial: Phase = "compiling") {
    this.current = initial;
  }

  get phase(): Phase {
    return this.current;
  }

  /** Throws IllegalTransitionError when the move is not in the table. */
  transition(to: Phase): Phase {
    if (!canTransition(this.current, to)) throw new IllegalTransitionError(this.current, to);
    this.current = to;
    return to;
  }
}
