import {
  CHECK_KINDS,
  decideBadge,
  type CheckKind,
  type CheckResult,
  type RunEventInput,
  type RunMode,
  type SpectorModelId,
} from "@spector/core";
import {
  getCapOpinion,
  getClOpinionText,
  type OpinionText,
  type SourceDeps,
} from "@spector/sources";
import type { RunEmitter } from "../events";
import { resolveProfile } from "../profiles";
import { BrainError, RunStoppedError, type StructuredModel } from "../providers/types";
import { existenceCheck } from "./checks/existence";
import { metadataCheck } from "./checks/metadata";
import { pageBounds, pinCiteCheck, pinCiteUnavailable } from "./checks/pin-cite";
import { quoteCheck, type OpinionUnavailable } from "./checks/quote";
import { statuteChecks } from "./checks/statute";
import { supportCheck } from "./checks/support";
import { TREATMENT_RATE_LIMITED_COPY, treatmentCheck, treatmentIsFree } from "./checks/treatment";
import { findCitations } from "./find";
import { lookUpAll, type LookupOutcome, type ResolvedCase } from "./lookup";
import type { FoundCitation, VerifyClient } from "./types";

/**
 * The cite-check run, as stages. Each stage takes an emitter, emits its own RunEvents and is safe to re-run:
 * it reads only its arguments (and the sources' cache), so a durable workflow can run each one as a step and
 * retry it. `runCiteCheck` (pipeline.ts) runs them in-process.
 */

/** Citations checked together in one stage call (one workflow step). */
export const CHECK_BATCH_SIZE = 4;

export interface CiteCheckDeps {
  sources: SourceDeps;
  verify: VerifyClient;
  model: StructuredModel;
  spectorModel: SpectorModelId;
  /** The depth the user chose, recorded on `run_started`. `spectorModel` is the profile it runs. */
  mode?: RunMode;
  /** Case citations checked per run; the rest are shown as unchecked. */
  maxCitations: number;
  /** The date treatment results are stated "as of" (YYYY-MM-DD). */
  today: string;
  /** How long `runCiteCheck` waits for a rate-limited treatment check. Default: SPECTOR_TREATMENT_WAIT_CAP_SECONDS, else 600. */
  treatmentWaitCapSeconds?: number;
  /**
   * How many cases per run get the treatment check, the first by position in the document. The rest show
   * that treatment wasn't checked and why. Default: SPECTOR_TREATMENT_MAX_CASES, else 3.
   */
  treatmentMaxCases?: number;
  /**
   * True once the owner has stopped the run. Asked before each citation's checks start, before its source and
   * model calls, and before each retried treatment: once true, nothing new starts and the stage throws
   * `RunStoppedError` (a call already in flight finishes). Absent: never stopped.
   */
  stopped?: () => boolean | Promise<boolean>;
  /**
   * How a citation's support is settled (absent, or undefined for a citation: reviewed for the claim the finder
   * read). `{ proposition }`: reviewed for that claim instead. `{ result }`: not reviewed (no model call), that
   * result given. An answer's check uses it for a mention of a case: reviewed for the claim its own words make,
   * or, for one that only names the case, a neutral result. Asked more than once per citation (`runCiteCheck`
   * checks the reviewed ones first), so it must give the same answer each time.
   */
  supportPlan?: (citation: FoundCitation) => { proposition: string } | { result: CheckResult } | undefined;
}

/**
 * `model` for the checks, with the stop check as the last thing before every call it issues: each
 * `generate` asks `deps.stopped` first and throws `RunStoppedError` instead of calling. Every model call in
 * the cite-check path goes through this (the auditor and tie-breaker in `supportCheck`, each classifier in
 * `treatmentCheck`), so a stop that lands while a source search or an earlier model call is in flight still
 * starts nothing new. A call already issued finishes.
 */
function stoppableModel(deps: Pick<CiteCheckDeps, "model" | "stopped">): StructuredModel {
  const { model, stopped } = deps;
  if (!stopped) return model;
  return {
    async generate(req) {
      if (await stopped()) throw new RunStoppedError();
      return model.generate(req);
    },
  };
}

