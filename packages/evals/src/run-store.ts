import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  BrainError,
  FIXED_ROLES,
  SpendLedger,
  type ModelBinding,
  type SpendReservation,
  type SpendTokens,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
  SpendRefusal,
  userText,
  type VerifyClient,
} from "@spector/brain";
import type { FixtureManifest, RawLookupHit } from "./fixture-fetch";
import type { CaseRecord, Issue, StageUse } from "./live-report";

/**
 * A live run's folder, `packages/evals/runs/<run-id>/` (git-ignored). Everything a paid run learned is written
 * as it happens, so a run stopped by the cap, an error or Ctrl-C keeps every finished case:
 * - `run.json`: the sample (case ids in order), how it was chosen, and the run's "as of" date;
 * - `cases.jsonl`: one line per scored case (live-report.ts `CaseRecord`);
 * - `notscored.jsonl`: one line per attempt that was not scored (an outage, a model or reader error); retried on
 *   resume unless `--no-retry-errors`, and its cost stays in the totals;
 * - `lock`: the pid of the process running the run;
 * - `unfinished.jsonl`: what a case stopped before it finished spent (never scored; it runs again on resume);
 * - `models.jsonl`: every model answer, keyed by its request, for a free replay (`RecordedModel`);
 * - `sources/`: every source response in the fixture format `FixtureFetch` replays (`SourceRecorder`);
 * - `report.{json,md}`: the live report, marked partial until every case has finished.
 */
export const RUNS_DIR = fileURLToPath(new URL("../runs/", import.meta.url));

export interface RunMeta {
  version: 1;
  runId: string;
  createdAt: string;
  caseIds: string[];
  selection: { sample?: number; balanced?: boolean; seed?: string; category?: string };
  /** The date the live run stated treatment "as of"; a replay uses the same. */
  today: string;
  /** Hashes of the sample's cases and of every cite-check case when the run began: a resume refuses a change. */
  sampleHash?: string;
  datasetHash?: string;
  /** The run began with the auditor on the test stand-in; a resume must match, or one run would mix both. */
  auditorStandIn?: boolean;
}

/** A stable hash of cases' full content, in order. */
export function casesHash(cases: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(cases)).digest("hex");
}

/** Writes through a temporary file and a rename, so a kill mid-write never leaves a half file. */
export function writeAtomic(file: string, data: string | Buffer): void {
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

/** Appends one complete line, starting a new line first if the file was left without one (a torn write). */
function appendLine(file: string, line: string): void {
  let lead = "";
  if (existsSync(file) && statSync(file).size > 0) {
    const fd = openSync(file, "r");
    const last = Buffer.alloc(1);
    readSync(fd, last, 0, 1, statSync(file).size - 1);
    closeSync(fd);
    if (last.toString() !== "\n") lead = "\n";
  }
  appendFileSync(file, `${lead}${line}\n`);
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
};

export function newRunId(now = new Date()): string {
  return `${now.toISOString().slice(0, 19).replace(/[:]/g, "-")}Z-${createHash("sha256").update(`${now.getTime()}${Math.random()}`).digest("hex").slice(0, 6)}`;
}

/** Lines of a JSONL file; an unparseable line (a crash mid-write) is skipped and counted in `bad`. */
function readJsonlCounted<T>(file: string): { items: T[]; bad: number } {
  if (!existsSync(file)) return { items: [], bad: 0 };
  const items: T[] = [];
  let bad = 0;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      items.push(JSON.parse(line) as T);
    } catch {
      bad += 1; // that case is not finished and will run again
    }
  }
  return { items, bad };
}
const readJsonl = <T>(file: string): T[] => readJsonlCounted<T>(file).items;

export class RunFolder {
  private constructor(
    readonly dir: string,
    readonly meta: RunMeta,
  ) {}

  static create(root: string, meta: Omit<RunMeta, "version" | "createdAt">): RunFolder {
    const dir = join(root, meta.runId);
    if (existsSync(join(dir, "run.json"))) throw new Error(`Run ${meta.runId} already exists.`);
    mkdirSync(dir, { recursive: true });
    const full: RunMeta = { version: 1, createdAt: new Date().toISOString(), ...meta };
    writeFileSync(join(dir, "run.json"), `${JSON.stringify(full, null, 2)}\n`);
    return new RunFolder(dir, full);
  }

