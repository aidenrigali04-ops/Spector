import "server-only";
import { join, resolve, sep } from "node:path";
import { getRun } from "workflow/api";
import {
  AUDITOR_ENV_KEYS,
  BrainError,
  createVerifyClient,
  ModelRouter,
  type CiteCheckDeps,
  type VerifyClient,
} from "@spector/brain";
import type { CiteCheckCase } from "@spector/evals";
import {
  DiskCache,
  LayeredCache,
  MemoryCache,
  type SourceCache,
  type SourceDeps,
} from "@spector/sources";
import type { RunContext } from "@/workflows/orchestrate";
import { fixtureModeEnabled } from "./checks-server";
import { runWorkLog } from "./work-log";
import { ChecksEnv } from "./env";
import { localDataDir } from "./local-db";
import {
  appCaseIndex,
  appCaseText,
  appCourtDockets, appLawText,
  chooseAppSpendStore,
  productionLiveRefusal,
  pruneSharedSourceCache,
  sourceCacheFor,
  sourceCacheQueryable,
} from "./shared-stores";

type Env = Record<string, string | undefined>;

/** The local verify service (`pnpm verify:dev`), used in fixture mode when SPECTOR_VERIFY_URL is unset. */
const LOCAL_VERIFY_URL = "http://127.0.0.1:8787";

const notConfigured = (what: string) =>
  new BrainError(`Cite checks are not configured: ${what}`, "config");

export function verifyClientFromEnv(env: Env = process.env): VerifyClient {
  const url = env.SPECTOR_VERIFY_URL?.trim() || (fixtureModeEnabled(env) ? LOCAL_VERIFY_URL : "");
  if (!url) throw notConfigured("the verify service URL is missing");
  const key = env.SPECTOR_VERIFY_KEY?.trim() ?? "";
  if (!key && env.NODE_ENV === "production")
    throw notConfigured("the verify service key is missing");
  return createVerifyClient({ url, key });
}

/** The model settings a live run needs: Claude's key, and the auditor's provider's settings (none while it runs on Claude). */
const LIVE_REQUIRED: readonly string[] = ["ANTHROPIC_API_KEY", ...AUDITOR_ENV_KEYS];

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
 * support is "supported" by the words the brief itself quotes, which the support check looks for in the
 * opinion (not there, or nothing quoted: uncertain), and treatment snippets are neutral. Never a judgment,
 * only enough to exercise the run end to end.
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
let fixtures:
  Promise<{ mod: Fixtures; store: ReturnType<Fixtures["loadFixtureStore"]> }> | undefined;

/** The committed eval fixtures. The app is bundled, so the directory is found from the app's folder. */
const fixturesDir = () =>
  resolve(process.cwd(), "..", "..", "packages", "evals", "fixtures", "sources") + sep;

function loadFixtures() {
  fixtures ??= import("@spector/evals/fixtures").then((mod) => ({
    mod,
    store: mod.loadFixtureStore(fixturesDir()),
  }));
  return fixtures;
}

// ---------------------------------------------------------------------------------------------
// Live source cache

/** Source look-ups kept in memory per process (least recently used dropped first). */
const MEMORY_CACHE_ENTRIES = 2000;
/** About 64 MB of JSON: one opinion with its pages and layout, or a CAP volume list, can be large. */
const MEMORY_CACHE_BYTES = 64 * 1024 * 1024;

/** No durable disk on Vercel or in production; otherwise `<data dir>/source-cache`. */
function sourceCacheDir(env: Env): string | null {
  if (env.VERCEL?.trim() || env.NODE_ENV === "production") return null;
  return join(localDataDir(env), "source-cache");
}

/**
 * A live source cache: public case law and search results only, never a user's text. On this computer, memory
 * in front of `<data dir>/source-cache` on disk, so a look-up is remembered across steps, checks and restarts.
 * On Vercel or in production there is no durable disk, so memory only.
 */
export function createLiveSourceCache(env: Env = process.env): SourceCache {
  const memory = new MemoryCache({
    maxEntries: MEMORY_CACHE_ENTRIES,
    maxBytes: MEMORY_CACHE_BYTES,
  });
  const dir = sourceCacheDir(env);
  return dir ? new LayeredCache(memory, new DiskCache(dir)) : memory;
}

/** The process-wide live cache (one per cache directory, so in practice one). */
const liveCaches = new Map<string, SourceCache>();

