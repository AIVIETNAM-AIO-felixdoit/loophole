import { describe, expect, it } from "vitest";
import { healthReport } from "@/app/api/health/report";

describe("healthReport", () => {
  it("returns only ok, model and storage as booleans", () => {
    const report = healthReport({ META_API_KEY: "k", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "s" });
    expect(report).toEqual({ ok: true, model: true, storage: true });
    expect(Object.keys(report).sort()).toEqual(["model", "ok", "storage"]);
  });

  it("reports nothing configured as healthy, without a model or storage", () => {
    expect(healthReport({})).toEqual({ ok: true, model: false, storage: false });
  });

  it("says not ok for half a configuration, without naming variables or the model", () => {
    const anthropic = healthReport({ ANTHROPIC_API_KEY: "k" });
    expect(anthropic).toEqual({ ok: false, model: false, storage: false });
    const supabase = healthReport({ SUPABASE_URL: "https://x.supabase.co" });
    expect(supabase).toEqual({ ok: false, model: false, storage: false });
    const text = JSON.stringify(healthReport({ META_API_KEY: "k", META_MODEL: "secret-model-id" }));
    expect(text).not.toMatch(/secret-model-id|meta|ANTHROPIC/i);
  });
});
