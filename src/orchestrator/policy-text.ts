import { wrapUntrusted } from "@/llm/untrusted";
import { MAX_CLAUSE_CHARS, MAX_PATCHED_CHARS } from "@/orchestrator/schemas";

export type ClauseEdit = { ok: true; text: string } | { ok: false; reason: string };

interface Span {
  start: number;
  end: number;
}

/**
 * Sentence spans in `text`, trimmed. A period only ends a sentence when followed by
 * whitespace, so "$0.68" stays whole. A newline always ends one.
 */
function sentenceSpans(text: string): Span[] {
  const out: Span[] = [];
  const push = (from: number, to: number) => {
    let s = from;
    let e = to;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ start: s, end: e });
  };
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") {
      push(start, i);
      start = i + 1;
    } else if ((c === "." || c === "!" || c === "?") && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      push(start, i + 1);
      start = i + 1;
    }
  }
  push(start, text.length);
  return out;
}

/** Splits text into sentences. Each result is a verbatim substring of the input. */
export function splitSentences(text: string): string[] {
  return sentenceSpans(text).map((s) => text.slice(s.start, s.end));
}

/**
 * Where `clause` occurs in `text` as one or more whole sentences: it starts where a
 * sentence starts and ends where a sentence ends. Null when no occurrence lines up.
 */
export function wholeSentenceAt(text: string, clause: string): Span | null {
  if (!clause) return null;
  const spans = sentenceSpans(text);
  const starts = new Set(spans.map((s) => s.start));
  const ends = new Set(spans.map((s) => s.end));
  for (let at = text.indexOf(clause); at >= 0; at = text.indexOf(clause, at + 1)) {
    if (starts.has(at) && ends.has(at + clause.length)) return { start: at, end: at + clause.length };
  }
  return null;
}

/** The whole sentence or sentences around the first occurrence of `fragment`, or null when it is absent. */
export function sentencesAround(text: string, fragment: string): string | null {
  const at = fragment ? text.indexOf(fragment) : -1;
  if (at < 0) return null;
  const end = at + fragment.length;
  const covering = sentenceSpans(text).filter((s) => s.end > at && s.start < end);
  if (covering.length === 0) return null;
  return text.slice(covering[0].start, covering[covering.length - 1].end);
}

/**
 * Applies a clause edit to the policy text. `oldClause: null` appends the new clause
 * as its own paragraph. A non-null `oldClause` must be one or more whole sentences of the
 * policy, copied verbatim, so a fragment such as "30" cannot be swapped mid-phrase.
 */
export function applyClauseEdit(text: string, oldClause: string | null, newClause: string): ClauseEdit {
  const clause = newClause.trim();
  if (!clause) return { ok: false, reason: "The new clause is empty." };
  if (clause.length > MAX_CLAUSE_CHARS) return { ok: false, reason: `The new clause is longer than ${MAX_CLAUSE_CHARS} characters.` };
  if (oldClause === null) {
    const base = text.trimEnd();
    return { ok: true, text: base ? `${base}\n\n${clause}` : clause };
  }
  const old = oldClause.trim();
  if (!old) return { ok: false, reason: "The clause to replace is empty." };
  if (old.length > MAX_CLAUSE_CHARS) {
    return { ok: false, reason: `The clause to replace is longer than ${MAX_CLAUSE_CHARS} characters.` };
  }
  if (!text.includes(old)) return { ok: false, reason: "The clause to replace is not a verbatim part of the policy." };
  const span = wholeSentenceAt(text, old);
  if (!span) return { ok: false, reason: "The clause to replace must be one or more whole sentences of the policy." };
  // slice instead of String.replace so "$&" and similar in the new clause stay literal.
  return { ok: true, text: text.slice(0, span.start) + clause + text.slice(span.end) };
}

/** Caps and fences untrusted policy text for a prompt, with a line explaining the markers. */
export function policyBlock(text: string): string {
  const wrapped = wrapUntrusted(text, { label: "POLICY", random: Math.random, max: MAX_PATCHED_CHARS });
  return `${wrapped.instruction}\n${wrapped.block}`;
}
