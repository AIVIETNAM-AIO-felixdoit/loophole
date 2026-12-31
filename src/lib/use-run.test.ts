import { describe, expect, it } from "vitest";
import { createNdjsonDecoder, describeHttpError } from "@/lib/use-run";

describe("NDJSON decoder", () => {
  it("joins lines split across chunk boundaries", () => {
    const decoder = createNdjsonDecoder();
    expect(decoder.push('{"a":1}\n{"b"')).toEqual([{ a: 1 }]);
    expect(decoder.push(':2}\n{"c":')).toEqual([{ b: 2 }]);
    expect(decoder.push("3}")).toEqual([]);
    expect(decoder.flush()).toEqual([{ c: 3 }]);
  });

  it("handles several lines in one chunk, CRLF and blank lines", () => {
    const decoder = createNdjsonDecoder();
    expect(decoder.push('{"a":1}\r\n\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(decoder.flush()).toEqual([]);
  });

  it("skips malformed lines and keeps going", () => {
    const decoder = createNdjsonDecoder();
    expect(decoder.push('not json\n{"ok":true}\n')).toEqual([{ ok: true }]);
  });

  it("copes with one character at a time", () => {
    const decoder = createNdjsonDecoder();
    const input = '{"text":"line one\\nline two"}\n{"n":2}\n';
    const out: unknown[] = [];
    for (const ch of input) out.push(...decoder.push(ch));
    expect(out).toEqual([{ text: "line one\nline two" }, { n: 2 }]);
  });
});

describe("HTTP error messages", () => {
  it("explains rate limits without jargon", () => {
    expect(describeHttpError(429, "")).toMatch(/Wait a minute/);
  });

  it("passes through a validation message", () => {
    expect(describeHttpError(400, JSON.stringify({ error: "Policy text is empty." }))).toBe(
      "The policy could not be checked: Policy text is empty.",
    );
  });

  it("names the field when the API returns issues", () => {
    const body = JSON.stringify({ error: "Invalid request body.", issues: [{ path: "attemptsPerYear", message: "Too small" }] });
    expect(describeHttpError(400, body)).toBe(
      "The policy could not be checked. Attempts per year must be a whole number from 1 to 1,000,000.",
    );
  });

  it("hides server internals", () => {
    expect(describeHttpError(500, "<html>stack trace</html>")).toBe("The server ran into a problem. Try again in a moment.");
  });
});
