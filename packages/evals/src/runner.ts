import {
  createVerifyClient,
  runCiteCheck,
  SpendCapReached,
  SpendRefusal,
  type CiteCheckDeps,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
  type VerifyClient,
} from "@spector/brain";
import type { Badge, RunEvent, SpectorModelId } from "@spector/core";
import { MemoryCache, type SourceDeps } from "@spector/sources";
import { FixtureFetch, type FixtureStore } from "./fixture-fetch";
import { FixtureModel } from "./fixture-model";
import type { CiteCheckOutcome, RunMode } from "./metrics";
import { briefFor, countsTowardGates, isProvisional, type CiteCheckCase } from "./schema";

/** The date fixture runs state treatment "as of", so reports don't change by the day. */
export const FIXTURE_TODAY = "2026-12-05";
/** Never shown or sent anywhere: fixture CourtListener requests are answered from disk. */
const FIXTURE_TOKEN = "fixture";
const DEFAULT_CONCURRENCY = 6;

export interface RunCasesOptions {
  verify: VerifyClient;
  /** Fixture mode: the recorded sources. */
  fixtures?: FixtureStore;
  /** Live mode: real sources and the real model router. */
  live?: { sources: SourceDeps; model: StructuredModel };
  concurrency?: number;
  today?: string;
  spectorModel?: SpectorModelId;
  /** The pipeline; tests replace it. */
  run?: (input: { runId: string; documentName: string; text: string }, deps: CiteCheckDeps) => Promise<RunEvent[]>;
  /**
   * Fixture mode: sources added to the recorded ones, such as our own copy of the opinion text, to compare a
   * check read from it with the same check read from the recordings (scripts/compare-own-text.ts).
   */
  fixtureSources?: Pick<SourceDeps, "caseText">;
  /** Fixture mode: requests with no recording are added here ("METHOD url"). */
  misses?: string[];
  onProgress?: (done: number, total: number) => void;
  /**
   * Asked before each case starts; a reason stops the run there (live spend cap). Cases not started get no
   * outcome, and the reason is pushed to `stopped`.
   */
  stopBefore?: () => string | null;
  stopped?: string[];
  /** Live mode: wraps the case's model (inside the spend watch), e.g. to meter and record its calls. */
  wrapModel?: (c: CiteCheckCase, model: StructuredModel) => StructuredModel;
  /** Fixture mode: the case's model instead of the construction's (a recorded live run replayed). */
  modelFor?: (c: CiteCheckCase) => StructuredModel;
  /** Called as each scored case finishes (never for a case stopped at the cap). Awaited before the next case. */
  onCase?: (info: CaseFinished) => void | Promise<void>;
}

export interface CaseFinished {
  kase: CiteCheckCase;
  index: number;
  outcome: CiteCheckOutcome;
  /** The run's events; empty when the pipeline threw. */
  events: RunEvent[];
  startedAt: string;
  ms: number;
}

/** Quote text compared as the reader sees it: curly quotes and dashes plain, whitespace collapsed, case ignored. */
const plain = (t: string) =>
  t
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Misquote: the passage the quote check matched holds the opinion's original words (`originalQuote`) in full,
 * so the reader's diff of the brief's quote against that passage shows exactly the change. A passage cut
 * short, or a different passage that merely contains the changed word, is not a correct diff.
 */
function diffCorrect(c: CiteCheckCase, events: RunEvent[], citationId: string): boolean | undefined {
  if (c.category !== "misquote") return undefined;
  const original = c.construction?.originalQuote;
  if (!original) return false;
  const quote = events.find(
    (e): e is Extract<RunEvent, { type: "check_completed" }> =>
      e.type === "check_completed" && e.citationId === citationId && e.kind === "quote_fidelity",
  );
  if (!quote || quote.outcome === "pass" || !quote.evidenceText) return false;
  return plain(quote.evidenceText).includes(plain(original));
}

/**
 * What one run concluded for its case. The brief holds one citation: the badge is that of the first case
 * citation found. A fabricated case is shown green if ANY case citation in its brief is green (strictest
 * reading). No case citation found → `notExtracted` with `out_of_coverage` (nothing was shown); a failed
 * run → `error`.
 */
export function outcomeFor(c: CiteCheckCase, events: RunEvent[]): CiteCheckOutcome {
  const base = {
    caseId: c.id,
    category: c.category,
    expectedBadge: c.expectedBadge,
    counted: countsTowardGates(c),
    provisional: isProvisional(c),
  };
  const failed = events.find((e) => e.type === "run_failed");
  if (failed) return { ...base, actualBadge: "out_of_coverage", error: failed.error };

  const badges = new Map<string, Badge>();
  for (const e of events) if (e.type === "badge_assigned") badges.set(e.citationId, e.badge);
  const cases = events.filter(
    (e): e is Extract<RunEvent, { type: "citation_extracted" }> => e.type === "citation_extracted" && e.authorityKind === "case",
  );
  const primary = cases[0];
  if (!primary) return { ...base, actualBadge: "out_of_coverage", notExtracted: true };
  const own = badges.get(primary.citationId);
  if (!own) return { ...base, actualBadge: "out_of_coverage", error: "The citation got no badge" };

  const anyGreen = cases.some((e) => badges.get(e.citationId) === "verified");
  const actualBadge: Badge = c.category === "fabricated" && anyGreen ? "verified" : own;
  const reasons = events
    .filter(
      (e): e is Extract<RunEvent, { type: "check_completed" }> =>
        e.type === "check_completed" && e.citationId === primary.citationId && e.outcome !== "pass" && e.outcome !== "not_applicable",
    )
    .map((e) => `${e.kind}: ${e.outcome}: ${e.reason}`);
  const checks: NonNullable<CiteCheckOutcome["checks"]> = {};
  for (const e of events) if (e.type === "check_completed" && e.citationId === primary.citationId) checks[e.kind] = e.outcome;
  const diff = diffCorrect(c, events, primary.citationId);
  return { ...base, actualBadge, checks, ...(diff !== undefined ? { diffCorrect: diff } : {}), ...(reasons.length ? { reasons } : {}) };
}

