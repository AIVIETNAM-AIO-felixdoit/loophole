import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Runner for `npm run eval` only. Unit tests in eval/ run under the main vitest.config.ts. */
export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
  test: {
    include: ["eval/run.ts"],
    environment: "node",
    // The report is printed to the terminal as-is.
    disableConsoleIntercept: true,
  },
});
