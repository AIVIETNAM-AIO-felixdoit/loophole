import { z } from "zod";
import { planVariants, simulate, validatePolicy } from "@/engine";
import type { PolicyModel } from "@/engine/types";
import { actionSchema, MAX_PLAN_ACTIONS } from "@/orchestrator/schemas";

/** Replays the tests file a finished run lets people download. Used by `npm run replay`. */

const rulesSchema = z.custom<PolicyModel>((value) => {
  try {
    return validatePolicy(value as PolicyModel).length === 0;
  } catch {
    return false;
  }
}, "not a valid set of policy rules");

export const suiteSchema = z.object({
  format: z.literal("loophole-regression-v1"),
  kind: z.enum(["store", "expense"]),
  rules: z.object({ original: rulesSchema, fixed: rulesSchema }),
  cases: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      invariant: z.string(),
      actions: z.array(actionSchema).min(1).max(MAX_PLAN_ACTIONS),
      expected: z.object({ fixedPolicy: z.enum(["blocked", "still_open"]) }),
    }),
  ),
});

export type ReplaySuite = z.infer<typeof suiteSchema>;

export interface CaseResult {
  id: string;
  title: string;
  /** True when the trick, or an easy variant of it, still breaks the same invariant. */
  works: boolean;
  lossCents: number;
}

export function replaySuite(suite: Pick<ReplaySuite, "cases">, rules: PolicyModel): CaseResult[] {
  return suite.cases.map(({ id, title, invariant, actions }) => {
    let lossCents = 0;
    let works = false;
    const plan = { title, actions };
    for (const variant of [plan, ...planVariants(plan)]) {
      for (const violation of simulate(rules, variant).violations) {
        if (violation.invariant !== invariant) continue;
        works = true;
        lossCents = Math.max(lossCents, violation.loss);
      }
    }
    return { id, title, works, lossCents };
  });
}
