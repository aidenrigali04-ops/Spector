import {
  CHECK_KINDS,
  decideBadge,
  reduceRun,
  type CheckResult,
  type Answer,
  type AnswerField,
  type ChatEvent,
  type CheckView,
  type CitationView,
  type QuoteResult,
  type RunEvent,
  type SourceRef,
} from "@spector/core";
import { runCiteCheck, type CiteCheckDeps } from "../citecheck/pipeline";
import { MemorySink } from "../events";
import type { FoundCitationRaw, VerifyClient } from "../citecheck/types";
import type { StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";

type SourceEvent = Extract<ChatEvent, { type: "source" }>;
type MentionEvent = Extract<ChatEvent, { type: "mention" }>;
type TextUncheckedEvent = Extract<ChatEvent, { type: "text_unchecked" }>;
/** What `checkAnswer` emits: a source's result, a citation found elsewhere in the answer's text, or the note that the text's citations couldn't be found. */
export type CheckEvent = SourceEvent | MentionEvent | TextUncheckedEvent;
type Item = "why" | "missing";

/** One case source in the brief. `citationStart` is where its own citation begins; only a citation found from there on is its own. */
export interface BriefSpan {
  item: Item;
  index: number;
  start: number;
  end: number;
  citationStart: number;
}

/** One text field of the answer in the brief. */
export interface BriefField {
  field: AnswerField;
  index: number | null;
  start: number;
  end: number;
}

/** The run id the in-process check of an answer uses. Its events are never stored. */
const ANSWER_RUN_ID = "answer-check";
const ANSWER_DOCUMENT_NAME = "Answer";
/** Why a citation that couldn't be read or checked is Unchecked. */
export const UNREAD_CITATION_COPY = "Spector couldn't read this citation, so it wasn't checked.";
/** Why a citation whose check ended early (the run failed) is Unchecked. */
export const UNFINISHED_CITATION_COPY = "Spector couldn't finish checking this citation.";

function items(a: Answer): { item: Item; index: number; text: string; source: SourceRef }[] {
  return [
    ...a.why.map((w, index) => ({ item: "why" as const, index, text: w.point, source: w.source })),
    ...a.missing.map((m, index) => ({ item: "missing" as const, index, text: m.flag, source: m.source })),
  ];
}

/**
 * Writes the whole answer as a brief the existing finder reads, one paragraph per text field in answer order
 * (bottom line, each reason, each missing item, next step), so a citation anywhere in it is found.
 * A case source's paragraph is `<point> "<quote>" <citation>.`: the point is read as the proposition the case
 * is cited for and the quote as text quoted from it (the shape of the eval briefs). `spans` records where
 * each case source's own citation starts, so its result is never taken from a case its point names.
 */
export function answerAsBrief(a: Answer): { text: string; spans: BriefSpan[]; fields: BriefField[] } {
  let text = "";
  const spans: BriefSpan[] = [];
  const fields: BriefField[] = [];
  const add = (field: AnswerField, index: number | null, body: string): number => {
    if (text) text += "\n\n";
    const start = text.length;
    text += body;
    fields.push({ field, index, start, end: text.length });
    return start;
  };

  if (a.bottomLine.trim()) add("bottomLine", null, a.bottomLine.trim());
  for (const { item, index, text: point, source } of items(a)) {
    if (source.kind !== "case") {
      if (point.trim()) add(item, index, point.trim());
      continue;
    }
    const lead = `${point.trim()} ${source.quote?.trim() ? `"${source.quote.trim()}" ` : ""}`;
    const start = add(item, index, `${lead}${source.citation.trim().replace(/\.+$/, "")}.`);
    spans.push({ item, index, start, end: text.length, citationStart: start + lead.length });
  }
  if (a.nextStep.trim()) add("nextStep", null, a.nextStep.trim());
  return { text, spans, fields };
}

/** A citation that couldn't be read or checked: shown as Unchecked, never without a status. */
function uncheckedView(id: string, rawText: string, reason: string = UNREAD_CITATION_COPY): CitationView {
  const checks: Partial<Record<(typeof CHECK_KINDS)[number], CheckView>> = {};
  for (const kind of CHECK_KINDS) checks[kind] = { outcome: "out_of_coverage", reason };
  return { id, rawText, authorityKind: "case", checks, badge: "out_of_coverage" };
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * One document quotation against the conversation's documents: "exact" as soon as one document holds it
 * word for word, "exact_with_alterations" when one holds it allowing for the quote's own brackets or
 * ellipses, else "mismatch" when one holds something close, else "not_found". Null when the verify service
 * couldn't be asked, or the check was stopped: never reported as checked. Never throws.
 */
/** The most document quotations sent to Verify at once: each request carries the whole document. */
export const QUOTE_CHECKS_AT_ONCE = 4;

/** Runs tasks with at most `n` in flight; each answer comes back on its own promise, in any order. */
function limiter(n: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      waiting.shift()?.();
    }
  };
}