  static open(root: string, runId: string): RunFolder {
    const dir = join(root, runId);
    if (!/^[\w.-]+$/.test(runId) || !existsSync(join(dir, "run.json"))) throw new Error(`No run named ${runId} in ${root}.`);
    return new RunFolder(dir, JSON.parse(readFileSync(join(dir, "run.json"), "utf8")) as RunMeta);
  }

  get sourcesDir(): string {
    return join(this.dir, "sources") + "/";
  }

  /** Scored cases, first record per case (a resume must not count one twice). */
  finished(): CaseRecord[] {
    const seen = new Set<string>();
    return readJsonl<CaseRecord>(join(this.dir, "cases.jsonl")).filter((r) => {
      if (typeof r?.caseId !== "string" || seen.has(r.caseId)) return false;
      seen.add(r.caseId);
      return true;
    });
  }

  /** Lines of the run's record files that could not be read (their cases count as unfinished). */
  unreadableLines(): number {
    return ["cases.jsonl", "notscored.jsonl", "unfinished.jsonl"].reduce((n, f) => n + readJsonlCounted(join(this.dir, f)).bad, 0);
  }

  #notScoredAll(): CaseRecord[] {
    return readJsonl<CaseRecord>(join(this.dir, "notscored.jsonl")).filter((r) => typeof r?.caseId === "string");
  }

  /** The latest not-scored attempt of each case that has not been scored since. */
  notScored(): CaseRecord[] {
    const done = new Set(this.finished().map((r) => r.caseId));
    const latest = new Map<string, CaseRecord>();
    for (const r of this.#notScoredAll()) if (!done.has(r.caseId)) latest.set(r.caseId, r);
    return [...latest.values()];
  }

  /** What not-scored attempts cost beyond the ones `notScored()` lists (earlier attempts of retried cases). */
  earlierAttemptsUsd(): number {
    const usd = (rs: CaseRecord[]) => rs.reduce((n, r) => n + (typeof r.usd === "number" ? r.usd : 0), 0);
    return usd(this.#notScoredAll()) - usd(this.notScored());
  }

  /** The sample's case ids still to run, in order: not scored yet (and, unless `retryErrors` is false, not-scored ones again). */
  remaining(opts: { retryErrors?: boolean } = {}): string[] {
    const done = new Set(this.finished().map((r) => r.caseId));
    // A case that gave up (MAX_ATTEMPTS tries) or failed persistently is never run again.
    for (const r of this.notScored()) if (opts.retryErrors === false || r.retry === false) done.add(r.caseId);
    return this.meta.caseIds.filter((id) => !done.has(id));
  }

  /** Tries of a case so far: its not-scored attempts, plus one if it was scored. */
  attempts(caseId: string): number {
    const scored = this.finished().some((r) => r.caseId === caseId) ? 1 : 0;
    return this.#notScoredAll().filter((r) => r.caseId === caseId).length + scored;
  }

  /** A scored case goes to `cases.jsonl`; one not scored to `notscored.jsonl`. One complete line each. */
  append(record: CaseRecord): void {
    appendLine(join(this.dir, record.scored === false ? "notscored.jsonl" : "cases.jsonl"), JSON.stringify(record));
  }

  /** Takes the run for this process. Refuses while another live process holds it; a dead holder's lock is cleared. */
  lock(): void {
    const file = join(this.dir, "lock");
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        writeFileSync(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: "wx" });
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      }
      let pid = NaN;
      try {
        pid = Number((JSON.parse(readFileSync(file, "utf8")) as { pid?: unknown }).pid);
      } catch {
        // unreadable lock: treated as stale
      }
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid)) {
        throw new Error(`Run ${this.meta.runId} is held by process ${pid}. Wait for it to finish, or stop it first.`);
      }
      rmSync(file, { force: true });
    }
    throw new Error(`Could not take the lock of run ${this.meta.runId}.`);
  }

  unlock(): void {
    const file = join(this.dir, "lock");
    try {
      if ((JSON.parse(readFileSync(file, "utf8")) as { pid?: unknown }).pid === process.pid) rmSync(file, { force: true });
    } catch {
      // nothing to release
    }
  }

  /** Why a resume must refuse (the sample's cases or the dataset changed since the run began), or null. */
  changedSince(sample: readonly unknown[], dataset: readonly unknown[]): string | null {
    if (!this.meta.sampleHash || !this.meta.datasetHash) return "the run has no recorded sample and dataset hashes";
    if (casesHash(sample) !== this.meta.sampleHash) return "the sample's cases changed since the run began";
    if (casesHash(dataset) !== this.meta.datasetHash) return "the dataset changed since the run began";
    return null;
  }

  /** A case stopped before it finished (cap, Ctrl-C, error): not scored, but what it spent is kept. */
  appendUnfinished(line: { caseId: string; reason: string; stages: Record<string, StageUse>; usd: number }): void {
    appendLine(join(this.dir, "unfinished.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...line }));
  }

  /** Cases that spent something but were stopped part-way and not scored since. */
  unfinishedIds(): string[] {
    const done = new Set(this.finished().map((r) => r.caseId));
    return [...new Set(readJsonl<{ caseId?: string }>(join(this.dir, "unfinished.jsonl")).map((l) => l.caseId))].filter(
      (id): id is string => typeof id === "string" && !done.has(id),
    );
  }

  unfinishedUsd(): number {
    return readJsonl<{ usd?: number }>(join(this.dir, "unfinished.jsonl")).reduce((n, l) => n + (typeof l.usd === "number" ? l.usd : 0), 0);
  }

  appendModelCalls(calls: readonly RecordedCall[]): void {
    if (calls.length === 0) return;
    for (const c of calls) appendLine(join(this.dir, "models.jsonl"), JSON.stringify(c));
  }

  modelCalls(): RecordedCall[] {
    return readJsonl<RecordedCall>(join(this.dir, "models.jsonl"));
  }

  writeReport(json: unknown, markdown: string, sub = ""): void {
    const dir = sub ? join(this.dir, sub) : this.dir;
    mkdirSync(dir, { recursive: true });
    writeAtomic(join(dir, "report.json"), `${JSON.stringify(json, null, 2)}\n`);
    writeAtomic(join(dir, "report.md"), markdown);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Outage notes: what failed while a case ran, so its result is not scored as the pipeline's answer

const issueScope = new AsyncLocalStorage<Issue[]>();

const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "unknown host";
  }
};

const httpStatusOf = (err: unknown): number | null => {
  const status = typeof err === "object" && err !== null ? (err as { status?: unknown }).status : undefined;
  return typeof status === "number" ? status : null;
};

/** Notes a failure against the case running in this async context (nothing outside one). */
export function noteIssue(text: string, transient = true): void {
  const list = issueScope.getStore();
  if (list && !list.some((i) => i.text === text)) list.push({ text, transient });
}

/** Runs `fn` (one case) and returns what failed while it ran (also pushed to `issues` as it happens). */
export async function collectIssues<T>(fn: () => Promise<T>, issues: Issue[] = []): Promise<{ value: T; issues: Issue[] }> {
  const value = await issueScope.run(issues, fn);
  return { value, issues };
}

/** The reader service client, noting a failed request against the running case. */
export function observedVerify(client: VerifyClient): VerifyClient {
  const watch = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
    try {
      return await f(...a);
    } catch (err) {
      // A rejection (the reader refused the input) would recur; anything else may pass next time.
      if (err instanceof Error && err.name === "VerifyRejectedError") noteIssue("the reader service rejected the request", false);
      else noteIssue("the reader service failed");
      throw err;
    }
  };
  return { extract: watch(client.extract.bind(client)), documentText: watch(client.documentText.bind(client)), matchQuote: watch(client.matchQuote.bind(client)) };
}

