import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@/": fileURLToPath(new URL("./src/", import.meta.url)),
      // `server-only` throws outside a React Server Components bundle; tests run in plain Node.
      "server-only": fileURLToPath(new URL("./src/test/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // One temp folder per run, removed when it ends.
    globalSetup: ["./src/test/temp-run-dir.ts"],
    // Every test file gets its own empty data folder: never the real `.spector-data`.
    setupFiles: ["./src/test/isolated-data-dir.ts"],
    // Tests that open the local database (a `beforeAll` that starts it) can wait well past 60s when the
    // whole gate runs in parallel.
    hookTimeout: 180_000,
  },
});
