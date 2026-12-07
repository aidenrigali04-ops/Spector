import "server-only";
import { resolve, sep } from "node:path";
import { getRun } from "workflow/api";
import {
  BrainError,
  createVerifyClient,
  ModelRouter,
  type CiteCheckDeps,
  type VerifyClient,
} from "@spector/brain";
import type { CiteCheckCase } from "@spector/evals";
import { MemoryCache } from "@spector/sources";
import type { RunContext } from "@/workflows/orchestrate";
import { fixtureModeEnabled } from "./checks-server";
import { ChecksEnv } from "./env";

type Env = Record<string, string | undefined>;


/** The local verify service (`pnpm verify:dev`), used in fixture mode when SPECTOR_VERIFY_URL is unset. */
const LOCAL_VERIFY_URL = "http://127.0.0.1:8787";

const notConfigured = (what: string) => new BrainError(`Cite checks are not configured: ${what}`, "config");

export function verifyClientFromEnv(env: Env = process.env): VerifyClient {
  const url = env.SPECTOR_VERIFY_URL?.trim() || (fixtureModeEnabled(env) ? LOCAL_VERIFY_URL : "");
  if (!url) throw notConfigured("the verify service URL is missing");
  const key = env.SPECTOR_VERIFY_KEY?.trim() ?? "";
  if (!key && env.NODE_ENV === "production") throw notConfigured("the verify service key is missing");
  return createVerifyClient({ url, key });
}

const LIVE_REQUIRED = ["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "GEMINI_AUDITOR_MODEL"] as const;

/**
 * Throws a configuration error (a BrainError, shown only as "Spector is not fully configured yet.") when a
 * live run could not work: the verify service or a model key is missing. Fixture mode needs neither key.
 */
export function assertChecksConfigured(env: Env = process.env): void {
  verifyClientFromEnv(env);
  if (fixtureModeEnabled(env)) return;
  const missing = LIVE_REQUIRED.filter((k) => !env[k]?.trim());
  if (missing.length > 0) throw notConfigured(`${missing.length} model setting(s) missing`);
}

// ---------------------------------------------------------------------------------------------
// Fixture mode

/**
 * The fixture model answers per eval case; an app run is a whole document, so it gets one stand-in case:
 * support is "supported" with no quote (the support check rounds that down to uncertain) and treatment
 * snippets are neutral. Never a judgment, only enough to exercise the run end to end.
 */
const APP_FIXTURE_CASE: CiteCheckCase = {
  id: "app-fixture-mode",
  category: "real",
  labelBasis: "constructed",
  citation: "fixture",
  expectedBadge: "verified",
  source: "Web app fixture mode (development only)",
  reviewed: false,
};

type Fixtures = typeof import("@spector/evals/fixtures");
let fixtures: Promise<{ mod: Fixtures; store: ReturnType<Fixtures["loadFixtureStore"]> }> | undefined;

/** The committed eval fixtures. The app is bundled, so the directory is found from the app's folder. */
const fixturesDir = () => resolve(process.cwd(), "..", "..", "packages", "evals", "fixtures", "sources") + sep;

function loadFixtures() {
  fixtures ??= import("@spector/evals/fixtures").then((mod) => ({ mod, store: mod.loadFixtureStore(fixturesDir()) }));
  return fixtures;
}

// ---------------------------------------------------------------------------------------------

/**
 * How long fixture mode waits before each step's dependencies are ready (`SPECTOR_FIXTURE_DELAY_MS`, 0 to
 * 5000, default 0), so a run lasts long enough to press Stop in a browser. Read only in fixture mode: outside
 * it the value is ignored and this is 0.
 */
export function fixtureDelayMs(env: Env = process.env): number {
  if (!fixtureModeEnabled(env)) return 0;
  return ChecksEnv.parse(env).SPECTOR_FIXTURE_DELAY_MS;
}

/** Consecutive failed status reads that make `runStopped` fail closed. */
export const STATUS_READ_FAILURES_BEFORE_STOP = 3;

const statusReadFailures = new Map<string, number>();
const statusReadLogged = new Set<string>();

/**
 * Whether the owner has stopped this run: its status is `cancelled`. Asked by the cite-check stages before each
 * citation and before every model call, so a stopped check starts nothing new (a call in flight finishes). A
 * failed status read is not a stop by itself (a blip never ends a check) and is logged once per check, the run
 * id only; after three failed reads in a row it fails closed and counts as stopped, so a broken status read
 * cannot let a stopped check keep spending. A good read resets the count.
 */
export function runStopped(runId: string): () => Promise<boolean> {
  return async () => {
    try {
      const stopped = (await getRun(runId).status) === "cancelled";
      statusReadFailures.delete(runId);
      return stopped;
    } catch {
      const failures = (statusReadFailures.get(runId) ?? 0) + 1;
      statusReadFailures.set(runId, failures);
      if (!statusReadLogged.has(runId)) {
        if (statusReadLogged.size > 1000) statusReadLogged.clear();
        statusReadLogged.add(runId);
        console.error(`Spector could not read the status of check ${runId}.`);
      }
      return failures >= STATUS_READ_FAILURES_BEFORE_STOP;
    }
  };
}

/**
 * The run's dependencies, built fresh for each workflow step. `stopped` is passed by the workflow only
 * (`runStopped(runId)`); a chat turn is not a workflow run, and its request's abort signal stops its work. Live: the verify service, the model router and
 * live sources. Fixture mode (development only): the eval fixtures, the fixture model and the fixed fixture
 * date, so nothing is paid for and no live source is asked.
 */
export async function citeCheckDeps(
  ctx: RunContext,
  env: Env = process.env,
  options: { stopped?: () => Promise<boolean> } = {},
): Promise<CiteCheckDeps> {
  assertChecksConfigured(env);
  const base = {
    verify: verifyClientFromEnv(env),
    spectorModel: ctx.spectorModel,
    ...(ctx.mode !== undefined ? { mode: ctx.mode } : {}),
    maxCitations: ctx.maxCitations,
    treatmentWaitCapSeconds: ctx.treatmentWaitCapSeconds,
    ...(options.stopped ? { stopped: options.stopped } : {}),
  };
  if (fixtureModeEnabled(env)) {
    const delay = fixtureDelayMs(env);
    if (delay > 0) await new Promise((done) => setTimeout(done, delay));
    const { mod, store } = await loadFixtures();
    return {
      ...base,
      today: mod.FIXTURE_TODAY,
      model: new mod.FixtureModel(APP_FIXTURE_CASE),
      sources: {
        fetch: new mod.FixtureFetch(store).fetch as typeof fetch,
        cache: new MemoryCache(),
        courtListenerToken: "fixture",
      },
    };
  }
  const token = env.COURTLISTENER_API_TOKEN?.trim();
  return {
    ...base,
    today: ctx.today,
    model: new ModelRouter(),
    sources: { fetch, cache: new MemoryCache(), ...(token ? { courtListenerToken: token } : {}) },
  };
}
