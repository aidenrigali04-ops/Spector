import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/*
 * End-to-end tests against the local stack: `pnpm db:reset && pnpm db:seed`, then `pnpm e2e`.
 *
 * They start their own dev server on port 3100, beside yours on 3000, with its own build folder so
 * the two don't collide. The server signs people in the real way, email code then authenticator,
 * even when your .env.local turns on SPECTOR_DEV_SIGN_IN_AS.
 *
 * Docs' specs (docs-*.spec.ts) run on main's local mode instead: the same server, on its own PGlite
 * database with the seeded firm and "Sign in as". `SPECTOR_E2E_PORT=3200 pnpm e2e:docs` runs them on port 3200.
 * Main's projects (setup, chromium) and the docs projects need different servers (the local stack against local
 * mode), so run them apart: `pnpm e2e` is main's, `pnpm e2e:docs` is Docs'.
 *
 * The acceptance list (acceptance-*.spec.ts, M1 Slice 7) runs on local mode too: its setup plants Hale & Ortiz LLP
 * and Northgate Law PLLC through the Clients test-data route (/api/crm/e2e) and signs their people in.
 * `SPECTOR_E2E_PORT=3400 pnpm e2e:acceptance` runs it on port 3400.
 *
 * The integrations specs (integrations-*.spec.ts) run on local mode with HubSpot turned on, against a WorkOS and a HubSpot
 * the spec makes up (integrations-support.ts): `SPECTOR_E2E_PORT=3500 pnpm e2e:integrations`. Every other project's server
 * has every tool off, as the live site does.
 */
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const port = Number(process.env.SPECTOR_E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;

/*
 * The test server's own local data: a fresh database, seeded on first open, for every run (SPECTOR_E2E_DATA_DIR
 * names another place, which is emptied too, so it must have "e2e" in its path). By default it lives in this
 * checkout's git-ignored .spector-data, one folder per port, so two worktrees (or two ports) never share one.
 * It is emptied by the web server's own start-up command below, so only a run that starts the server clears it:
 * not listing tests, the editor's test list, or the workers that load this file.
 */
const dataDir =
  process.env.SPECTOR_E2E_DATA_DIR ?? join(process.cwd(), ".spector-data", `e2e-${port}`);
if (!dataDir.includes("e2e"))
  throw new Error(
    `SPECTOR_E2E_DATA_DIR must have "e2e" in its path: ${dataDir} is emptied on every run.`,
  );

/*
 * SPECTOR_E2E_BUILD=production serves a production build instead of the dev server, for Docs' measurements
 * (`SPECTOR_E2E_BUILD=production SPECTOR_E2E_PORT=3200 pnpm e2e:docs:perf`): `next build`, then `next start`. The
 * start runs with NODE_ENV=test, so local mode stays on (a production NODE_ENV refuses the local database,
 * lib/local-db.ts); the bundles are the production ones. The build sits beside the dev server's in .next-e2e.
 */
const production = process.env.SPECTOR_E2E_BUILD === "production";

/* SPECTOR_E2E_VERIFY=1 starts the citation checker beside the server (services/verify, with uv), or uses the one running. */
const verify = {
  command: `${process.env.UV_BIN?.trim() || "uv"} run --frozen uvicorn spector_verify.app:app --host 127.0.0.1 --port 8787 --log-level warning`,
  cwd: join(process.cwd(), "../../services/verify"),
  url: "http://127.0.0.1:8787/health",
  reuseExistingServer: true,
  timeout: 180_000,
};

/* SPECTOR_E2E_TOOLS=1 turns HubSpot on, with what it and WorkOS answer made up by the spec, never asked of the real ones. */
const tools = process.env.SPECTOR_E2E_TOOLS === "1";

const web = {
  // Empties the run's data first, then binds this computer only (as main's `pnpm dev` does): in local mode
  // "Sign in as" and the test-data route are for the machine in front of it, not the network.
  command: production
    ? `rm -rf ${JSON.stringify(dataDir)} && pnpm exec next build && NODE_ENV=test pnpm exec next start --port ${port} -H 127.0.0.1`
    : `rm -rf ${JSON.stringify(dataDir)} && pnpm exec next dev --port ${port} -H 127.0.0.1`,
  url: `${baseURL}/api/health`,
  reuseExistingServer: false,
  timeout: production ? 900_000 : 180_000,
  env: {
    SPECTOR_NEXT_DIST_DIR: ".next-e2e",
    // Next doesn't override a variable that's already set, even to nothing: this keeps the
    // development sign-in shortcut off here.
    SPECTOR_DEV_SIGN_IN_AS: "",
    // The same: this puts the run's database (and its session secret) here, not where .env.local points.
    SPECTOR_DATA_DIR: dataDir,
    // Turns on the test-data routes (Docs' /api/docs/e2e, Clients' /api/crm/e2e), which only this server serves:
    // never set it in an .env file.
    SPECTOR_E2E_DATA: "1",
    // Chat is on, as members have it, answering from the recorded replies: never a paid model. A production build
    // refuses them.
    ...(production ? {} : { SPECTOR_FIXTURE_MODE: "true" }),
    // The workflow review panel and its routes (F track, slice 2) are off unless asked for.
    SPECTOR_WORKFLOW_REVIEW: "true",
    SPECTOR_WORKFLOW_EVENTS: "true",
    // No tool can be connected, whatever .env.local says: a test never asks WorkOS anything.
    WORKOS_API_KEY: tools ? "made-up" : "",
    SPECTOR_INTEGRATIONS: tools ? "hubspot" : "",
    ...(tools ? { CRON_SECRET: "made-up-schedule-secret", SPECTOR_E2E_TOOLS_URL: `http://127.0.0.1:${port + 50}`, NODE_OPTIONS: `--import ${pathToFileURL(join(process.cwd(), "e2e/made-up-tools.mjs")).href}` } : {}),
  },
};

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
      testIgnore: /\/(docs|acceptance|messages)-[^/]*$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      testIgnore: /\/(docs|acceptance|local|help|messages|integrations)-[^/]*$/,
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
      // Records (local-*.spec.ts) run on the same local-mode server and sign-ins.
      testMatch: /\/(docs|local)-[^/]*\.spec\.ts$/,
      testIgnore: /\/docs-performance\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["docs-setup"],
    },
    // Docs' measurements, alone: `pnpm e2e:docs:perf`.
    {
      name: "docs-perf",
      testMatch: /\/docs-performance\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["docs-setup"],
    },
    // The help center's steps (S22), done in the product as each article says: `pnpm e2e:help`, and `pnpm help:pictures`
    // to take their pictures again. Alone, because they add clients and send agreements the other specs would trip on.
    {
      name: "help",
      testMatch: /\/help-[^/]*\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["docs-setup"],
    },
    // The acceptance list: plants the seeded firms and signs Rachel, Marcus and Avery in, once, then runs acceptance-*.spec.ts.
    {
      name: "acceptance-setup",
      testMatch: /\/acceptance-[^/]*\.setup\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      // Planting 150 clients with their matters, people and activity takes a while on PGlite.
      timeout: 300_000,
    },
    {
      name: "acceptance",
      testMatch: /\/acceptance-[^/]*\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["acceptance-setup"],
    },
    // Connected tools: `pnpm e2e:integrations`, whose server has HubSpot on.
    {
      name: "integrations",
      testMatch: /\/integrations-[^/]*\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["docs-setup"],
    },
    // Messages (M3): signs Dana, Sam and Priya in on local mode, once, then runs messages-*.spec.ts.
    {
      name: "messages-setup",
      testMatch: /\/messages-[^/]*\.setup\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      // The first sign-in waits for the dev server to compile the app and warms Messages' routes.
      timeout: 600_000,
    },
    {
      name: "messages",
      testMatch: /\/messages-[^/]*\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["messages-setup"],
    },
  ],
  webServer: process.env.SPECTOR_E2E_VERIFY === "1" ? [verify, web] : web,
});
