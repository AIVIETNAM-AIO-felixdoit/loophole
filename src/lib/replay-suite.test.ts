import { describe, expect, it } from "vitest";
import { buildRegressionSuite } from "@/components/sheet-model";
import { initialRunView, applyEvent } from "@/lib/run-state";
import { replaySuite, suiteSchema } from "@/lib/replay-suite";
import { runPipeline } from "@/orchestrator/run";
import { SAMPLES } from "@/orchestrator/samples";

describe("replaySuite", () => {
  it("replays a downloaded tests file: every trick works before the fixes and none after", async () => {
    let view = initialRunView;
    const { kind, text } = SAMPLES[0];
    const events = runPipeline({
      runId: "r", kind, policyText: text, attemptsPerYear: 1, deps: { model: null }, signal: new AbortController().signal,
    });
    for await (const event of events) view = applyEvent(view, event);

    const suite = suiteSchema.parse(JSON.parse(JSON.stringify(buildRegressionSuite(view))));
    expect(suite.cases.length).toBeGreaterThan(0);
    expect(replaySuite(suite, suite.rules.original).every((c) => c.works)).toBe(true);
    expect(replaySuite(suite, suite.rules.fixed).some((c) => c.works)).toBe(false);
  });

  it("rejects a file that is not a tests file", () => {
    expect(suiteSchema.safeParse({ format: "other" }).success).toBe(false);
  });
});