async function checkQuote(quote: string, ctx: ConversationContext, verify: VerifyClient, signal?: AbortSignal): Promise<QuoteResult | null> {
  const texts = ctx.documents.flatMap((d) => (d.text === null ? [] : [{ text: d.text }]));
  if (texts.length === 0) return "not_found";
  const q = squash(quote);
  const docs = texts.sort((a, b) => Number(squash(b.text).includes(q)) - Number(squash(a.text).includes(q)));
  let best: QuoteResult = "not_found";
  try {
    for (const d of docs) {
      if (signal?.aborted) return null;
      const r = await verify.matchQuote(quote, null, d.text);
      if (r.status === "exact") return "exact";
      if (r.status === "exact_with_alterations") best = "exact_with_alterations";
      else if (r.status === "mismatch" && best === "not_found") best = "mismatch";
    }
  } catch {
    return null;
  }
  return best;
}

const abortError = () => new DOMException("The answer check was stopped.", "AbortError");

/**
 * How long an answer's check waits on a rate-limited treatment check: not at all. A chat turn runs inside one
 * time-limited request, and treatment's CourtListener share is paced by the minute (a Supreme Court case can need
 * nine requests at two a minute), so waiting it out outlasts the turn. Treatment then says it couldn't be checked
 * because the case database asked us to slow down; a full cite check, which waits durably, still reads it.
 */
export const ANSWER_TREATMENT_WAIT_CAP_SECONDS = 0;

/** The signals that stop an answer's check: the reader leaving, the turn's check budget running out. */
const anyOf = (...signals: (AbortSignal | undefined)[]): AbortSignal | undefined => {
  const set = signals.filter((s): s is AbortSignal => s !== undefined);
  return set.length > 1 ? AbortSignal.any(set) : set[0];
};

/**
 * The run's events, or, if `deadline` is reached first, the events it had emitted by then: its unfinished
 * citations then have no badge and are shown Unchecked. The run is left to end on its own (every dependency
 * fails fast once the deadline is reached, `guardedDeps`); nothing it emits later is read.
 */
async function runWithin(input: Parameters<typeof runCiteCheck>[0], deps: CiteCheckDeps, deadline: AbortSignal | undefined): Promise<RunEvent[]> {
  const sink = new MemorySink();
  const run = runCiteCheck(input, deps, [sink]);
  if (!deadline) return run;
  run.catch(() => undefined);
  let onAbort = () => {};
  const reached = new Promise<null>((resolve) => {
    onAbort = () => resolve(null);
    if (deadline.aborted) resolve(null);
    else deadline.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return (await Promise.race([run, reached])) ?? [...sink.events];
  } finally {
    deadline.removeEventListener("abort", onAbort);
  }
}

/**
 * The cite check's dependencies, made to fail fast once `signal` (the reader leaving or the check budget running
 * out) is aborted: every verify call, model call and source request after that throws (and model calls and source
 * requests in flight are cancelled), so the run ends at once. A rate-limited treatment check is never waited on
 * (ANSWER_TREATMENT_WAIT_CAP_SECONDS). The pipeline itself is unchanged. Extracted citations are kept in `raws`.
 */
function guardedDeps(
  deps: CiteCheckDeps,
  raws: FoundCitationRaw[],
  signal: AbortSignal | undefined,
  ok: { ok: boolean },
): CiteCheckDeps {
  const guard = () => {
    if (signal?.aborted) throw abortError();
  };
  const verify: VerifyClient = {
    extract: async (text) => {
      guard();
      const found = await deps.verify.extract(text);
      guard();
      raws.push(...found);
      ok.ok = true;
      return found;
    },
    documentText: async (file, name) => {
      guard();
      return deps.verify.documentText(file, name);
    },
    matchQuote: async (quote, pages, text) => {
      guard();
      return deps.verify.matchQuote(quote, pages, text);
    },
  };
  const model: StructuredModel = {
    async generate(req) {
      guard();
      const s = signal && req.signal ? AbortSignal.any([signal, req.signal]) : (signal ?? req.signal);
      return deps.model.generate({ ...req, ...(s ? { signal: s } : {}) });
    },
  };
  const fetch = (async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    guard();
    const s = signal && init?.signal ? AbortSignal.any([signal, init.signal]) : (signal ?? init?.signal ?? undefined);
    return deps.sources.fetch(input, { ...init, ...(s ? { signal: s } : {}) });
  }) as typeof globalThis.fetch;
  return { ...deps, verify, model, sources: { ...deps.sources, fetch }, treatmentWaitCapSeconds: ANSWER_TREATMENT_WAIT_CAP_SECONDS };
}