/** Throws `RunStoppedError` when the run has been stopped, so no new paid or source call starts. */
async function assertNotStopped(deps: Pick<CiteCheckDeps, "stopped">): Promise<void> {
  if (deps.stopped && (await deps.stopped())) throw new RunStoppedError();
}

export interface CitationWork {
  citation: FoundCitation;
  /**
   * The case lookup. Null when it is missing: such a case citation is never dropped, its existence is
   * uncertain ("The case lookup didn't finish"). Build work with `citationWork`, which leaves out the
   * citations `stageFind` settled (not a case, or past the cap).
   */
  lookup: LookupOutcome | null;
  /** For a short form (Id., supra, a short cite): the full citation it resolves to. */
  fullCitation?: FoundCitation;
  /** Set when this case is past the run's treatment cap: the cap, for the line that says so. */
  treatmentCap?: number;
}

/** The default number of cases per run that get the treatment check (SPECTOR_TREATMENT_MAX_CASES). */
export const DEFAULT_TREATMENT_MAX_CASES = 3;

/**
 * The run's treatment cap: the deps' value, else SPECTOR_TREATMENT_MAX_CASES, else 3. Anything but a whole
 * number of 0 or more is a configuration error (thrown).
 */
export function treatmentCaseCap(
  deps: Pick<CiteCheckDeps, "treatmentMaxCases">,
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = deps.treatmentMaxCases ?? (env.SPECTOR_TREATMENT_MAX_CASES?.trim() || undefined);
  if (raw === undefined) return DEFAULT_TREATMENT_MAX_CASES;
  const cap = Number(raw);
  if (!Number.isInteger(cap) || cap < 0) {
    throw new BrainError(
      `The treatment case cap must be a whole number, 0 or more (got ${raw}).`,
      "config",
    );
  }
  return cap;
}

/** The line for a case past the run's treatment cap. */
export const treatmentCapCopy = (cap: number) =>
  cap === 0
    ? "Treatment wasn't checked: reading later opinions is turned off, to stay within CourtListener's limits"
    : `Treatment wasn't checked: Spector reads later opinions for the first ${cap} ${cap === 1 ? "case" : "cases"} in a document, to stay within CourtListener's limits`;

/**
 * A citation whose checks are done except treatment, which was rate limited. Carries everything needed to
 * finish it in a later stage call (all plain JSON, so it can cross workflow steps).
 */
export interface PendingTreatment {
  id: string;
  retryAt: string;
  case: ResolvedCase;
  cite: Pick<FoundCitation, "volume" | "reporter" | "page">;
  /** The other five checks, for the badge. */
  results: CheckResult[];
}

// ---------------------------------------------------------------------------------------------
// Copy

export const STATUTE_COPY = "Statutes and record cites aren't checked yet";
export const overCapCopy = (limit: number) => `Unchecked: this run's limit is ${limit} citations`;
export const NOT_FOUND_SKIP_COPY = "Skipped because the case wasn't found";
export const UNCONFIRMED_SKIP_COPY = "Skipped because the case couldn't be confirmed";
export const COULD_NOT_FINISH_COPY = "This check couldn't finish";
export const OPINION_UNAVAILABLE_COPY =
  "The opinion's text couldn't be fetched, so this couldn't be checked";
export const LOOKUP_MISSING_COPY = "The case lookup didn't finish";
const SHORT_FORM_UNTIED_COPY =
  "Couldn't tie this short citation to its full citation to compare the name, court and year";

const OTHER_KINDS = CHECK_KINDS.filter((k) => k !== "existence");

const PERFORMER: Record<CheckKind, CheckResult["performedBy"]> = {
  existence: "code",
  metadata: "code",
  pin_cite: "code",
  quote_fidelity: "code",
  proposition_support: "auditor_model",
  treatment: "treatment_graph",
};

const check = (kind: CheckKind, outcome: CheckResult["outcome"], reason: string): CheckResult => ({
  kind,
  outcome,
  performedBy: PERFORMER[kind],
  reason,
});

