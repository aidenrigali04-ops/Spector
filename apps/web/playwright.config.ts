import { defineConfig, devices } from "@playwright/test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/*
 * End-to-end tests against the local stack: `pnpm db:reset && pnpm db:seed`, then `pnpm e2e`.
 *
 * They start their own dev server on port 3100, beside yours on 3000, with its own build folder so
 * the two don't collide. The server signs people in the real way, email code then authenticator,
 * even when your .env.local turns on SPECTOR_DEV_SIGN_IN_AS.
 *
 * Docs' specs (docs-*.spec.ts) run on main's local mode instead: the same server, on its own PGlite
 * database with the seeded firm and "Sign in as". `SPECTOR_E2E_PORT=3200 pnpm exec playwright test docs-`
 * runs them on port 3200.
 */
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const port = Number(process.env.SPECTOR_E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;

/*
 * The test server's own local data: a fresh database, seeded on first open, for every run
 * (SPECTOR_E2E_DATA_DIR names another place, which is emptied too, so it must have "e2e" in its path).
 * Workers load this file as well: only the process that starts the server clears it.
 */
const dataDir = process.env.SPECTOR_E2E_DATA_DIR ?? join(tmpdir(), "spector-e2e-data");
if (process.env.TEST_WORKER_INDEX === undefined) {
  if (!dataDir.includes("e2e"))
    throw new Error(
      `SPECTOR_E2E_DATA_DIR must have "e2e" in its path: ${dataDir} is emptied on every run.`,
    );
  rmSync(dataDir, { recursive: true, force: true });
}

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
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
      testIgnore: /\/docs-[^/]*$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      testIgnore: /\/docs-[^/]*$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
    // Docs: signs Dana and Priya in with "Sign in as", once, then runs docs-*.spec.ts.
    {
      name: "docs-setup",
      testMatch: /\/docs-[^/]*\.setup\.ts$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "docs",
      testMatch: /\/docs-[^/]*\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["docs-setup"],
    },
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
      // The same: this puts the run's database (and its session secret) here, not where .env.local points.
      SPECTOR_DATA_DIR: dataDir,
    },
  },
});
