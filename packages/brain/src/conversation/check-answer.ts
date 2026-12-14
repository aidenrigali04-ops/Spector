import {
  CHECK_KINDS,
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
import type { FoundCitation, FoundCitationRaw, VerifyClient } from "../citecheck/types";
import { BrainError, type StructuredModel } from "../providers/types";
import type { ConversationContext } from "./contracts";
import { checkRecordSupport } from "./record-support";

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
/** A model whose calls don't start after `signal` aborts, and are cancelled when it does. */
function stopAware(inner: StructuredModel, signal: AbortSignal | undefined): StructuredModel {
  return {
    async generate(req) {
      if (signal?.aborted) throw abortError();
      const s = signal && req.signal ? AbortSignal.any([signal, req.signal]) : (signal ?? req.signal);
      return inner.generate({ ...req, ...(s ? { signal: s } : {}) });
    },
  };
}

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
  const model = stopAware(deps.model, signal);
  const fetch = (async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    guard();
    const s = signal && init?.signal ? AbortSignal.any([signal, init.signal]) : (signal ?? init?.signal ?? undefined);
    return deps.sources.fetch(input, { ...init, ...(s ? { signal: s } : {}) });
  }) as typeof globalThis.fetch;
  return { ...deps, verify, model, sources: { ...deps.sources, fetch }, treatmentWaitCapSeconds: ANSWER_TREATMENT_WAIT_CAP_SECONDS };
}

/** Each case source's own citation, by "item:index": the citation found from its own citation's position on. */
function ownCitations(found: readonly FoundCitationRaw[], spans: readonly BriefSpan[]): Map<string, FoundCitationRaw> {
  const own = new Map<string, FoundCitationRaw>();
  for (const s of spans) {
    const inside = found.filter((r) => r.span.start >= s.citationStart && r.span.start < s.end);
    const raw = inside.find((r) => r.type === "case") ?? inside[0];
    if (raw) own.set(`${s.item}:${s.index}`, raw);
  }
  return own;
}

/** The words a bare lead-in to a list of cases is made of ("The two cases are", "The leading case is", "See"). */
const LEAD_IN_WORDS = new Set([
  "the", "a", "an", "these", "those", "this", "two", "three", "four", "both", "key", "leading", "main", "relevant",
  "controlling", "governing", "cases", "case", "decisions", "decision", "authorities", "authority", "opinions",
  "opinion", "are", "is", "were", "was", "include", "includes", "including", "see", "also", "e", "g", "and", "here",
  "on", "point", "issue", "question",
]);

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Whether `part` appears in `whole` in order (other words may come between: citations are blanked out). */
function inOrder(part: string[], whole: string[]): boolean {
  let i = 0;
  for (const w of whole) if (i < part.length && w === part[i]) i++;
  return part.length > 0 && i === part.length;
}

/** Whether text is only a lead-in naming no point (or nothing at all): every word is one of `LEAD_IN_WORDS`. */
const isLeadIn = (text: string): boolean => words(text).every((w) => LEAD_IN_WORDS.has(w));

/** Why a mention that only names its case has no support result: neutral (Unchecked), never green or Mismatch. */
export const NO_CLAIM_COPY = "No claim to check: this mention only names the case";

const NO_CLAIM: CheckResult = { kind: "proposition_support", outcome: "out_of_coverage", performedBy: "code", reason: NO_CLAIM_COPY };

/** A full stop that ends no sentence: an abbreviation in a case name or a signal ("v.", "Corp.", "e.g."). */
const ABBREVIATION = /(?:^|[^A-Za-z])(?:v|vs|U\.S|e\.g|i\.e|cf|No|Nos|Inc|Corp|Co|Ltd|Jr|Sr|St|Mr|Ms|Mrs|Dr|Id|al|Cir|App|Ct|Supp|Fed|Ed|Dist)$/;

/**
 * How one mention's support is settled (round 3 of the review: no sharing; when unsure, review). Its own words,
 * inside its own field and sentence, with every other citation left out:
 * - words after it (up to the next citation or the sentence's end): reviewed for "<lead-in> <case> <those
 *   words>" ("The two cases are Twombly, which held that ..."; "Twombly eliminated ...").
 * - none after it, a claim before it: reviewed for the claim the finder read, as a cite check does (or for
 *   "<words before> <case>" when the finder's claim came from another field).
 * - none after it and only a lead-in (or nothing) before it: the finder's claim, if it is this field's own
 *   (a citation sentence after its claim); otherwise no claim to check (`NO_CLAIM`).
 */
