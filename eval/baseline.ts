import { z } from "zod";
import { INVARIANT_LABELS } from "@/engine";
import type { InvariantId, PolicyKind } from "@/engine/types";
import type { StructuredGenerator } from "@/llm/generate";
import { wrapUntrusted } from "@/llm/untrusted";
import { INVARIANTS, type Finding } from "./types";

export type BaselineClient = Pick<StructuredGenerator, "generateStructured">;

export const baselineSchema = z.object({
  loopholes: z
    .array(
      z.object({
        invariant: z.enum(INVARIANTS),
        clause: z.string().max(1000),
        explanation: z.string().max(1000),
      }),
    )
    .max(20),
});

export type BaselineOutput = z.infer<typeof baselineSchema>;

const SYSTEM =
  "You review business policies for loopholes: ways a customer or employee can follow the written rules and still cost the business money. " +
  "Reply with one JSON object that matches the schema.";

export function baselinePrompt(kind: PolicyKind, policyText: string): string {
  const wrapped = wrapUntrusted(policyText, { label: "POLICY", random: Math.random });
  const names = INVARIANTS.map((id) => `- ${id}: ${INVARIANT_LABELS[id]}`).join("\n");
  return [
    `This is a ${kind === "store" ? "store (returns, coupons, referrals, gifts, price adjustments)" : "employee expense"} policy.`,
    wrapped.instruction,
    wrapped.block,
    "",
    "List every loophole in this policy. Map each one to exactly one of these invariant names:",
    names,
    "",
    "For each loophole give the invariant name, the clause it comes from, and a one-sentence explanation.",
    "Only list loopholes the wording really allows. If there are none, return an empty list.",
  ].join("\n");
}

/** One plain prompt. Its answers are taken at face value: nothing is simulated. */
export async function runBaseline(
  client: BaselineClient,
  kind: PolicyKind,
  policyText: string,
  signal: AbortSignal,
): Promise<{ findings: Finding[]; raw: BaselineOutput }> {
  const raw = await client.generateStructured({
    role: "compiler",
    schema: baselineSchema,
    system: SYSTEM,
    prompt: baselinePrompt(kind, policyText),
    signal,
  });
  const invariants: InvariantId[] = raw.loopholes.map((loophole) => loophole.invariant);
  return { findings: invariants.map((invariant) => ({ invariant, closed: null })), raw };
}