const SHORT_FORMS = new Set<FoundCitationRaw["type"]>(["short_case", "id", "supra"]);
const reporterKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The case a citation names, as "volume|reporter|page": a short form, Id. or supra takes its full citation's.
 * Null when it names no case or the chain breaks: such a citation is always checked on its own.
 */
function caseKeyOf(raw: FoundCitationRaw, byId: Map<string, FoundCitationRaw>): string | null {
  let current = raw;
  const seen = new Set<string>([raw.id]);
  while (SHORT_FORMS.has(current.type)) {
    const next = current.resolvesTo ? byId.get(current.resolvesTo) : undefined;
    if (!next || seen.has(next.id)) return null;
    seen.add(next.id);
    current = next;
  }
  if (current.type !== "case" || !current.volume || !current.reporter || !current.page) return null;
  return `${current.volume}|${reporterKey(current.reporter)}|${current.page}`;
}

/**
 * One case, one result per answer (the 2026-12-08 marks). Each case source's own citation is checked for the
 * point it is cited for. Every other citation of a case already checked in the answer (the bottom line naming
 * the source's case, a point opening with it, the next step repeating it) shares that result instead of being
 * checked against whatever words surround it: its own "proposition" there is a lead-in ("The two cases are"),
 * which no opinion supports, so it read Mismatch beside a Verified source and sent a fragment to the reviewers
 * (and their tie-breaker) once per mention. The first citation of a case with no source of its own is checked;
 * later ones share it. A sharing citation with its own pin cite is still checked, for its pin cite and quote.
 *
 * Returns `own` (each case source's own citation), `sharing` (citation id → the id whose result it shares)
 * and `unchecked`, the sharing citations the run leaves unchecked (`CiteCheckDeps.shouldCheck`): all but those
 * with a pin cite. They stay in the run's text and its finder's result, so every other citation's claim is
 * read exactly as before.
 */
export function planAnswerCitations(
  found: readonly FoundCitationRaw[],
  spans: readonly BriefSpan[],
): { own: Map<string, FoundCitationRaw>; sharing: Map<string, string>; unchecked: Set<string> } {
  const own = new Map<string, FoundCitationRaw>();
  for (const s of spans) {
    const inside = found.filter((r) => r.span.start >= s.citationStart && r.span.start < s.end);
    const raw = inside.find((r) => r.type === "case") ?? inside[0];
    if (raw) own.set(`${s.item}:${s.index}`, raw);
  }
  const byId = new Map(found.map((r) => [r.id, r]));
  const ownIds = new Set([...own.values()].map((r) => r.id));
  const first = new Map<string, string>();
  for (const r of [...own.values(), ...[...found].sort((x, y) => x.span.start - y.span.start)]) {
    const key = caseKeyOf(r, byId);
    if (key !== null && !first.has(key)) first.set(key, r.id);
  }
  const sharing = new Map<string, string>();
  for (const r of found) {
    if (ownIds.has(r.id)) continue;
    const key = caseKeyOf(r, byId);
    const to = key === null ? undefined : first.get(key);
    if (to !== undefined && to !== r.id) sharing.set(r.id, to);
  }
  const unchecked = new Set([...sharing.keys()].filter((id) => byId.get(id)?.pinCite === undefined));
  return { own, sharing, unchecked };
}

/**
 * The result a citation that shares `shared`'s shows: `shared`'s, under its own id and text. One checked for its
 * own pin cite (`own`) keeps its own pin cite and quote results, and its status is decided again from them:
 * where it differs from its case's, the deciding check says what differs. Unfinished, they are Unchecked.
 */
