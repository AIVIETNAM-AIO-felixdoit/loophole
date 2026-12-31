"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { PolicyKind } from "@/engine/types";
import type { RunEvent } from "@/orchestrator/events";
import { applyEvent, initialRunView, isRunEvent, type RunView } from "@/lib/run-state";

export type Transport = "idle" | "connecting" | "streaming" | "finished" | "cancelled" | "error";

export interface RunInput {
  policyText: string;
  kind: PolicyKind;
  attemptsPerYear: number;
}

export interface NdjsonDecoder {
  /** Feed decoded text; returns every complete line parsed as JSON. */
  push(chunk: string): unknown[];
  /** Parse whatever is left after the stream ends. */
  flush(): unknown[];
}

export function createNdjsonDecoder(): NdjsonDecoder {
  let buffer = "";
  const parseInto = (line: string, out: unknown[]) => {
    const trimmed = line.trim();
    if (trimmed === "") return;
    try {
      const value: unknown = JSON.parse(trimmed);
      out.push(value);
    } catch {
      // A malformed line is skipped so one bad event cannot end the run view.
    }
  };
  return {
    push(chunk) {
      buffer += chunk;
      const out: unknown[] = [];
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        parseInto(buffer.slice(0, newline), out);
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
      return out;
    },
    flush() {
      const out: unknown[] = [];
      parseInto(buffer, out);
      buffer = "";
      return out;
    },
  };
}

function detailFrom(body: string): string | null {
  const text = body.trim();
  if (text === "" || text.startsWith("<")) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null) {
      const record = parsed as Record<string, unknown>;
      const message = record.error ?? record.message;
      if (typeof message === "string" && message.trim() !== "") return message.trim();
    }
    return null;
  } catch {
    return text.slice(0, 200);
  }
}

const FIELD_HELP: Record<string, string> = {
  policyText: "The policy needs between 20 and 8,000 characters.",
  attemptsPerYear: "Attempts per year must be a whole number from 1 to 1,000,000.",
  kind: "Pick a policy type.",
};

/** Reads the `issues` list that /api/runs returns with a 400. */
function issuesFrom(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return null;
    const issues = (parsed as Record<string, unknown>).issues;
    if (!Array.isArray(issues)) return null;
    const help = new Set<string>();
    for (const issue of issues) {
      if (typeof issue !== "object" || issue === null) continue;
      const path = (issue as Record<string, unknown>).path;
      const field = typeof path === "string" ? path.split(".")[0] : "";
      if (FIELD_HELP[field]) help.add(FIELD_HELP[field]);
    }
    return help.size > 0 ? [...help].join(" ") : null;
  } catch {
    return null;
  }
}

/** Turns a failed HTTP response into a sentence a non-engineer can act on. */
export function describeHttpError(status: number, body: string): string {
  const detail = detailFrom(body);
  if (status === 429) return "Too many checks from your connection. Wait a minute, then try again.";
  if (status === 400 || status === 422) {
    const fields = issuesFrom(body);
    if (fields) return `The policy could not be checked. ${fields}`;
    return detail ? `The policy could not be checked: ${detail}` : "The policy could not be checked. Make sure the text is not empty and under 8,000 characters.";
  }
  if (status === 413) return "The policy is too long. Keep it under 8,000 characters.";
  if (status >= 500) return "The server ran into a problem. Try again in a moment.";
  return detail ?? `The server refused the request (error ${status}).`;
}

class RunRequestError extends Error {}

type Action = { type: "events"; events: RunEvent[] } | { type: "reset" };

function reducer(state: RunView, action: Action): RunView {
  return action.type === "reset" ? initialRunView : action.events.reduce(applyEvent, state);
}

export interface UseRun {
  view: RunView;
  transport: Transport;
  error: string | null;
  start: (input: RunInput) => void;
  cancel: () => void;
  reset: () => void;
}

export function useRun(): UseRun {
  const [view, dispatch] = useReducer(reducer, initialRunView);
  const [transport, setTransport] = useState<Transport>("idle");
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = useCallback(async (input: RunInput) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const isCurrent = () => controllerRef.current === controller;
    dispatch({ type: "reset" });
    setError(null);
    setTransport("connecting");

    let terminal = false;
    const deliver = (items: unknown[]) => {
      const events = items.filter(isRunEvent);
      if (events.some((e) => e.type === "run_finished" || e.type === "run_failed")) terminal = true;
      if (events.length > 0 && isCurrent()) dispatch({ type: "events", events });
    };

    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/x-ndjson" },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new RunRequestError(describeHttpError(response.status, body));
      }
      if (!response.body) throw new RunRequestError("The server sent nothing back. Try again.");
      if (isCurrent()) setTransport("streaming");

      const reader = response.body.getReader();
      const text = new TextDecoder();
      const lines = createNdjsonDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        deliver(lines.push(text.decode(value, { stream: true })));
      }
      deliver(lines.push(text.decode()));
      deliver(lines.flush());

      if (!isCurrent()) return;
      controllerRef.current = null;
      if (terminal) {
        setTransport("finished");
      } else {
        setError("The connection closed before the check finished. The results so far are shown. Try again to finish.");
        setTransport("error");
      }
    } catch (err) {
      // Cancelled or replaced by a newer run: that path has already set its own state.
      if (!isCurrent()) return;
      controllerRef.current = null;
      setError(
        err instanceof RunRequestError
          ? err.message
          : "Could not reach the server. Check your connection and try again.",
      );
      setTransport("error");
    }
  }, []);

  const start = useCallback((input: RunInput) => {
    void run(input);
  }, [run]);

  const cancel = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controllerRef.current = null;
    controller.abort();
    setTransport("cancelled");
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    dispatch({ type: "reset" });
    setError(null);
    setTransport("idle");
  }, []);

  return { view, transport, error, start, cancel, reset };
}