// ---------------------------------------------------------------------------------------------
// Which citations are checked

/** Case citations, in document order, up to the run's limit. Everything else is settled by `stageFind`. */
export function citationsToCheck(
  citations: readonly FoundCitation[],
  maxCitations: number,
): FoundCitation[] {
  return citations.filter((c) => c.authorityKind === "case").slice(0, Math.max(0, maxCitations));
}

/** The work for `stageCheckBatch`: every citation to check, with its lookup and (for a short form) its full citation. */
export function citationWork(
  citations: readonly FoundCitation[],
  lookups: Record<string, LookupOutcome>,
  maxCitations: number,
  treatmentCases: number = DEFAULT_TREATMENT_MAX_CASES,
): CitationWork[] {
  const byId = new Map(citations.map((c) => [c.id, c]));
  // The first `treatmentCases` distinct cases that read CourtListener, by position; a short form shares its
  // case's place. A case whose verdict needs no request (an uncovered court, no CourtListener record) takes
  // no place, and a capped case still gets the overruled table's verdict (`checkCitation`).
  const treated = new Set<string>();
  return citationsToCheck(citations, maxCitations).map((c) => {
    const full = c.resolvesTo !== null ? byId.get(c.resolvesTo) : undefined;
    const lookup = lookups[c.id] ?? null;
    let capped = false;
    const cited = full ?? c;
    if (lookup?.kind === "found" && !treatmentIsFree(lookup.case, cited)) {
      const key = lookup.case.sourceId;
      if (!treated.has(key)) {
        if (treated.size < treatmentCases) treated.add(key);
        else capped = true;
      }
    }
    return {
      citation: c,
      lookup,
      ...(full ? { fullCitation: full } : {}),
      ...(capped ? { treatmentCap: treatmentCases } : {}),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Run memo: one opinion fetch and one treatment check per case, shared by its short forms

export interface TreatmentOutcome {
  result: CheckResult;
  /** Set when the source was rate limited: retry after this time. */
  retryAt?: string;
}

/**
 * Where settled treatment outcomes (never a rate-limited one) are kept, keyed by case and citation. The
 * in-process run keeps them in memory; a workflow can back this with the source cache so a case cited in
 * two batch steps is searched once.
 */
export interface TreatmentStore {
  get(key: string): Promise<TreatmentOutcome | undefined>;
  set(key: string, outcome: TreatmentOutcome): Promise<void>;
}

export function memoryTreatmentStore(): TreatmentStore {
  const outcomes = new Map<string, TreatmentOutcome>();
  return {
    async get(key) {
      return outcomes.get(key);
    },
    async set(key, outcome) {
      outcomes.set(key, outcome);
    },
  };
}

/**
 * What one run shares between its stages. `runCiteCheck` makes one per run; a stage called without one
 * (a workflow step) gets a fresh one for that call. Never longer-lived than a run: a cached "unavailable"
 * opinion must not outlive the run that saw the outage.
 */
export interface RunMemo {
  /** Opinion text (or why it is unavailable) per source id, in flight or done. */
  opinions: Map<string, Promise<OpinionText | OpinionUnavailable>>;
  treatment: TreatmentStore;
}

export function createRunMemo(treatment: TreatmentStore = memoryTreatmentStore()): RunMemo {
  return { opinions: new Map(), treatment };
}

/** The opinion text: CAP first (it has page breaks), else CourtListener. Any failure is "unavailable" (R9). */
async function fetchOpinion(
  rc: ResolvedCase,
  sources: SourceDeps,
): Promise<OpinionText | OpinionUnavailable> {
  try {
    if (rc.cap) {
      const cap = await getCapOpinion(rc.cap, sources);
      if (cap.ok) return cap.value;
    }
    if (rc.clusterId !== null) {
      const cl = await getClOpinionText(rc.clusterId, sources);
      if (cl.ok) return cl.value;
    }
  } catch {
    // Source clients do not throw; if one does, the opinion is still just unavailable.
  }
  return { unavailable: OPINION_UNAVAILABLE_COPY };
}

function opinionFor(rc: ResolvedCase, deps: CiteCheckDeps, memo: RunMemo) {
  let pending = memo.opinions.get(rc.sourceId);
  if (!pending) {
    pending = fetchOpinion(rc, deps.sources);
    memo.opinions.set(rc.sourceId, pending);
  }
  return pending;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const treatmentKey = (rc: ResolvedCase, cite: PendingTreatment["cite"]) =>
  `${rc.sourceId}|${squash(`${cite.volume ?? ""} ${cite.reporter ?? ""} ${cite.page ?? ""}`)}`;

async function runTreatment(
  rc: ResolvedCase,
  cite: PendingTreatment["cite"],
  deps: CiteCheckDeps,
  capped?: string,
): Promise<TreatmentOutcome> {
  try {
    return await treatmentCheck(
      rc,
      {
        sources: deps.sources,
        model: stoppableModel(deps),
        today: deps.today,
        ...(deps.stopped ? { stopped: deps.stopped } : {}),
      },
      cite,
      capped !== undefined ? { capped } : {},
    );
  } catch (err) {
    if (err instanceof BrainError) throw err;
    return { result: check("treatment", "uncertain", COULD_NOT_FINISH_COPY) };
  }
}

/** The store's outcome for `key`, or undefined when it has none or fails: a store failure means a live search. */
async function storedTreatment(
  store: TreatmentStore,
  key: string,
): Promise<TreatmentOutcome | undefined> {
  try {
    return await store.get(key);
  } catch {
    return undefined;
  }
}

/** Keeps a settled outcome. A store failure only costs a later search; it never fails the check. */
async function keepTreatment(
  store: TreatmentStore,
  key: string,
  outcome: TreatmentOutcome,
): Promise<void> {
  try {
    await store.set(key, outcome);
  } catch {
    // Ignored: the outcome is still returned to this check.
  }
}

/**
 * Treatment for one case and citation: the store's settled outcome, else one check shared by every caller
 * in this stage call (`inFlight`). A settled outcome goes into the store; a rate-limited one does not.
 * A store that throws is treated as empty (R33).
 */
function treatmentFor(
  rc: ResolvedCase,
  cite: PendingTreatment["cite"],
  deps: CiteCheckDeps,
  store: TreatmentStore,
  inFlight: Map<string, Promise<TreatmentOutcome>>,
): Promise<TreatmentOutcome> {
  const key = treatmentKey(rc, cite);
  let pending = inFlight.get(key);
  if (!pending) {
    pending = (async () => {
      const known = await storedTreatment(store, key);
      if (known && !known.retryAt) return known;
      const outcome = await runTreatment(rc, cite, deps);
      if (!outcome.retryAt) await keepTreatment(store, key, outcome);
      return outcome;
    })();
    inFlight.set(key, pending);
  }
  return pending;
}

// ---------------------------------------------------------------------------------------------
// Helpers

/**
 * R30: one check throwing never fails the run. Anything but a BrainError becomes this check's uncertain
 * "couldn't finish". A BrainError has already been handled inside the model checks; one that escapes
 * (a configuration error) is a run-level failure.
 */
async function guard(
  kind: CheckKind,
  fn: () => CheckResult | Promise<CheckResult>,
): Promise<CheckResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof BrainError) throw err;
    return check(kind, "uncertain", COULD_NOT_FINISH_COPY);
  }
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * Runs `fn` over `items`, at most `limit` at once, and returns one settled promise per item in item order.
 * Settled, so a failure that is not awaited yet is never an unhandled rejection. After the first failure no
 * new item starts (items already running finish); an item that never started settles with that failure.
 */
function pool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<Settled<R>>[] {
  let active = 0;
  let failure: { error: unknown } | null = null;
  const waiting: Array<() => void> = [];
  const acquire = () => {
    if (active < limit) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => waiting.push(resolve));
  };
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };
  return items.map(async (item): Promise<Settled<R>> => {
    await acquire();
    try {
      if (failure) return { ok: false, error: failure.error };
      return { ok: true, value: await fn(item) };
    } catch (error) {
      failure ??= { error };
      return { ok: false, error };
    } finally {
      release();
    }
  });
}

function checkEvent(citationId: string, r: CheckResult, quotedText?: string | null): RunEventInput {
  return {
    type: "check_completed",
    citationId,
    kind: r.kind,
    outcome: r.outcome,
    reason: r.reason,
    ...(r.evidenceText ? { evidenceText: r.evidenceText } : {}),
    ...(r.kind === "quote_fidelity" && quotedText ? { quotedText } : {}),
    ...(r.kind === "treatment" && r.treatment ? { treatment: r.treatment } : {}),
  };
}

const badgeEvent = (citationId: string, results: CheckResult[]): RunEventInput => ({
  type: "badge_assigned",
  citationId,
  badge: decideBadge(results).badge,
});

// ---------------------------------------------------------------------------------------------
// Stages

export async function stageStart(
  emitter: RunEmitter,
  input: {
    documentName: string;
    spectorModel: SpectorModelId;
    mode?: RunMode;
    citationLimit: number;
  },
): Promise<void> {
  await emitter.emit({
    type: "run_started",
    task: "Check citations",
    spectorModel: input.spectorModel,
    ...(input.mode !== undefined ? { mode: input.mode } : {}),
    documentName: input.documentName,
    citationLimit: input.citationLimit,
  });
}

/**
 * Reads the document (already text: the caller extracts uploads first) and finds its citations. Emits one
 * `citation_extracted` per citation, in document order. Citations that will not be checked (anything but a
 * case, and case citations past the run's limit) are settled here: all six checks `out_of_coverage` and an
 * `out_of_coverage` badge, so none is silently dropped. Returns every citation found.
 */
export async function stageFind(
  emitter: RunEmitter,
  text: string,
  deps: CiteCheckDeps,
): Promise<FoundCitation[]> {
  await emitter.step("read_document", async () => undefined);
  const found = await emitter.step("find_citations", () => findCitations(text, deps.verify));

  for (const c of found) {
    await emitter.emit({
      type: "citation_extracted",
      citationId: c.id,
      rawText: c.fullText || c.rawText,
      authorityKind: c.authorityKind,
      ...(c.proposition ? { proposition: c.proposition } : {}),
      ...(c.quotedText ? { quotedText: c.quotedText } : {}),
      ...(c.pinCite ? { pinCite: c.pinCite } : {}),
    });
  }

  const checked = new Set(citationsToCheck(found, deps.maxCitations).map((c) => c.id));
  for (const c of found) {
    if (checked.has(c.id)) continue;
    const reason = c.authorityKind === "case" ? overCapCopy(deps.maxCitations) : STATUTE_COPY;
    // A section of the United States Code is read from our own copy of it, when that is loaded.
    const statute =
      c.authorityKind === "statute" && deps.sources.lawText
        ? await statuteChecks({ ...c, written: text.slice(c.span.start, c.span.end + 60) }, deps.sources.lawText)
        : null;
    const results = statute
      ? statute.map((s) => ({ ...check(s.kind, s.outcome, s.reason), performedBy: "code" as const, ...(s.evidenceText ? { evidenceText: s.evidenceText } : {}) }))
      : CHECK_KINDS.map((kind) => check(kind, "out_of_coverage", reason));
    for (const r of results) await emitter.emit(checkEvent(c.id, r, statute ? c.quotedText : null));
    await emitter.emit(badgeEvent(c.id, results));
  }
  return found;
}

/**
 * Looks up the citations to check (case citations within the limit; others in `citations` are ignored) and
 * emits `source_opened` for each one found. Short forms share their full citation's outcome.
 */
export async function stageLookUp(
  emitter: RunEmitter,
  text: string,
  citations: readonly FoundCitation[],
  deps: CiteCheckDeps,
): Promise<Record<string, LookupOutcome>> {
  const toCheck = citationsToCheck(citations, deps.maxCitations);
  const lookups = await emitter.step("look_up", () => lookUpAll(text, toCheck, deps.sources));
  for (const c of toCheck) {
    const o = lookups[c.id];
    if (o?.kind !== "found") continue;
    await emitter.emit({
      type: "source_opened",
      citationId: c.id,
      sourceId: o.case.sourceId,
      sourceLabel: o.case.label,
    });
  }
  return lookups;
}

interface CitationChecked {
  events: RunEventInput[];
  pending: PendingTreatment | null;
}

async function checkCitation(
  work: CitationWork,
  deps: CiteCheckDeps,
  memo: RunMemo,
  treatmentInFlight: Map<string, Promise<TreatmentOutcome>>,
): Promise<CitationChecked> {
  await assertNotStopped(deps);
  const c = work.citation;
  const lookup = work.lookup;
  const events: RunEventInput[] = [];
  const emit = (r: CheckResult) => events.push(checkEvent(c.id, r, c.quotedText));

  const existence = lookup
    ? await guard("existence", () => existenceCheck(lookup))
    : check("existence", "uncertain", LOOKUP_MISSING_COPY);
  emit(existence);
  if (existence.outcome !== "pass" || lookup?.kind !== "found") {
    // R31: nothing else can be checked against a case that wasn't found or couldn't be confirmed.
    const reason = existence.outcome === "fail" ? NOT_FOUND_SKIP_COPY : UNCONFIRMED_SKIP_COPY;
    const results = [
      existence,
      ...OTHER_KINDS.map((kind) => check(kind, "out_of_coverage", reason)),
    ];
    for (const r of results.slice(1)) emit(r);
    events.push(badgeEvent(c.id, results));
    return { events, pending: null };
  }

  const rc = lookup.case;
  await assertNotStopped(deps);
  const opinion = await opinionFor(rc, deps, memo);

  // A short form's name, court and year are its full citation's: never compare a short-form name alone.
  const full = c.resolvesTo === null ? c : (work.fullCitation ?? null);
  const metadata = await guard("metadata", () =>
    full ? metadataCheck(full, rc) : check("metadata", "uncertain", SHORT_FORM_UNTIED_COPY),
  );
  emit(metadata);

  let quote: { result: CheckResult; page: number | null; endPage: number | null };
  try {
    quote = await quoteCheck(c, opinion, deps.verify);
  } catch (err) {
    if (err instanceof BrainError) throw err;
    quote = {
      result: check("quote_fidelity", "uncertain", COULD_NOT_FINISH_COPY),
      page: null,
      endPage: null,
    };
  }
  // Only a quote that matched has a page. A misquote's nearest passage, or a quote the check couldn't
  // settle or place, says nothing about the pin page.
  const located = quote.result.outcome === "pass" && quote.page !== null;
  if (located && !("unavailable" in opinion)) {
    events.push({
      type: "passage_matched",
      citationId: c.id,
      passageId: `${opinion.sourceId}:p${quote.page}`,
      page: quote.page!,
    });
  }
  emit(quote.result);

  const pin = await guard("pin_cite", () =>
    "unavailable" in opinion
      ? pinCiteUnavailable(c, opinion.unavailable, rc)
      : pinCiteCheck(
          c,
          rc,
          located ? quote.page : null,
          opinion.pages !== null && opinion.pages.length > 0,
          located ? quote.endPage : null,
          pageBounds(opinion),
        ),
  );
  emit(pin);

  const cite: PendingTreatment["cite"] = {
    ...(c.volume !== undefined ? { volume: c.volume } : {}),
    ...(c.reporter !== undefined ? { reporter: c.reporter } : {}),
    ...(c.page !== undefined ? { page: c.page } : {}),
  };
  await assertNotStopped(deps);
  const tiebreakAlways = resolveProfile(deps.spectorModel).tiebreakEveryDisputedClaim;
  const plan = deps.supportPlan?.(c);
  const [support, treatment] = await Promise.all([
    plan && "result" in plan
      ? plan.result
      : guard("proposition_support", () =>
          supportCheck(plan ? { ...c, proposition: plan.proposition } : c, opinion, stoppableModel(deps), {
            tiebreakAlways,
          }),
        ),
    // Over the cap: no CourtListener reading, never stored (a later run may read it in full).
    work.treatmentCap !== undefined
      ? runTreatment(rc, cite, deps, treatmentCapCopy(work.treatmentCap))
      : treatmentFor(rc, cite, deps, memo.treatment, treatmentInFlight),
  ]);
  emit(support);

  const results = [existence, metadata, quote.result, pin, support];
  if (treatment.retryAt) {
    // The badge waits for treatment; `stageTreatment` finishes it.
    return { events, pending: { id: c.id, retryAt: treatment.retryAt, case: rc, cite, results } };
  }
  emit(treatment.result);
  events.push(badgeEvent(c.id, [...results, treatment.result]));
  return { events, pending: null };
}

/**
 * Checks a batch of citations, up to four at once. Per citation: existence; then, if the case was found,
 * its opinion (CAP, else CourtListener, fetched once per case), metadata, quote (with `passage_matched`),
 * pin cite, support and treatment, then the badge. A citation whose treatment was rate limited gets no
 * treatment result or badge yet and is returned in `pendingTreatment`.
 *
 * Citations are checked concurrently but their events are emitted in work order, one citation at a time,
 * so a re-run of this stage emits the same events in the same order. If one citation throws (only a
 * BrainError can), no further citation starts and the stage throws.
 *
 * `memo` is the run's (`runCiteCheck` passes one); without it the stage uses a fresh one.
 */
export async function stageCheckBatch(
  emitter: RunEmitter,
  work: readonly CitationWork[],
  deps: CiteCheckDeps,
  memo: RunMemo = createRunMemo(),
): Promise<{ pendingTreatment: PendingTreatment[] }> {
  // Anything but a case was settled by `stageFind`. Every case citation is checked, even with no lookup.
  const todo = work.filter((w) => w.citation.authorityKind === "case");
  const inFlight = new Map<string, Promise<TreatmentOutcome>>();
  const pendingTreatment: PendingTreatment[] = [];
  for (const settled of pool(todo, CHECK_BATCH_SIZE, (w) =>
    checkCitation(w, deps, memo, inFlight),
  )) {
    const r = await settled;
    if (!r.ok) throw r.error;
    for (const e of r.value.events) await emitter.emit(e);
    if (r.value.pending) pendingTreatment.push(r.value.pending);
  }
  return { pendingTreatment };
}

/**
 * Re-runs treatment for citations that were rate limited, then assigns their badges. Still rate limited:
 * returned again in `pendingTreatment`, unless `finalAttempt`, when treatment is out of coverage with
 * the slow-down copy and the badge is assigned.
 */
export async function stageTreatment(
  emitter: RunEmitter,
  pending: readonly PendingTreatment[],
  deps: CiteCheckDeps,
  finalAttempt: boolean,
  memo: RunMemo = createRunMemo(),
): Promise<{ pendingTreatment: PendingTreatment[] }> {
  // One new attempt per case in this call, shared by its short forms.
  const inFlight = new Map<string, Promise<TreatmentOutcome>>();
  const still: PendingTreatment[] = [];
  const settled = pool(pending, CHECK_BATCH_SIZE, async (p) => {
    await assertNotStopped(deps);
    return treatmentFor(p.case, p.cite, deps, memo.treatment, inFlight);
  });
  for (const [i, s] of settled.entries()) {
    const r = await s;
    if (!r.ok) throw r.error;
    const p = pending[i]!;
    let result = r.value.result;
    if (r.value.retryAt) {
      if (!finalAttempt) {
        still.push({ ...p, retryAt: r.value.retryAt });
        continue;
      }
      result = check("treatment", "out_of_coverage", TREATMENT_RATE_LIMITED_COPY);
    }
    await emitter.emit(checkEvent(p.id, result));
    await emitter.emit(badgeEvent(p.id, [...p.results, result]));
  }
  return { pendingTreatment: still };
}

export async function stageFinish(emitter: RunEmitter, startedAt: number): Promise<void> {
  await emitter.emit({ type: "run_completed", durationMs: Math.max(0, Date.now() - startedAt) });
}