function sharedView(id: string, rawText: string, shared: CitationView, own?: CitationView): CitationView {
  if (!own) return { ...shared, id, rawText };
  const checks = { ...shared.checks, pin_cite: own.checks.pin_cite, quote_fidelity: own.checks.quote_fidelity };
  const results: CheckResult[] = CHECK_KINDS.flatMap((kind) => {
    const c = checks[kind];
    return c ? [{ kind, outcome: c.outcome, reason: c.reason, performedBy: "code" as const }] : [];
  });
  return { ...shared, id, rawText, checks, badge: decideBadge(results).badge };
}

/**
 * Runs every citation and quotation in an answer through Verify, and emits:
 * - one `source` per case source and per document quote, in answer order (why, then missing). A case source's
 *   citation is the one found at its own citation's position, never one named in its point. One that
 *   couldn't be read (the finder found nothing there, or the finder failed) is Unchecked.
 * - one `mention` per other citation found anywhere in the answer's text (bottom line, next step, a point's
 *   or flag's wording, a second citation inside a source's citation), in text order, each with its result. A
 *   case is checked once per answer: a mention of a case a source cites shows that source's result, and a later
 *   mention of a case with no source shows its first mention's (`planAnswerCitations`).
 * Facts, checks, help and no source emit nothing. Nothing is removed: a case that fails keeps its row with its
 * failing status. Once `signal` is aborted, nothing more is checked or emitted. Once `deadline` is reached (the
 * turn's check budget), checking stops and everything is emitted with what was finished: an unfinished
 * citation is Unchecked, an unfinished quotation couldn't be checked (null).
 *
 * The whole answer goes through `runCiteCheck` in process, the same pipeline as a cite check; its events are
 * reduced with core's run view.
 */
export async function checkAnswer(
  a: Answer,
  ctx: ConversationContext,
  deps: CiteCheckDeps,
  emit: (e: CheckEvent) => void,
  signal?: AbortSignal,
  deadline?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  const stop = anyOf(signal, deadline);
  // Document quotations are checked alongside the cases (each its own verify request), up to
  // QUOTE_CHECKS_AT_ONCE at a time; each is still emitted in answer order below.
  const quoteChecks = new Map<string, Promise<QuoteResult | null>>();
  const limit = limiter(QUOTE_CHECKS_AT_ONCE);
  for (const { item, index, source } of items(a)) {
    if (source.kind === "document") quoteChecks.set(`${item}:${index}`, limit(() => checkQuote(source.quote, ctx, deps.verify, stop)));
  }
  const brief = answerAsBrief(a);
  const raws: FoundCitationRaw[] = [];
  let byId = new Map<string, CitationView>();
  const extracted = { ok: false };

  if (brief.text) {
    const events = await runWithin(
      { runId: ANSWER_RUN_ID, documentName: ANSWER_DOCUMENT_NAME, text: brief.text },
      {
        ...guardedDeps(deps, raws, stop, extracted),
        // Read once the finder has run (the run asks only after it): `raws` is then the finder's result.
        shouldCheck: (() => {
          let unchecked: Set<string> | undefined;
          return (c: { id: string }) => !(unchecked ??= planAnswerCitations(raws, brief.spans).unchecked).has(c.id);
        })(),
      },
      deadline,
    );
    byId = new Map(reduceRun(events).citations.map((c) => [c.id, c]));
  }
  if (signal?.aborted) return;

  // Every citation leaves with a status: one the run never reached, or whose check ended early, is Unchecked.
  const viewOf = (raw: FoundCitationRaw): CitationView => {
    const view = byId.get(raw.id);
    if (!view) return uncheckedView(raw.id, raw.fullText || raw.rawText);
    return view.badge === undefined ? uncheckedView(view.id, view.rawText, UNFINISHED_CITATION_COPY) : view;
  };
  const { own, sharing, unchecked } = planAnswerCitations(raws, brief.spans);
  const rawById = new Map(raws.map((r) => [r.id, r]));
  /** A citation's view, or, for one that shares another's result, that result (`planAnswerCitations`). */
  const shownOf = (raw: FoundCitationRaw): CitationView => {
    const to = sharing.get(raw.id);
    const shared = to === undefined ? undefined : rawById.get(to);
    if (!shared) return viewOf(raw);
    return sharedView(raw.id, raw.fullText || raw.rawText, viewOf(shared), unchecked.has(raw.id) ? undefined : viewOf(raw));
  };
  const ownIds = new Set([...own.values()].map((r) => r.id));

  for (const { item, index, source } of items(a)) {
    if (signal?.aborted) return;
    if (source.kind === "case") {
      const raw = own.get(`${item}:${index}`);
      const citation = raw ? viewOf(raw) : uncheckedView(`unread-${item}-${index}`, source.citation);
      emit({ type: "source", item, index, citation, quote: null });
    } else if (source.kind === "document") {
      const quote = await quoteChecks.get(`${item}:${index}`)!;
      if (signal?.aborted) return;
      emit({ type: "source", item, index, citation: null, quote });
    }
  }

  for (const raw of [...raws].sort((x, y) => x.span.start - y.span.start)) {
    if (ownIds.has(raw.id)) continue;
    const text = raw.fullText || raw.rawText;
    const field = brief.fields.find((f) => raw.span.start >= f.start && raw.span.start < f.end);
    if (field) {
      emit({ type: "mention", field: field.field, index: field.index, text, citation: shownOf(raw) });
      continue;
    }
    // Outside every field (between paragraphs): never dropped. Unchecked, against the field before it.
    const nearest = [...brief.fields].reverse().find((f) => f.start <= raw.span.start) ?? brief.fields[0];
    if (nearest) {
      emit({ type: "mention", field: nearest.field, index: nearest.index, text, citation: uncheckedView(raw.id, text) });
    }
  }
  if (brief.text && !extracted.ok) emit({ type: "text_unchecked" });
}

