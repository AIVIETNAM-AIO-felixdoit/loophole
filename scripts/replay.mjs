// npm run replay -- <tests.json> [new-policy.txt]
// Tries every recorded trick again: on the fixed rules in the file, or on a new policy text.
// Exits with 1 when a trick still works, so it can guard a policy in CI.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createViteServer } from "vitest/node";

const [suitePath, policyPath] = process.argv.slice(2);
if (!suitePath) {
  console.error("Usage: npm run replay -- <tests.json> [new-policy.txt]");
  process.exit(2);
}
const root = fileURLToPath(new URL("..", import.meta.url));
if (existsSync(`${root}.env.local`)) process.loadEnvFile(`${root}.env.local`);

// Vite is already here through Vitest. It resolves TypeScript and the "@/" alias.
const server = await createViteServer({
  root,
  configFile: false,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, watch: null, ws: false },
  optimizeDeps: { noDiscovery: true },
  resolve: { alias: { "@": `${root}src` } },
});
try {
  const { replaySuite, suiteSchema } = await server.ssrLoadModule("/src/lib/replay-suite.ts");
  const suite = suiteSchema.parse(JSON.parse(readFileSync(suitePath, "utf8")));
  let rules = suite.rules.fixed;
  let label = "the fixed policy in this file";
  if (policyPath) {
    const { createGenerator, systemClock, systemSleep } = await server.ssrLoadModule("/src/llm/generate.ts");
    const { selectProvider } = await server.ssrLoadModule("/src/llm/select.ts");
    const { compileWithModel } = await server.ssrLoadModule("/src/orchestrator/agents/compiler.ts");
    const { compileWithKeywords } = await server.ssrLoadModule("/src/orchestrator/fallback-compiler.ts");
    const text = readFileSync(policyPath, "utf8").trim();
    const provider = selectProvider();
    const compiled = provider
      ? await compileWithModel(
          createGenerator({ provider, clock: systemClock, sleep: systemSleep, random: Math.random }),
          suite.kind,
          text,
          AbortSignal.timeout(60_000),
        )
      : compileWithKeywords(suite.kind, text);
    rules = compiled.model;
    label = `${policyPath}, read by ${provider ? provider.model : "the keyword reader (no model key set)"}`;
  }
  const results = replaySuite(suite, rules);
  console.log(`Replaying ${results.length} tricks on ${label}`);
  for (const r of results) {
    console.log(`${r.works ? "OPEN   " : "blocked"}  ${r.title}${r.works ? `, $${(r.lossCents / 100).toFixed(2)} per attempt` : ""}`);
  }
  const open = results.filter((r) => r.works).length;
  console.log(open === 0 ? "Every trick is blocked." : `${open} of ${results.length} tricks still work.`);
  process.exitCode = open === 0 ? 0 : 1;
} finally {
  await server.close();
}
