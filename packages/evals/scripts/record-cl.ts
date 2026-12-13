/**
 * Records the CourtListener responses the fixture evals asked for and had no recording of. Free: no model is
 * called (the fixture runs answer every model call from each case's construction), and only CourtListener is
 * asked, for nothing but the later-opinion texts the treatment check reads.
 *
 *   COURTLISTENER_API_TOKEN=… pnpm --filter @spector/evals record:cl [-- --max=40] [-- --dry]
 *
 * The token comes from the environment at runtime, as the app's; it is never printed or written to a fixture
 * (the recorder keys bodies by URL, and these URLs carry no secret).
 *
 * Network discipline: at most `--max` requests (a whole number from 1 to 50; anything else means the default, 40), at least
 * 13 s apart (its free 5 a minute). A 429 that asks for a short wait is waited out once; a longer one stops
 * the run, keeping what was recorded. Only a 200 or a 404 is recorded; anything else stops the run.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadAll, DATASETS_DIR } from "../src/datasets";
import { FIXTURES_DIR, loadFixtureStore } from "../src/fixture-fetch";
import { runConversationEvals } from "../src/conversation";
import { loadControlIds } from "../src/report";
import { evalVerifyClient, runCases } from "../src/runner";
import { recordCap } from "../src/record-cap";
import { SourceRecorder } from "../src/run-store";
import { runTreatmentEvals } from "../src/treatment";
import { startVerifyServer } from "../src/verify-server";

const GAP_MS = 13_000;
const SHORT_WAIT_MS = 120_000;
const TIMEOUT_MS = 90_000;
const TEXT_URL = /^https:\/\/www\.courtlistener\.com\/api\/rest\/v4\/opinions\/\?cluster=\d+&/;

const max = recordCap(process.argv.find((a) => a.startsWith("--max="))?.slice("--max=".length));
const dry = process.argv.includes("--dry");
const token = process.env.COURTLISTENER_API_TOKEN?.trim();
if (!token && !dry) {
  console.error("COURTLISTENER_API_TOKEN is not set in the environment.");
  process.exit(1);
}

/** The later-opinion text requests the fixture runs had no recording of. */
async function missingTexts(): Promise<string[]> {
  const misses: string[] = [];
  await runTreatmentEvals({ misses });
  const verify = await startVerifyServer();
  try {
    const client = evalVerifyClient(verify.url);
    await runConversationEvals({ verify: client, misses });
    const control = loadControlIds(`${DATASETS_DIR}positive-control.json`).ids;
    const ids = new Set([...(control?.real ?? []), ...(control?.fabricated ?? [])]);
    const cases = loadAll()
      .citeCheck.flatMap((d) => d.cases)
      .filter((c) => ids.has(c.id));
    await runCases(cases, "fixtures", { verify: client, fixtures: loadFixtureStore(), misses });
  } finally {
    await verify.stop();
  }
  // A miss is noted as "<METHOD> <url>".
  const urls = [...new Set(misses)].flatMap((m) => (m.startsWith("GET ") ? [m.slice(4)] : []));
  return urls.filter((u) => TEXT_URL.test(u));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Stop extends Error {}

/** A text that did not arrive in time: skipped, not recorded. */
class Skip extends Error {}

/**
 * One authorised GET, with the free-tier pacing; a short 429 is waited out once, a long one stops. The body is
 * read here, inside the timeout, so a slow opinion text is skipped rather than recorded half-read.
 */
let last = 0;
let sent = 0;
async function courtListener(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    if (sent >= max) throw new Stop(`Stopped at ${max} requests.`);
    await sleep(last + GAP_MS - Date.now());
    last = Date.now();
    sent++;
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Token ${token}`);
    let res: Response;
    let body: ArrayBuffer;
    try {
      res = await fetch(input, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      body = await res.arrayBuffer();
    } catch {
      throw new Skip("CourtListener did not answer in time.");
    }
    if (res.status === 200 || res.status === 404)
      return new Response(body, { status: res.status, headers: res.headers });
    if (res.status === 429 && attempt === 0) {
      const limit = (() => {
        try {
          return JSON.parse(new TextDecoder().decode(body)) as { wait_until?: string };
        } catch {
          return {} as { wait_until?: string };
        }
      })();
      const until = limit.wait_until ? Date.parse(limit.wait_until) : NaN;
      const wait = Number.isFinite(until)
        ? until - Date.now()
        : Number(res.headers.get("retry-after") ?? 60) * 1000;
      if (wait <= SHORT_WAIT_MS) {
        console.log(`  CourtListener asked to wait ${Math.ceil(wait / 1000)}s.`);
        last = Date.now() + Math.max(0, wait) - GAP_MS;
        continue;
      }
      throw new Stop(`CourtListener is limiting requests until ${limit.wait_until ?? "later"}.`);
    }
    throw new Stop(`CourtListener answered HTTP ${res.status}.`);
  }
}

const wanted = await missingTexts();
console.log(
  `${wanted.length} later-opinion text(s) have no recording${dry ? "" : `; recording up to ${max}`}.`,
);
if (dry) process.exit(0);
const MANIFEST = `${FIXTURES_DIR}manifest.json`;
const lookupPath = (JSON.parse(readFileSync(MANIFEST, "utf8")) as { lookup: string }).lookup;
/** The recorder writes its lookup map as `lookup.json.gz`; the fixtures keep theirs where it was (nothing new is looked up here). */
function flush(): void {
  recorder.flush();
  if (lookupPath === "lookup.json.gz") return;
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as { lookup: string };
  writeFileSync(MANIFEST, `${JSON.stringify({ ...manifest, lookup: lookupPath }, null, 1)}\n`);
  rmSync(`${FIXTURES_DIR}lookup.json.gz`, { force: true });
}
const recorder = new SourceRecorder(FIXTURES_DIR, courtListener as typeof fetch);
let recorded = 0;
try {
  for (const url of wanted) {
    try {
      await recorder.fetch(url);
    } catch (err) {
      if (!(err instanceof Skip)) throw err;
      console.log(`  ${err.message} Skipped one text.`);
      continue;
    }
    recorded++;
    if (recorded % 5 === 0) flush();
  }
} catch (err) {
  if (!(err instanceof Stop)) throw err;
  console.log(err.message);
} finally {
  flush();
}
console.log(
  `Recorded ${recorded} of ${wanted.length}.${wanted.length > recorded ? " Run again later for the rest." : ""}`,
);