/** How a run that met a spend refusal is reported: a stop, never a failed case and never a pass. */
export const SPEND_CAP_STOP = "stopped at the spend cap";

export function spendStopText(refusal: SpendRefusal): string {
  if (!(refusal instanceof SpendCapReached)) return `stopped: ${refusal.message}`;
  const why =
    refusal.reason === "no_cap"
      ? "no cap is set"
      : refusal.reason === "ledger_unavailable"
        ? "the spend ledger could not be used"
        : "the next model call could pass it";
  return `${SPEND_CAP_STOP} (${why})`;
}

/**
 * The live model for one case, noting a spend refusal. The pipeline turns a refusal into `run_failed` (as it
 * must in the app); here the case is then dropped and the run stops instead of scoring it as an error.
 */
class SpendWatch implements StructuredModel {
  refusal: SpendRefusal | null = null;
  constructor(private readonly inner: StructuredModel) {}
  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    try {
      return await this.inner.generate(req);
    } catch (err) {
      if (err instanceof SpendRefusal) this.refusal ??= err;
      throw err;
    }
  }
}

function depsFor(
  c: CiteCheckCase,
  mode: RunMode,
  opts: RunCasesOptions,
  fixtureFetch: FixtureFetch | null,
  watch: SpendWatch | null,
): CiteCheckDeps {
  const common = {
    verify: opts.verify,
    spectorModel: opts.spectorModel ?? ("fyse" as const),
    maxCitations: 150,
    today: opts.today ?? (mode === "fixtures" ? FIXTURE_TODAY : new Date().toISOString().slice(0, 10)),
  };
  if (mode === "fixtures") {
    if (!fixtureFetch) throw new Error("Fixture mode needs recorded fixtures.");
    return {
      ...common,
      // Nothing is waited for in fixture runs: a rate limit can't happen, and if it did it would be final.
      treatmentWaitCapSeconds: 0,
      model: opts.modelFor?.(c) ?? new FixtureModel(c),
      sources: { fetch: fixtureFetch.fetch as typeof fetch, cache: new MemoryCache(), courtListenerToken: FIXTURE_TOKEN, ...opts.fixtureSources },
    };
  }
  if (!opts.live) throw new Error("Live mode needs real sources and a model.");
  return { ...common, model: watch ?? opts.live.model, sources: opts.live.sources };
}

/**
 * Runs every case through the real cite-check pipeline, one run per case (its brief from `briefFor`), a
 * few at a time, and returns the outcomes in case order. Fixture mode answers sources from recordings and
 * models from each case's construction; live mode uses real sources and models (see cost.ts first).
 */
export async function runCases(cases: readonly CiteCheckCase[], mode: RunMode, opts: RunCasesOptions): Promise<CiteCheckOutcome[]> {
  const run = opts.run ?? ((input, deps) => runCiteCheck(input, deps, []));
  const fixtureFetch = mode === "fixtures" && opts.fixtures ? new FixtureFetch(opts.fixtures) : null;
  const outcomes: CiteCheckOutcome[] = new Array(cases.length);
  let next = 0;
  let done = 0;
  let halted: string | null = null;
  const worker = async () => {
    for (let i = next++; i < cases.length; i = next++) {
      const c = cases[i]!;
      const stop = halted ?? opts.stopBefore?.() ?? null;
      if (stop) {
        halted = stop;
        break;
      }
      const watch =
        mode === "live" && opts.live ? new SpendWatch(opts.wrapModel ? opts.wrapModel(c, opts.live.model) : opts.live.model) : null;
      let outcome: CiteCheckOutcome;
      let events: RunEvent[] = [];
      const startedAt = new Date().toISOString();
      const t0 = performance.now();
      try {
        events = await run({ runId: `eval-${c.id}`, documentName: `${c.id}.txt`, text: briefFor(c) }, depsFor(c, mode, opts, fixtureFetch, watch));
        outcome = outcomeFor(c, events);
      } catch (err) {
        if (err instanceof SpendRefusal && watch) watch.refusal ??= err;
        outcome = {
          caseId: c.id,
          category: c.category,
          expectedBadge: c.expectedBadge,
          actualBadge: "out_of_coverage",
          counted: countsTowardGates(c),
          provisional: isProvisional(c),
          error: err instanceof Error ? err.message : String(err),
        };
      }
      // A case that met the spend cap is not scored: it left no outcome, and no new case starts.
      if (watch?.refusal) {
        halted ??= spendStopText(watch.refusal);
        break;
      }
      outcomes[i] = outcome;
      await opts.onCase?.({ kase: c, index: i, outcome, events, startedAt, ms: Math.round(performance.now() - t0) });
      opts.onProgress?.(++done, cases.length);
    }
  };
  const width = Math.max(1, Math.min(opts.concurrency ?? DEFAULT_CONCURRENCY, cases.length));
  await Promise.all(Array.from({ length: width }, worker));
  if (fixtureFetch && opts.misses) opts.misses.push(...fixtureFetch.misses);
  if (halted) opts.stopped?.push(halted);
  // A stopped run leaves holes for the cases it never started.
  return outcomes.filter((o): o is CiteCheckOutcome => o !== undefined);
}

/** A verify client for an eval run's local service (no key: development mode). */
export function evalVerifyClient(url: string): VerifyClient {
  return createVerifyClient({ url, key: "", timeoutMs: 60_000 });
}