// ---------------------------------------------------------------------------------------------------------
// Sources

const LOOKUP_PATH = "/api/rest/v4/citation-lookup/";
/** A URL with a credential in its query is never written to disk (no source puts one there today). */
const CARRIES_SECRET = /[?&][^=&]*(key|token|secret)[^=&]*=/i;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * A `fetch` that records each live answer in the fixture format (`fixture-fetch.ts`): GETs by exact URL with a
 * gzipped body, citation lookups as per-citation hits. Credentials travel in headers and are never recorded.
 * `flush` writes the manifest and the lookup map; call it after each case.
 */
/** How many times one request waits out a rate limit before the limit is noted against its case. */
export const MAX_RATE_LIMIT_WAITS = 3;
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000;
/** The timeout of a request sent after waiting out a limit (the caller's own has expired by then). */
const AFTER_WAIT_TIMEOUT_MS = 30_000;
const MAX_RATE_LIMIT_WAIT_MS = 120_000;

/**
 * How long a 429 asks the run to wait: a `wait_until` time in a JSON body (CourtListener; its docs spell it
 * `wait_util`), else a Retry-After header, else a minute. One second is added, and the wait is capped.
 */
async function rateLimitWaitMs(res: Response): Promise<number> {
  let until = Number.NaN;
  try {
    const body = (await res.clone().json()) as Record<string, unknown> | null;
    const raw = body?.wait_until ?? body?.wait_util;
    if (typeof raw === "string") until = Date.parse(raw);
  } catch {
    // Not JSON: fall through to the header.
  }
  if (!Number.isFinite(until)) {
    const header = res.headers.get("retry-after");
    const seconds = header === null ? Number.NaN : Number(header);
    if (Number.isFinite(seconds)) until = Date.now() + seconds * 1000;
    else if (header) until = Date.parse(header);
  }
  const ms = Number.isFinite(until) ? until - Date.now() + 1000 : DEFAULT_RATE_LIMIT_WAIT_MS;
  return Math.min(Math.max(ms, 1000), MAX_RATE_LIMIT_WAIT_MS);
}