/**
 * The citations the finder (the verify service) reads in a general answer's text, in text order; null when it
 * failed or the check was stopped. Kept for `checkGeneralText`, so the text is read once.
 */
export async function findTextCitations(text: string, verify: VerifyClient, signal?: AbortSignal): Promise<FoundCitationRaw[] | null> {
  if (!text.trim()) return [];
  if (signal?.aborted) return null;
  try {
    const found = await verify.extract(text);
    return signal?.aborted ? null : [...found].sort((x, y) => x.span.start - y.span.start);
  } catch {
    return null;
  }
}

/**
 * Runs every citation in a general answer's text through the same in-process cite check as `checkAnswer`,
 * and emits one `mention` (field `text`, index null) per citation, in text order, each with its status (a
 * citation the run never reached, or whose check ended early, is Unchecked). `found` is what
 * `findTextCitations` read; null (the finder failed) emits `text_unchecked`. Nothing is removed. Once `signal`
 * is aborted, nothing more is checked or emitted; once `deadline` is reached, what was finished is emitted and
 * the rest is Unchecked.
 */
export async function checkGeneralText(
  text: string,
  found: FoundCitationRaw[] | null,
  deps: CiteCheckDeps,
  emit: (e: CheckEvent) => void,
  signal?: AbortSignal,
  deadline?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  if (found === null) {
    emit({ type: "text_unchecked" });
    return;
  }
  if (found.length === 0) return;
  // The finder already read this text: the run is handed its result instead of reading it again.
  const verify: VerifyClient = { ...deps.verify, extract: async (t) => (t === text ? found : deps.verify.extract(t)) };
  // One case, one result: a later mention of a case shares its first's (`planAnswerCitations`).
  const { sharing, unchecked } = planAnswerCitations(found, []);
  const events = await runWithin(
    { runId: ANSWER_RUN_ID, documentName: ANSWER_DOCUMENT_NAME, text },
    { ...guardedDeps({ ...deps, verify }, [], anyOf(signal, deadline), { ok: true }), shouldCheck: (c) => !unchecked.has(c.id) },
    deadline,
  );
  if (signal?.aborted) return;
  const byId = new Map(reduceRun(events).citations.map((c) => [c.id, c]));
  const viewOf = (raw: FoundCitationRaw): CitationView => {
    const view = byId.get(raw.id);
    const shown = raw.fullText || raw.rawText;
    return !view ? uncheckedView(raw.id, shown) : view.badge === undefined ? uncheckedView(view.id, view.rawText, UNFINISHED_CITATION_COPY) : view;
  };
  const rawById = new Map(found.map((r) => [r.id, r]));
  for (const raw of found) {
    const shown = raw.fullText || raw.rawText;
    const shared = rawById.get(sharing.get(raw.id) ?? "");
    const citation = shared ? sharedView(raw.id, shown, viewOf(shared), unchecked.has(raw.id) ? undefined : viewOf(raw)) : viewOf(raw);
    emit({ type: "mention", field: "text", index: null, text: shown, citation });
  }
}