function mentionPlan(
  c: FoundCitation,
  text: string,
  field: { start: number; end: number },
  others: readonly { start: number; end: number }[],
): { proposition: string } | { result: CheckResult } | undefined {
  // Every other citation in the field (the finder may have widened this one's span to take in its name).
  const inField = others.filter(
    (o) => o.start >= field.start && o.start < field.end && !(o.start < c.fullSpan.end && o.end > c.fullSpan.start),
  );
  // The field with every other citation blanked out, so a period inside one never ends a sentence.
  let blanked = text.slice(field.start, field.end);
  for (const o of inField) {
    const from = o.start - field.start;
    const to = Math.min(o.end, field.end) - field.start;
    blanked = blanked.slice(0, from) + " ".repeat(Math.max(0, to - from)) + blanked.slice(to);
  }
  const start = c.fullSpan.start - field.start;
  const end = Math.min(c.fullSpan.end, field.end) - field.start;
  const endsSentence = (i: number) => /[.!?]/.test(blanked[i] ?? "") && /^(?:\s|$)/.test(blanked.slice(i + 1, i + 2)) && !ABBREVIATION.test(blanked.slice(0, i));

  let sentenceStart = 0;
  for (let i = 0; i < start; i++) if (endsSentence(i)) sentenceStart = i + 1;
  const firstCite = Math.min(start, ...inField.map((o) => o.start - field.start).filter((o) => o >= sentenceStart && o < start));
  const lead = blanked.slice(sentenceStart, firstCite).trim();

  let afterEnd = blanked.length;
  for (const o of inField) if (o.start - field.start >= end) afterEnd = Math.min(afterEnd, o.start - field.start);
  for (let i = end; i < afterEnd; i++) {
    if (endsSentence(i)) {
      afterEnd = i;
      break;
    }
  }
  const after = blanked.slice(end, afterEnd).replace(/[\s,;:]*(?:\b(?:and|or|but)\b)?[\s,;:]*$/i, "");
  const name = c.caseName ?? c.fullText;

  if (/[a-z]{2,}/i.test(after)) return { proposition: `${lead ? `${lead} ` : ""}${name}${after}`.trim() };
  const read = c.proposition?.trim();
  const readHere = read !== undefined && read !== "" && inOrder(words(read), words(blanked.slice(0, start)));
  if (!isLeadIn(lead)) return readHere ? undefined : { proposition: `${lead} ${name}` };
  return readHere && !isLeadIn(read!) ? undefined : { result: NO_CLAIM };
}

/**
 * The answer's `supportPlan`: each case source's own citation is reviewed for the claim the finder read (its
 * point); every other citation by `mentionPlan`. Kept per citation (asked more than once), with the claim a
 * mention was reviewed for in `claims`, or null when it had none.
 */
function answerSupportPlan(
  text: string,
  fields: readonly { start: number; end: number }[],
  ownIds: () => ReadonlySet<string>,
  spans: () => readonly { start: number; end: number }[],
  claims: Map<string, string | null>,
): NonNullable<CiteCheckDeps["supportPlan"]> {
  const plans = new Map<string, ReturnType<typeof mentionPlan>>();
  return (c) => {
    if (plans.has(c.id)) return plans.get(c.id);
    const field = fields.find((f) => c.span.start >= f.start && c.span.start < f.end);
    const plan = ownIds().has(c.id) || !field ? undefined : mentionPlan(c, text, field, spans());
    plans.set(c.id, plan);
    if (plan && "proposition" in plan) claims.set(c.id, plan.proposition);
    else if (plan) claims.set(c.id, null);
    return plan;
  };
}

/** A mention's view, saying the claim it was reviewed for (or none, when it had none). */
function withClaim(view: CitationView, claim: string | null | undefined): CitationView {
  if (claim === undefined) return view;
  const { proposition: _read, ...rest } = view;
  return claim === null ? rest : { ...rest, proposition: claim };
}

