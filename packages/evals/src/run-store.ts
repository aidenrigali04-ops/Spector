import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
} from "@spector/brain";
import type { FixtureManifest, RawLookupHit } from "./fixture-fetch";
import type { CaseRecord, StageUse } from "./live-report";

/**
 * A live run's folder, `packages/evals/runs/<run-id>/` (git-ignored). Everything a paid run learned is written
 * as it happens, so a run stopped by the cap, an error or Ctrl-C keeps every finished case:
 * - `run.json`: the sample (case ids in order), how it was chosen, and the run's "as of" date;
 * - `cases.jsonl`: one line per finished case (live-report.ts `CaseRecord`);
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
}

export function newRunId(now = new Date()): string {
  return `${now.toISOString().slice(0, 19).replace(/[:]/g, "-")}Z-${createHash("sha256").update(`${now.getTime()}${Math.random()}`).digest("hex").slice(0, 6)}`;
}

/** Lines of a JSONL file; a torn last line (a crash mid-write) is skipped. */
function readJsonl<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  const out: T[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      // torn line: that case is not finished and will run again
    }
  }
  return out;
}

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

  /** Finished cases, first record per case (a case is never run twice, but a resume must not count one twice). */
  finished(): CaseRecord[] {
    const seen = new Set<string>();
    return readJsonl<CaseRecord>(join(this.dir, "cases.jsonl")).filter((r) => {
      if (typeof r?.caseId !== "string" || seen.has(r.caseId)) return false;
      seen.add(r.caseId);
      return true;
    });
  }

  /** The sample's case ids not finished yet, in sample order. */
  remaining(): string[] {
    const done = new Set(this.finished().map((r) => r.caseId));
    return this.meta.caseIds.filter((id) => !done.has(id));
  }

  append(record: CaseRecord): void {
    appendFileSync(join(this.dir, "cases.jsonl"), `${JSON.stringify(record)}\n`);
  }

  /** A case stopped before it finished (cap, Ctrl-C, error): not scored, but what it spent is kept. */
  appendUnfinished(line: { caseId: string; reason: string; stages: Record<string, StageUse>; usd: number }): void {
    appendFileSync(join(this.dir, "unfinished.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`);
  }

  unfinishedUsd(): number {
    return readJsonl<{ usd?: number }>(join(this.dir, "unfinished.jsonl")).reduce((n, l) => n + (typeof l.usd === "number" ? l.usd : 0), 0);
  }

  appendModelCalls(calls: readonly RecordedCall[]): void {
    if (calls.length === 0) return;
    appendFileSync(join(this.dir, "models.jsonl"), calls.map((c) => `${JSON.stringify(c)}\n`).join(""));
  }

  modelCalls(): RecordedCall[] {
    return readJsonl<RecordedCall>(join(this.dir, "models.jsonl"));
  }

  writeReport(json: unknown, markdown: string, sub = ""): void {
    const dir = sub ? join(this.dir, sub) : this.dir;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "report.json"), `${JSON.stringify(json, null, 2)}\n`);
    writeFileSync(join(dir, "report.md"), markdown);
  }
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
export class SourceRecorder {
  readonly #responses: FixtureManifest["responses"];
  readonly #lookup: Record<string, RawLookupHit>;

  constructor(
    private readonly dir: string,
    private readonly inner: typeof fetch,
  ) {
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
    const res = await this.inner(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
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
    writeFileSync(`${this.dir}lookup.json.gz`, gzipSync(JSON.stringify(this.#lookup)));
    writeFileSync(`${this.dir}manifest.json`, `${JSON.stringify(manifest, null, 1)}\n`);
  }
}

// ---------------------------------------------------------------------------------------------------------
// Models: what each call cost (from the ledger's settled amounts) and what it answered

/** Stages are named by role, never by provider or model. */
export function stageOf(binding: ModelBinding): string {
  if (binding === FIXED_ROLES.auditor) return "support auditor";
  if (binding === FIXED_ROLES.tiebreaker) return "support tie-breaker";
  if (binding === FIXED_ROLES.treatmentClassifier) return "treatment classifier";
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
  sha(JSON.stringify([stageOf(req.binding), req.system.map((l) => l.text), req.user]));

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
        const r = await callScope.run(settled, () => inner.generate(req));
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
