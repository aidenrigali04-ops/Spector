import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Builds the migrated database's saved copy once, before the files start, instead of in every worker at once.
    globalSetup: ["./test/global-setup.ts"],
  },
});