export class SourceRecorder {
  readonly #responses: FixtureManifest["responses"];
  readonly #lookup: Record<string, RawLookupHit>;

  /** Per host: the time before which a rate-limited source asked not to be called again. */
  readonly #blockedUntil = new Map<string, number>();
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly dir: string,
    private readonly inner: typeof fetch,
    opts: { sleep?: (ms: number) => Promise<void> } = {},
  ) {
    this.#sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    mkdirSync(join(dir, "bodies"), { recursive: true });
    const manifest = existsSync(`${dir}manifest.json`)
      ? (JSON.parse(readFileSync(`${dir}manifest.json`, "utf8")) as FixtureManifest)
      : null;
    this.#responses = manifest?.responses ?? {};
    this.#lookup = manifest
      ? (JSON.parse(gunzipSync(readFileSync(`${dir}${manifest.lookup}`)).toString("utf8")) as Record<string, RawLookupHit>)
      : {};
  }

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const host = hostOf(url);
    // A source's rate limit is a wait, not an answer: a paid case must not be thrown away (or scored on a
    // degraded look-up) because the run asked too fast. Every request to a limited host waits for the time the
    // source names, then asks again; only a limit that outlasts the waits is noted against the case.
    let res: Response;
    let waited = false;
    for (let waits = 0; ; waits++) {
      const blocked = (this.#blockedUntil.get(host) ?? 0) - Date.now();
      if (blocked > 0) {
        await this.#sleep(blocked);
        waited = true;
      }
      try {
        // The caller's timeout was set before the wait and has run out by now: a request that waited gets a
        // fresh one, or it would be aborted the moment it is sent.
        res = await this.inner(
          input instanceof Request ? input.clone() : input,
          waited ? { ...init, signal: AbortSignal.timeout(AFTER_WAIT_TIMEOUT_MS) } : init,
        );
      } catch (err) {
        noteIssue("a source did not answer");
        throw err;
      }
      if (res.status !== 429 || waits >= MAX_RATE_LIMIT_WAITS) break;
      const waitMs = await rateLimitWaitMs(res);
      this.#blockedUntil.set(host, Math.max(this.#blockedUntil.get(host) ?? 0, Date.now() + waitMs));
      console.log(`  ${host} is limiting requests: waiting ${Math.ceil(waitMs / 1000)}s, then asking again.`);
    }
    // The host says which source to wait for; it is a public legal source, never a secret.
    if (res.status === 429) noteIssue(`a source rate-limited the run (HTTP 429, ${host})`);
    else if (res.status >= 500) noteIssue(`a source was unavailable (HTTP ${res.status})`);
    const method = (init?.method ?? "GET").toUpperCase();
    try {
      if (CARRIES_SECRET.test(url)) return res;
      if (method === "POST" && new URL(url).pathname === LOOKUP_PATH && res.ok) {
        const hits = (await res.clone().json()) as RawLookupHit[];
        if (Array.isArray(hits)) for (const h of hits) if (typeof h?.citation === "string") this.#lookup[h.citation] = h;
      } else if (method === "GET") {
        const body = Buffer.from(await res.clone().arrayBuffer());
        const file = body.length > 0 ? `bodies/${sha(url)}.json.gz` : undefined;
        if (file) writeFileSync(`${this.dir}${file}`, gzipSync(body));
        this.#responses[url] = { status: res.status, ...(file ? { file } : {}) };
      }
    } catch {
      // A response that can't be recorded is still answered: recording never changes a live result.
    }
    return res;
  };

  flush(): void {
    const manifest: FixtureManifest = { version: 1, responses: this.#responses, lookup: "lookup.json.gz" };
    writeAtomic(`${this.dir}lookup.json.gz`, gzipSync(JSON.stringify(this.#lookup)));
    writeAtomic(`${this.dir}manifest.json`, `${JSON.stringify(manifest, null, 1)}\n`);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Models: what each call cost (from the ledger's settled amounts) and what it answered

/** Stages are named by role, never by provider or model. */
export function stageOf(binding: ModelBinding): string {
  if (binding === FIXED_ROLES.auditor) return "support auditor";
  if (binding === FIXED_ROLES.tiebreaker) return "support tie-breaker";
  if (binding === FIXED_ROLES.treatmentPassage) return "treatment classifier";
  return "other model call";
}

type Settled = SpendTokens & { usd: number };
const callScope = new AsyncLocalStorage<Settled[]>();

/**
 * The spend ledger, unchanged, that also tells the call in progress what it settled. A settle the file can't
 * take still counts here: the money was spent.
 */
export class ObservedLedger extends SpendLedger {
  override async settle(r: SpendReservation, actual: SpendTokens & { key: SpendReservation["key"]; usd: number }): Promise<void> {
    try {
      await super.settle(r, actual);
    } finally {
      callScope.getStore()?.push(actual);
    }
  }
}

/** One model answer as a live run got it. `key` identifies the request (role, system and user text). */
export interface RecordedCall {
  caseId: string;
  stage: string;
  key: string;
  data: unknown;
  usage: StructuredResult<unknown>["usage"];
  servedByFallback: boolean;
}

const requestKey = (req: StructuredRequest<unknown>) =>
  sha(JSON.stringify([stageOf(req.binding), req.system.map((l) => l.text), userText(req.user)]));

const emptyStage = (): StageUse => ({ calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, usd: 0, ms: 0 });

export interface MeteredModel extends StructuredModel {
  readonly stages: Record<string, StageUse>;
  readonly calls: RecordedCall[];
}

/** Wraps one case's model: per-stage cost and tokens from the ledger's settled amounts, time, and raw answers. */
export function meteredModel(caseId: string, inner: StructuredModel): MeteredModel {
  const stages: Record<string, StageUse> = {};
  const calls: RecordedCall[] = [];
  return {
    stages,
    calls,
    async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
      const stage = stageOf(req.binding);
      const settled: Settled[] = [];
      const t0 = performance.now();
      try {
        const r = await callScope.run(settled, () => inner.generate(req)).catch((err: unknown) => {
          // A spend refusal is a cap stop (handled apart); any other failure means the stage could not answer.
          // Only a provider failure (transport, overload) may pass next time; a refusal or bad output recurs.
          if (!(err instanceof SpendRefusal)) {
            const code = err instanceof BrainError ? err.code : "error";
            // The HTTP status tells a quota or billing stop (429) from a rejected request (400) or a missing
            // model (404). It names no key, provider or model.
            const status = httpStatusOf(err instanceof BrainError ? err.cause : err);
            noteIssue(`the ${stage} failed (${code}${status ? `, HTTP ${status}` : ""})`, code === "provider" || code === "error");
          }
          throw err;
        });
        calls.push({ caseId, stage, key: requestKey(req as StructuredRequest<unknown>), data: r.data, usage: r.usage, servedByFallback: r.servedByFallback });
        return r;
      } finally {
        const s = (stages[stage] ??= emptyStage());
        s.calls += 1;
        s.ms += Math.round(performance.now() - t0);
        for (const x of settled) {
          s.inputTokens += x.inputTokens;
          s.outputTokens += x.outputTokens;
          s.cacheReadTokens += x.cacheReadTokens;
          s.cacheWriteTokens += x.cacheWriteTokens;
          s.usd += x.usd;
        }
      }
    },
  };
}

/** Replays a live run's model answers, free: each request gets what the run recorded for it, in order. */
export class RecordedModel implements StructuredModel {
  readonly #answers = new Map<string, RecordedCall[]>();
  misses = 0;

  constructor(calls: readonly RecordedCall[]) {
    for (const c of calls) this.#answers.set(c.key, [...(this.#answers.get(c.key) ?? []), c]);
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const queue = this.#answers.get(requestKey(req as StructuredRequest<unknown>));
    const hit = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    if (!hit) {
      this.misses += 1;
      throw new BrainError("The live run has no recorded answer for this request", "provider");
    }
    return { data: req.schema.parse(hit.data), usage: hit.usage, servedByFallback: hit.servedByFallback };
  }
}