/**
 * The live cache for every step; the first use also prunes expired entries, in the background. With the hosted
 * database, or SPECTOR_SOURCE_CACHE=database and the local firm database on, memory in front of the database cache.
 */
function liveSourceCache(env: Env): SourceCache {
  const shared = sourceCacheQueryable(env);
  const dir = shared ? null : sourceCacheDir(env);
  const id = shared ? "database" : (dir ?? "memory");
  let cache = liveCaches.get(id);
  if (!cache) {
    cache = sourceCacheFor(
      shared,
      () => new MemoryCache({ maxEntries: MEMORY_CACHE_ENTRIES, maxBytes: MEMORY_CACHE_BYTES }),
      () => createLiveSourceCache(env),
    );
    liveCaches.set(id, cache);
    if (shared) pruneSharedSourceCache(shared);
    else if (dir) new DiskCache(dir).prune().catch(() => undefined);
  }
  return cache;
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
 * The run's dependencies, built fresh for each workflow step (the live source cache is shared by all). `stopped` is passed by the workflow only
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
    ...(ctx.treatmentMaxCases !== undefined ? { treatmentMaxCases: ctx.treatmentMaxCases } : {}),
    ...(options.stopped ? { stopped: options.stopped } : {}),
  };
  if (fixtureModeEnabled(env)) {
    const delay = fixtureDelayMs(env);
    if (delay > 0) await new Promise((done) => setTimeout(done, delay));
    const { mod, store } = await loadFixtures();
    return {
      ...base,
      today: mod.FIXTURE_TODAY,
      model: runWorkLog(new mod.FixtureModel(APP_FIXTURE_CASE, { quoteTheBrief: true }), ctx.runId, env),
      sources: {
        fetch: new mod.FixtureFetch(store).fetch as typeof fetch,
        // Fresh per step and never the live cache: a recorded answer must not be stored as a live one.
        cache: new MemoryCache(),
        courtListenerToken: "fixture",
      },
    };
  }
  // Production: no live step without the hosted database, its run counter and its spend ledger with a cap.
  const refusal = await productionLiveRefusal(env);
  if (refusal) throw notConfigured(refusal);
  // Live model calls reserve in the spend ledger `spendStoreFor` picks (the hosted database's when it is set).
  chooseAppSpendStore(env);
  return {
    ...base,
    today: ctx.today,
    model: runWorkLog(new ModelRouter(), ctx.runId, env),
    sources: liveSourceDeps(env),
  };
}

/**
 * The treatment check's shares of CourtListener requests: SPECTOR_TREATMENT_HOURLY_REQUESTS (else 20) and
 * SPECTOR_TREATMENT_MINUTE_REQUESTS (else 2). Only these two are read, so an odd value elsewhere in the
 * checks' settings never reaches the existence and quote paths that share `liveSourceDeps`.
 */
const TreatmentShares = ChecksEnv.pick({
  SPECTOR_TREATMENT_HOURLY_REQUESTS: true,
  SPECTOR_TREATMENT_MINUTE_REQUESTS: true,
});
export function treatmentHourlyRequests(env: Env = process.env): number {
  return TreatmentShares.parse(env).SPECTOR_TREATMENT_HOURLY_REQUESTS;
}
export function treatmentMinuteRequests(env: Env = process.env): number {
  return TreatmentShares.parse(env).SPECTOR_TREATMENT_MINUTE_REQUESTS;
}

/** Live sources: the shared cache, the case index beside it, remembered 429s, and treatment's own per-minute and hourly shares. */
export function liveSourceDeps(env: Env = process.env): SourceDeps {
  const token = env.COURTLISTENER_API_TOKEN?.trim();
  const caseIndex = appCaseIndex(env);
  const caseText = appCaseText(env);
  const lawText = appLawText(env);
  const courtDockets = appCourtDockets(env);
  return {
    fetch,
    cache: liveSourceCache(env),
    ...(caseIndex ? { caseIndex } : {}),
    ...(caseText ? { caseText } : {}),
    ...(lawText ? { lawText } : {}),
    ...(courtDockets ? { courtDockets } : {}),
    rememberRateLimits: true,
    treatmentHourlyRequests: treatmentHourlyRequests(env),
    treatmentMinuteRequests: treatmentMinuteRequests(env),
    ...(token ? { courtListenerToken: token } : {}),
  };
}