/**
 * Runs every citation and quotation in an answer through Verify, and emits:
 * - one `source` per case source and per document quote, in answer order (why, then missing). A case source's
 *   citation is the one found at its own citation's position, never one named in its point. One that
 *   couldn't be read (the finder found nothing there, or the finder failed) is Unchecked.
 * - one `mention` per other citation found anywhere in the answer's text (bottom line, next step, a point's
 *   or flag's wording, a second citation inside a source's citation), in text order, each with its own result:
 *   its support reviewed for the claim its own words make, or, when it only names the case, no claim to check
 *   (`mentionPlan`). No citation ever shows another's result.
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
  // Record quotes that grounding placed on their page: each gets a support review, alongside the rest.
  const supportChecks = new Map<string, Promise<CheckResult | null>>();
  const pages = new Map((ctx.records ?? []).map((r) => [r.ref, r.text]));
  // A stop or the deadline cancels a running review and keeps a second one from starting.
  const supportModel = stopAware(deps.model, stop);
  for (const { item, index, text, source } of items(a)) {
    if (source.kind === "document") quoteChecks.set(`${item}:${index}`, limit(() => checkQuote(source.quote, ctx, deps.verify, stop)));
    if (source.kind === "record" && source.span) {
      const span = source.span;
      const input = { claimId: `${item}-${index}`, statement: text, quote: source.quote, span, page: pages.get(source.recordRef) ?? source.quote };
      supportChecks.set(
        `${item}:${index}`,
        limit(() => (stop?.aborted ? Promise.resolve(null) : checkRecordSupport(input, supportModel))).catch((err: unknown) => {
          // A spend stop, a stop by the member or the deadline: the point is left without a review, as any unfinished
          // check. Never rethrown: the turn may have ended without waiting for this promise.
          if (!(err instanceof BrainError) && !stop?.aborted) console.error("Record support review failed", err);
          return null;
        }),
      );
    }
  }
  const brief = answerAsBrief(a);
  const raws: FoundCitationRaw[] = [];
  let byId = new Map<string, CitationView>();
  const extracted = { ok: false };
  /** The claim each mention was reviewed for, or null when it had none (`mentionPlan`). */
  const claims = new Map<string, string | null>();
  // Read once the finder has run (the run asks only after it): `raws` is then the finder's result.
  let ownRead: Set<string> | undefined;
  const supportPlan = answerSupportPlan(
    brief.text,
    brief.fields,
    () => (ownRead ??= new Set([...ownCitations(raws, brief.spans).values()].map((r) => r.id))),
    () => raws.map((r) => r.fullSpan),
    claims,
  );

  if (brief.text) {
    const events = await runWithin(
      { runId: ANSWER_RUN_ID, documentName: ANSWER_DOCUMENT_NAME, text: brief.text },
      { ...guardedDeps(deps, raws, stop, extracted), supportPlan },
      deadline,
    );
    byId = new Map(reduceRun(events).citations.map((c) => [c.id, c]));
  }
  if (signal?.aborted) return;

  // Every citation leaves with a status: one the run never reached, or whose check ended early, is Unchecked.
  const viewOf = (raw: FoundCitationRaw): CitationView => {
    const view = byId.get(raw.id);
    if (!view) return uncheckedView(raw.id, raw.fullText || raw.rawText);
    return view.badge === undefined ? uncheckedView(view.id, view.rawText, UNFINISHED_CITATION_COPY) : withClaim(view, claims.get(raw.id));
  };
  const own = ownCitations(raws, brief.spans);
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
    } else if (source.kind === "record" && source.span) {
      // Past the deadline (or a stop) a review still running is left unfinished: support is null, shown as Unchecked.
      const support = await untilStopped(supportChecks.get(`${item}:${index}`)!, stop);
      if (signal?.aborted) return;
      emit({ type: "source", item, index, citation: null, quote: null, support });
    }
  }

  for (const raw of [...raws].sort((x, y) => x.span.start - y.span.start)) {
    if (ownIds.has(raw.id)) continue;
    const text = raw.fullText || raw.rawText;
    const field = brief.fields.find((f) => raw.span.start >= f.start && raw.span.start < f.end);
    if (field) {
      emit({ type: "mention", field: field.field, index: field.index, text, citation: viewOf(raw) });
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

/** The promise's value, or null as soon as `stop` aborts. */
function untilStopped<T>(p: Promise<T | null>, stop: AbortSignal | undefined): Promise<T | null> {
  if (!stop) return p;
  if (stop.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const onStop = () => resolve(null);
    stop.addEventListener("abort", onStop, { once: true });
    p.then(
      (v) => (stop.removeEventListener("abort", onStop), resolve(v)),
      (e: unknown) => (stop.removeEventListener("abort", onStop), reject(e)),
    );
  });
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
  const claims = new Map<string, string | null>();
  const supportPlan = answerSupportPlan(text, [{ start: 0, end: text.length }], () => new Set(), () => found.map((r) => r.fullSpan), claims);
  const events = await runWithin(
    { runId: ANSWER_RUN_ID, documentName: ANSWER_DOCUMENT_NAME, text },
    { ...guardedDeps({ ...deps, verify }, [], anyOf(signal, deadline), { ok: true }), supportPlan },
    deadline,
  );
  if (signal?.aborted) return;
  const byId = new Map(reduceRun(events).citations.map((c) => [c.id, c]));
  for (const raw of found) {
    const view = byId.get(raw.id);
    const shown = raw.fullText || raw.rawText;
    const citation = !view
      ? uncheckedView(raw.id, shown)
      : view.badge === undefined
        ? uncheckedView(view.id, view.rawText, UNFINISHED_CITATION_COPY)
        : withClaim(view, claims.get(raw.id));
    emit({ type: "mention", field: "text", index: null, text: shown, citation });
  }
}
