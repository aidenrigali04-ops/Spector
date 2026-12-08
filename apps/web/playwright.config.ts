import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";

/*
 * End-to-end tests against the local stack: `pnpm db:reset && pnpm db:seed`, then `pnpm e2e`.
 *
 * They start their own dev server on port 3100, beside yours on 3000, with its own build folder so
 * the two don't collide. The server signs people in the real way, email code then authenticator,
 * even when your .env.local turns on SPECTOR_DEV_SIGN_IN_AS.
 */
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const port = 3100;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  // One seeded firm, one mailbox: tests run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    // Signs Rachel Lee and Avery Chen in once and saves their sessions for the tests that use them.
    { name: "setup", testMatch: /.*\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, dependencies: ["setup"] },
  ],
  webServer: {
    command: `pnpm exec next dev --port ${port}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      SPECTOR_NEXT_DIST_DIR: ".next-e2e",
      // Next doesn't override a variable that's already set, even to nothing: this keeps the
      // development sign-in shortcut off here.
      SPECTOR_DEV_SIGN_IN_AS: "",
    },
  },
});
