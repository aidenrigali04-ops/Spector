import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Builds the migrated database's saved copy once, before the files start, instead of in every worker at once.
    globalSetup: ["./test/global-setup.ts"],
    // Every file opens a migrated database and many seed a firm before their first test. On a busy runner that can
    // take longer than vitest's 10 seconds for a hook and 5 for a test (seen on CI, 2026-12-28).
    hookTimeout: 60_000,
    testTimeout: 20_000,
  },
});
