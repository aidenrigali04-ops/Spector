import {
  ASK_DOCUMENT_COPY,
  ASK_JURISDICTION_COPY,
  DOCUMENT_GONE_COPY,
  DOCUMENT_QUOTES_UNCHECKED_COPY,
  dropEchoedLabel,
  normalizeAnswer,
  OUT_OF_SCOPE_COPY,
  OUT_OF_SCOPE_SUGGESTIONS,
  recallAmbiguousCopy,
  recallNoneCopy,
  SEARCH_MISSED_MARK,
  SUGGESTION_MAX_CHARS,
  type Answer,
  type ChatAnswer,
  type ChatEvent,
  type ChatFocus,
  type FactProposal,
  type GeneralAnswer,
  type RecallRequest,
  type RecallResult,
  type RecallSource,
  type RunMode,
  type SpectorModelId,
  type SourceRef,
} from "@spector/core";
import type { CiteCheckDeps } from "../citecheck/pipeline";
import { holdIdentityLeaks, scrubIdentityLeaks } from "../identity";
import { profileForMode } from "../profiles";
import { BrainError, publicErrorMessage, type StructuredModel, type TextModel } from "../providers/types";
import { answerAsBrief, checkAnswer, checkGeneralText, findTextCitations, type CheckEvent } from "./check-answer";
import { composeAnswer } from "./compose";
import { fieldReader } from "./draft";
import type { ConversationContext } from "./contracts";
import { generalRequest, holdQuotes, quoteSources } from "./general";
import { enforceGrounding } from "./grounding";
import { proposeFacts } from "./propose-facts";
import { readAuthorities } from "./authorities";
import { findDockets } from "./dockets";
import { findStatutes } from "./statutes";
import { isBetter, problemsIn } from "./repair";
import { findCases, markUnfound, researchNotes } from "./research";
import { routeMessage } from "./route";
import { refersBack } from "./route-guards";
import { checkSuggestions, guardSuggestions, suggestNext, type SuggestSituation } from "./suggest";
import { answerTreatmentQuestion, treatmentQuestion } from "./treatment-question";
import { writingOf } from "./writing";

export interface TurnInput {
  text: string;
  slash: "cite-check" | "remember" | null;
  mode: RunMode;
  ctx: ConversationContext;
  messageId: string;
  /** The member kept the chat's stored document, but its file is gone: it is asked for again, no model call. */
  documentGone?: boolean;
  /** Chats the member picked with @ (chat recall), at most RECALL_PICK_MAX: used as given, with no search. */
  recallPick?: string[];
  /** What the member chose this turn to be (Research or Strategy); none for a plain question. */
  focus?: ChatFocus | null;
}

/**
 * The turn's context with the member's choice on it. A research jurisdiction takes the place of the matter's or the
 * member's default for this turn, so the router doesn't ask for one and the answer treats that law as binding.
 */
function withFocus(ctx: ConversationContext, focus: ChatFocus | null | undefined): ConversationContext {
  if (!focus) return ctx;
  return { ...ctx, focus, ...(focus.kind === "research" && focus.jurisdiction ? { jurisdiction: focus.jurisdiction } : {}) };
}

/** The most chats a turn may pick with @. */
export const RECALL_PICK_MAX = 3;

/** What a conversation runs on: structured calls, and free text for general answers (`chatModelFromEnv`). */
export type ConversationModel = StructuredModel & Partial<TextModel>;

export interface ConverseDeps {
  /** The conversation's model: `chatModelFromEnv`. Without `generateText`, a general question ends in an error. */
  model: ConversationModel;
  /** The cite check's dependencies, for checking the answer's cases and quotations. */
  check: CiteCheckDeps;
  /** Aborted when the reader goes away (the request's signal): the answer's checks stop. */
  signal?: AbortSignal;
  /** Milliseconds from the turn's start after which the answer's checks end (CHECK_BUDGET_MS by default). */
  checkBudgetMs?: number;
  /** Milliseconds after an answer is complete that its next prompts may take (SUGGEST_TIMEOUT_MS by default). */
  suggestTimeoutMs?: number;
  /**
   * Finds earlier work the member referred to (chat recall), through their own access (`findRecall` in
   * `@spector/db`). Without it no turn recalls anything.
   */
  recall?: (req: RecallRequest) => Promise<RecallResult>;
}

/** The longest "about" the no-match copy repeats; a longer one (the whole message) is said as "that". */
const RECALL_ABOUT_WORDS = 8;

/** A next prompt that picks one of two tied chats: it names the chat, and "the other chat" sends it to recall again. */
function pickPrompt(s: RecallSource): string {
  const room = SUGGESTION_MAX_CHARS - 'Use "" from the other chat'.length;
  const title = s.title.length > room ? `${s.title.slice(0, room - 1).trimEnd()}…` : s.title;
  return `Use "${title}" from the other chat`;
}

/** What the no-match copy says was looked for: the few words referred to, else "that". */
function lookedFor(about: string): string {
  const words = about.trim().split(/\s+/).filter(Boolean);
  return words.length === 0 || words.length > RECALL_ABOUT_WORDS ? "that" : words.join(" ");
}

/**
 * How long after a turn starts its answer's checks may run: then they end, and what isn't finished is shown
 * Unchecked before `final`. The chat route's limit is 300 s (maxDuration); this leaves a minute for the rest of
 * the turn (saving it), so a turn always ends with a status for every citation, never cut off mid-check.
 */
export const CHECK_BUDGET_MS = 240_000;

/**
 * How long the next-prompt call may run once its answer is complete: then it is stopped (logged `stopped`) and
 * only the prompts the checks call for are offered. Optional, so it never holds a turn's end for long.
 */
export const SUGGEST_TIMEOUT_MS = 8_000;

const outOfScopeAnswer = (): Answer => ({
  bottomLine: OUT_OF_SCOPE_COPY,
  why: [],
  missing: [],
  nextStep: "",
  notInRecord: false,
});

/**
 * Work started now whose pushed items are read later: `drain` yields what `start` pushed (what arrived before it
 * was called first, then the rest as it arrives), then returns what `start` resolved to, or rethrows what it threw.
 * Draining stops (without an error, returning undefined) as soon as `signal` is aborted. Undrained, its items are
 * held and its outcome kept, never an unhandled rejection.
 */
interface Spool<T, R> {
  drain(): AsyncGenerator<T, R | undefined>;
  /** Settles once `start` has, whichever way (never rejects). */
  readonly settled: Promise<void>;
}

function spool<T, R>(start: (push: (item: T) => void) => Promise<R>, signal: AbortSignal): Spool<T, R> {
  const queue: T[] = [];
  let wake: (() => void) | null = null;
  let outcome: { value: R } | { error: unknown } | null = null;
  const signalWake = () => {
    wake?.();
    wake = null;
  };
  signal.addEventListener("abort", signalWake, { once: true });
  const settled = start((item) => {
    queue.push(item);
    signalWake();
  }).then(
    (value) => {
      outcome = { value };
      signalWake();
    },
    (error: unknown) => {
      outcome = { error };
      signalWake();
    },
  );
  return {
    settled,
    async *drain() {
      for (;;) {
        if (signal.aborted) return undefined;
        const next = queue.shift();
        if (next !== undefined) {
          yield next;
          continue;
        }
        if (outcome) break;
        await new Promise<void>((resolve) => (wake = resolve));
      }
      const done = outcome as { value: R } | { error: unknown };
      if ("error" in done) throw done.error;
      return done.value;
    },
  };
}

/** Yields what `start` pushes as it arrives, then returns what it resolved to (`spool`, drained at once). */
function pushed<T, R>(start: (push: (item: T) => void) => Promise<R>, signal: AbortSignal): AsyncGenerator<T, R | undefined> {
  return spool(start, signal).drain();
}

/** The events `checkAnswer` emits as they arrive (see `pushed`); `checkAnswer` stops checking once `signal` is aborted. */
function streamChecks(
  answer: Answer,
  ctx: ConversationContext,
  deps: CiteCheckDeps,
  signal: AbortSignal,
  deadline: AbortSignal,
): AsyncGenerator<CheckEvent, unknown> {
  return pushed<CheckEvent, void>((emit) => checkAnswer(answer, ctx, deps, emit, signal, deadline), signal);
}

/** Yields `checks`' events as they arrive, keeping each in `into` (for `offerSuggestions`). */
async function* keeping(checks: AsyncGenerator<CheckEvent, unknown>, into: CheckEvent[]): AsyncGenerator<CheckEvent> {
  for await (const e of checks) {
    into.push(e);
    yield e;
  }
}

/**
 * Starts the next-prompt suggestions for an answer as soon as it is complete, alongside its checks (`suggestNext`).
 * The call is sent the turn's signal and stopped after `timeoutMs`: Stop or a reader who leaves stops paying, and a
 * slow call suggests nothing. A failure suggests nothing, never an error.
 */
function startSuggesting(
  question: string,
  answer: ChatAnswer,
  situation: SuggestSituation,
  ctx: ConversationContext,
  model: StructuredModel,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<string[]> {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  return suggestNext({ question, answer, situation, documents: ctx.documents.map((d) => d.name) }, model, bounded).catch((): string[] => []);
}

/** Yields each settled event as it arrives (null: nothing), in whatever order they settle; stops once `signal` is aborted. */
async function* asTheyArrive(parts: readonly Promise<ChatEvent | null>[], signal: AbortSignal): AsyncGenerator<ChatEvent> {
  const pending = new Map(parts.map((p, i) => [i, p.then((e) => ({ i, e }))]));
  while (pending.size > 0) {
    const { i, e } = await Promise.race(pending.values());
    pending.delete(i);
    if (signal.aborted) return;
    if (e) yield e;
  }
}

/**
 * The `suggestions` event after `final`: what the answer's checks call for first (`checkSuggestions`), then the
 * model's, held by `guardSuggestions`. Nothing to suggest: null (no event).
 */
async function offerSuggestions(question: string, checks: readonly CheckEvent[], suggesting: Promise<string[]>): Promise<ChatEvent | null> {
  const suggestions = guardSuggestions([...checkSuggestions(checks), ...(await suggesting)], question);
  return suggestions.length > 0 ? { type: "suggestions", suggestions } : null;
}

/** The answer's text fields with identity leaks scrubbed (`scrubIdentityLeaks`). Sources, quotes included, are never altered. */
function scrubAnswer(a: Answer, self: SpectorModelId): Answer {
  const scrub = (t: string) => scrubIdentityLeaks(t, self);
  return {
    ...a,
    bottomLine: scrub(a.bottomLine),
    why: a.why.map((w) => ({ ...w, point: scrub(w.point) })),
    missing: a.missing.map((m) => ({ ...m, flag: scrub(m.flag) })),
    nextStep: scrub(a.nextStep),
  };
}

type TextDelta = Extract<ChatEvent, { type: "text_delta" }>;
type DraftDelta = Extract<ChatEvent, { type: "answer_draft" }>;

/**
 * Starts writing a general answer: its text as `text_delta` events (a `reset` one when the answer starts again),
 * identity leaks scrubbed as it streams (`holdIdentityLeaks` holds back only a tail that could still become one, so
 * a leak never streams). Nothing reaches the reader until the spool is drained: started before the route is known,
 * an answer the route doesn't call for is never shown (`converse`).
 *
 * An answer written with the full budget that runs out of it (a long draft) is continued once: a second request
 * is sent the text so far and writes the rest, streamed on after it, so the draft completes instead of ending in
 * an error. A second stop at the limit is an error. The early answer is never continued: it is written again with
 * the full budget (`generalTurn`).
 */
function startGeneral(
  text: string,
  ctx: ConversationContext,
  mode: RunMode,
  model: ConversationModel,
  signal: AbortSignal,
  how: { early?: { used: Promise<boolean> }; again?: boolean } = {},
): Spool<TextDelta, string> {
  const self = profileForMode(mode);
  return spool<TextDelta, string>(async (push) => {
    const generateText = model.generateText?.bind(model);
    if (!generateText) throw new BrainError("This conversation has no free-text model", "config");
    const request = generalRequest(text, ctx, mode);
    let reset = how.again === true;
    let hold = holdIdentityLeaks(self);
    // What the model wrote, and what the reader has been shown, since the last restart.
    let written = "";
    let shown = "";
    const show = (part: string) => {
      if (!part) return;
      push(reset ? { type: "text_delta", text: part, reset: true } : { type: "text_delta", text: part });
      shown = reset ? part : shown + part;
      reset = false;
    };
    try {
      const result = await generateText({
        ...request,
        // Started before the route is known: a smaller budget, and logged as discarded if the route doesn't use it.
        ...(how.early
          ? { maxTokens: Math.min(EARLY_GENERAL_MAX_TOKENS, request.maxTokens ?? EARLY_GENERAL_MAX_TOKENS), context: { ...request.context, heldFor: how.early.used } }
          : {}),
        signal,
        onText: (delta) => {
          if (!delta) return;
          written += delta;
          show(hold.push(delta));
        },
        onRestart: () => {
          reset = true;
          written = "";
          hold = holdIdentityLeaks(self);
        },
      });
      show(hold.end());
      return result.text;
    } catch (err) {
      if (how.early || !(err instanceof BrainError && err.code === "truncated") || written.trim() === "" || signal.aborted) throw err;
    }
    // A long draft ran out of the full budget: continued once from where it stops.
    show(hold.end());
    const before = written;
    const beforeShown = shown;
    hold = holdIdentityLeaks(self);
    const rest = await generateText({
      ...generalRequest(text, ctx, mode, before),
      signal,
      onText: (delta) => {
        if (delta) show(hold.push(delta));
      },
      onRestart: () => {
        // The continuation starts again: the reader keeps the text before it.
        hold = holdIdentityLeaks(self);
        reset = true;
        show(beforeShown);
      },
    });
    show(hold.end());
    return before + rest.text;
  }, signal);
}

/** How long a legal answer waits for its own checks before it is given: longer, and it is given with them running. */
export const REVIEW_WAIT_MS = 45_000;
/** An answer is given by this point of its turn, whatever its checks are still waiting for. */
const ANSWER_BY_MS = 230_000;
const reviewWait = (started: number): number => Math.max(0, Math.min(REVIEW_WAIT_MS, ANSWER_BY_MS - (Date.now() - started)));
/** A turn older than this is not written again: what is left of its time goes to the checks. */
export const REPAIR_LATEST_MS = 120_000;
/** How long the rewrite may take. */
export const REPAIR_TIMEOUT_MS = 60_000;

/** A written answer ready to check: its quotations held, unfound cases marked, its citations read. */
interface Finished {
  held: { text: string; quotes: GeneralAnswer["quotes"] };
  citations: Awaited<ReturnType<typeof findTextCitations>>;
}

/** Holds a written answer to what it may quote and cite, in code. Null once the turn is stopped. */
async function finishText(written: string, text: string, ctx: ConversationContext, self: SpectorModelId, check: CiteCheckDeps, signal: AbortSignal): Promise<Finished | null> {
  const held = holdQuotes(dropEchoedLabel(scrubIdentityLeaks(written.trim(), self)), quoteSources(text, ctx));
  let citations = await findTextCitations(held.text, check.verify, signal);
  if (signal.aborted) return null;
  // A Research answer's cases the search did not return are marked, in code, whatever the answer says of them;
  // the marks move the text, so its citations are read again.
  // Nothing is marked when the search could not run: no search missed anything.
  if (ctx.found && ctx.found.status !== "unavailable" && citations) {
    const marked = markUnfound(held.text, citations, ctx.found, SEARCH_MISSED_MARK);
    if (marked.marked > 0) {
      held.text = marked.text;
      citations = await findTextCitations(held.text, check.verify, signal);
      if (signal.aborted) return null;
    }
  }
  return { held, citations };
}

/** An answer's citation checks, started now: read as they come (`spool`), or all together once they end (`done`). */
function runChecks(f: Finished, check: CiteCheckDeps, signal: AbortSignal, deadline: AbortSignal): { spool: Spool<CheckEvent, void>; done: Promise<CheckEvent[]> } {
  const all: CheckEvent[] = [];
  const s = spool<CheckEvent, void>(
    (push) =>
      checkGeneralText(
        f.held.text,
        f.citations,
        check,
        (e) => {
          all.push(e);
          push(e);
        },
        signal,
        deadline,
      ),
    signal,
  );
  return { spool: s, done: s.settled.then(() => all) };
}

/** What the work gives, or null once it has taken longer than `ms`. */
function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)))]).finally(() => clearTimeout(timer));
}

/**
 * A general answer (`startGeneral`, already started): its streamed text, then, once complete, its quotations held
 * to the member's own words, and to the documents a text was written from (`holdQuotes`), its citations found, the
 * `answer` (what it was made of set in code, whatever the model wrote), one `mention` per citation with its status, and
 * `final`. No facts are proposed after it.
 */
async function* generalTurn(
  text: string,
  ctx: ConversationContext,
  mode: RunMode,
  messageId: string,
  writing: Spool<TextDelta, string>,
  check: CiteCheckDeps,
  model: ConversationModel,
  signal: AbortSignal,
  deadline: AbortSignal,
  suggestTimeoutMs: number,
  again: (() => Spool<TextDelta, string>) | null = null,
  started: number = Date.now(),
): AsyncGenerator<ChatEvent> {
  const self = profileForMode(mode);
  let written: string | undefined;
  try {
    written = yield* writing.drain();
  } catch (err) {
    // The early answer ran out of its smaller budget: written again with the full one, from the start.
    if (!again || !(err instanceof BrainError && err.code === "truncated")) throw err;
    written = yield* again().drain();
  }
  if (signal.aborted || written === undefined) return;
  const from = writingOf(text, ctx)?.from;
  const finish = (raw: string) => finishText(raw, text, ctx, self, check, signal);
  let done = await finish(written);
  if (!done) return;
  // A legal answer's checks run before it is given as final: what they find wrong is put right once, and the answer is
  // replaced only by one with less wrong. An answer whose checks are slow is given as it is, its checks still running.
  let running = runChecks(done, check, signal, deadline);
  const found = ctx.found;
  if (found?.status === "found" && found.read && !from) {
    const first = await within(running.done, reviewWait(started));
    if (signal.aborted) return;
    const problems = first ? problemsIn(done.held.text, done.held.quotes, first, found) : [];
    if (problems.length > 0 && Date.now() - started < REPAIR_LATEST_MS && model.generateText) {
      const fix = { draft: done.held.text, problems: problems.map((p) => p.say) };
      const redo = await model.generateText({ ...generalRequest(text, ctx, mode, undefined, fix), context: { purpose: "chat_general" }, signal: AbortSignal.any([signal, AbortSignal.timeout(REPAIR_TIMEOUT_MS)]) }).catch(() => null);
      if (signal.aborted) return;
      const second = redo?.text.trim() ? await finish(redo.text) : null;
      if (signal.aborted) return;
      if (second) {
        const dropped = new AbortController();
        const rerun = runChecks(second, check, AbortSignal.any([signal, dropped.signal]), deadline);
        const after = await within(rerun.done, reviewWait(started));
        if (signal.aborted) return;
        if (after && isBetter({ text: second.held.text, quotes: second.held.quotes, checks: after }, { text: done.held.text, quotes: done.held.quotes, checks: first! }, found)) {
          done = second;
          running = rerun;
          yield { type: "text_delta", text: second.held.text, reset: true };
        } else dropped.abort();
      }
    }
  }
  const { held, citations } = done;
  const answer: GeneralAnswer = {
    kind: "general",
    text: held.text,
    general: true,
    citations: (citations ?? []).map((c) => c.fullText || c.rawText),
    quotes: held.quotes,
    ...(from ? { writtenFrom: from } : {}),
    ...(ctx.found && ctx.found.status !== "unavailable" ? { searched: { queries: ctx.found.queries, found: ctx.found.cases.length } } : {}),
  };
  yield { type: "answer", messageId, answer };
  const suggesting = startSuggesting(text, answer, from?.length ? "written" : "general", ctx, model, signal, suggestTimeoutMs);
  const checks: CheckEvent[] = [];
  yield* keeping(running.spool.drain(), checks);
  if (signal.aborted) return;
  yield { type: "final", messageId };
  const offered = await offerSuggestions(text, checks, suggesting);
  if (offered && !signal.aborted) yield offered;
}

/** An error's name, its code when it is ours, and the two frames it came from. Never its message. */
function whatFailed(err: unknown): string {
  if (!(err instanceof Error)) return "unknown";
  const frames = (err.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 2).map((l) => l.trim());
  return [err.name, err instanceof BrainError ? err.code : "", ...frames].filter(Boolean).join(" | ");
}

/**
 * Whether a general answer is started alongside the router, before the route is known (`converse`): a Quick
 * question with nothing attached, short, naming no case. Such a message is most often answered in general, so the
 * answer's first words no longer wait for the router. The route still decides: the early answer is shown only
 * when the route is general, and stopped at once when it is out of scope. Never with a document (a question with
 * one is never general, and a text to write would send all of it before anything is decided), never on Thorough (its
 * composer is the costliest), never for a long or cited message (most likely a case-law question).
 */
export const EARLY_GENERAL_MAX_CHARS = 400;

/**
 * The early answer's output budget: room for any general answer, far under the composer's, so an answer the route
 * stops never risks much. One that needs more is written again in full once the route says general.
 */
export const EARLY_GENERAL_MAX_TOKENS = 8_000;
const NAMES_A_CASE = /\bv\.?\s|\d+\s+[A-Z][A-Za-z.\d]*\s+\d+|§/;
export function startsGeneralEarly(
  text: string,
  ctx: ConversationContext,
  mode: RunMode,
  model: ConversationModel,
  recallPick: readonly string[] = [],
): boolean {
  return (
    mode === "quick" &&
    // A Research answer is written from its case search, which runs first.
    ctx.focus?.kind !== "research" &&
    // Earlier work referred to is read first (chat recall): an answer started without it would never use it.
    recallPick.length === 0 &&
    refersBack(text) === null &&
    model.generateText !== undefined &&
    ctx.documents.length === 0 &&
    // Record pages found for the question are answered on the composed path, which cites them.
    (ctx.records?.length ?? 0) === 0 &&
    text.trim().length > 0 &&
    text.length <= EARLY_GENERAL_MAX_CHARS &&
    !NAMES_A_CASE.test(text)
  );
}

/**
 * The fixed-order answer, written with its bottom line shown as it arrives (`answer_draft` events, identity leaks
 * held back as for a general answer); returns the composed answer (not yet grounded).
 */
function composeLive(text: string, ctx: ConversationContext, mode: RunMode, model: ConversationModel, signal: AbortSignal) {
  const self = profileForMode(mode);
  return pushed<DraftDelta, Answer>(async (push) => {
    let reader = fieldReader("bottomLine");
    let hold = holdIdentityLeaks(self);
    let reset = false;
    let ended = false;
    const show = (shown: string) => {
      if (!shown) return;
      push(reset ? { type: "answer_draft", text: shown, reset: true } : { type: "answer_draft", text: shown });
      reset = false;
    };
    return composeAnswer(text, ctx, mode, model, {
      onText: (delta) => {
        if (ended) return;
        show(hold.push(reader.push(delta)));
        if (reader.done) {
          ended = true;
          show(hold.end());
        }
      },
      onRestart: () => {
        reader = fieldReader("bottomLine");
        hold = holdIdentityLeaks(self);
        reset = true;
        ended = false;
      },
    });
  }, signal);
}

const oneSpaced = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
/** Whether two sources are the same place in the member's papers: a quote may be cut shorter or run longer. */
function samePlace(a: SourceRef, b: SourceRef): boolean {
  if (a.kind === "fact" && b.kind === "fact") return a.factId === b.factId;
  if (a.kind === "record" && b.kind === "record" && a.recordRef !== b.recordRef) return false;
  if ((a.kind !== "document" && a.kind !== "record") || (b.kind !== "document" && b.kind !== "record") || a.kind !== b.kind) return false;
  const [x, y] = [oneSpaced(a.quote), oneSpaced(b.quote)];
  return x.includes(y) || y.includes(x);
}
/** Whether a rewrite still holds every point of the draft, reason or missing item, that rests on the member's own papers. */
function keepsOwnPoints(second: Answer, first: Answer): boolean {
  const own = (items: readonly { source: SourceRef }[]) => items.map((i) => i.source).filter((s) => s.kind === "document" || s.kind === "record" || s.kind === "fact");
  return (["why", "missing"] as const).every((part) => {
    const left = own(second[part]);
    return own(first[part]).every((s) => {
      const at = left.findIndex((x) => samePlace(s, x));
      if (at !== -1) left.splice(at, 1);
      return at !== -1;
    });
  });
}

/** An answer in the fixed order with its checks started, each event kept. */
function checksOf(answer: Answer, ctx: ConversationContext, check: CiteCheckDeps, signal: AbortSignal, deadline: AbortSignal): { spool: Spool<CheckEvent, void>; done: Promise<CheckEvent[]> } {
  const all: CheckEvent[] = [];
  const s = spool<CheckEvent, void>((push) => checkAnswer(answer, ctx, check, (e) => { all.push(e); push(e); }, signal, deadline), signal);
  return { spool: s, done: s.settled.then(() => all) };
}

/**
 * An answer in the fixed order that rests on cases read for it, met by its own checks before it is given, as a general
 * legal answer is (`generalTurn`): written again once when they find something wrong, and replaced only by a better
 * one (`isBetter`) that keeps every point resting on the member's papers. Any other answer is given at once, its checks
 * not yet started (`running` null).
 */
async function challenged(
  first: Answer,
  finish: (written: Answer) => Answer,
  text: string,
  ctx: ConversationContext,
  mode: RunMode,
  model: ConversationModel,
  check: CiteCheckDeps,
  signal: AbortSignal,
  deadline: AbortSignal,
  started: number,
): Promise<{ answer: Answer; running: ReturnType<typeof checksOf> | null }> {
  const found = ctx.found;
  if (found?.status !== "found" || !found.read) return { answer: first, running: null };
  const kept = { answer: first, running: checksOf(first, ctx, check, signal, deadline) };
  const checks = await within(kept.running.done, reviewWait(started));
  if (signal.aborted || !checks) return kept;
  const draft = { text: answerAsBrief(first).text, quotes: [], checks };
  const problems = problemsIn(draft.text, [], checks, found);
  if (problems.length === 0 || Date.now() - started >= REPAIR_LATEST_MS) return kept;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(REPAIR_TIMEOUT_MS)]);
  const redo = await composeAnswer(text, ctx, mode, model, null, { fix: { draft: draft.text, problems: problems.map((p) => p.say) }, signal: limit }).catch(() => null);
  if (signal.aborted || !redo) return kept;
  const second = finish(redo);
  if (!keepsOwnPoints(second, first)) return kept;
  const dropped = new AbortController();
  const running = checksOf(second, ctx, check, AbortSignal.any([signal, dropped.signal]), deadline);
  const after = await within(running.done, reviewWait(started));
  if (after && isBetter({ text: answerAsBrief(second).text, quotes: [], checks: after }, draft, found)) return { answer: second, running };
  dropped.abort();
  return kept;
}

/** `model` with `signal` added to every request, free text included (joined with a request's own signal, if it has one). */
function withSignal(model: ConversationModel, signal: AbortSignal): ConversationModel {
  const join = (own?: AbortSignal) => (own ? AbortSignal.any([signal, own]) : signal);
  const generateText = model.generateText?.bind(model);
  return {
    generate: (req) => model.generate({ ...req, signal: join(req.signal) }),
    ...(generateText
      ? { generateText: (req) => generateText({ ...req, signal: join(req.signal) }) }
      : {}),
  };
}

const sameFact = (label: string, value: string) =>
  `${label.trim().toLowerCase()}\u0000${value.trim().toLowerCase()}`;

/** The fact finder's proposals, less any the fact sheet already has (the same label and value, any case). */
async function newFacts(
  text: string,
  ctx: ConversationContext,
  model: StructuredModel,
): Promise<FactProposal[]> {
  const known = new Set(ctx.facts.map((f) => sameFact(f.label, f.value)));
  return (await proposeFacts(text, ctx.documents, model)).filter(
    (p) => !known.has(sameFact(p.label, p.value)),
  );
}

/**
 * One conversation turn, as the events the browser receives.
 *
 * - `/cite-check` → `start_check` (no model call). `/remember` → `final` only (Task C6 stores the memory).
 * - A kept stored document whose file is gone (`documentGone`) → `clarify` asking for it again, `final` (no model call).
 * - A question whether a named or cited case is still good law, overruled or reversed (`treatmentQuestion`) →
 *   `routed` (a case-law question), the answer built in code from the treatment check, one `source` per later
 *   authority as Verify finishes it, `final`. No router or composer call.
 * - Otherwise `routed`, then:
 *   - something missing → `clarify` with the fixed copy, `final`;
 *   - a cite-check request → `start_check`;
 *   - out of scope (a safety refusal) → `answer` with the fixed copy (no composer call), `final`, `suggestions`
 *     with OUT_OF_SCOPE_SUGGESTIONS;
 *   - earlier work referred to (chat recall: `route.recall`, or chats picked with @), with `deps.recall` → found:
 *     `recalled`, then the answer as routed, reading it as `<recalled>`; two chats that match about equally:
 *     `clarify` naming both, `final`, `suggestions` picking each; nothing: `clarify` saying what was looked for,
 *     `final` (a miss in this chat, whose earlier answers are in the history, is answered from the history);
 *   - general → the free-text answer (`generalTurn`): `text_delta`s, `answer`, a `mention` per citation, `final`.
 *     A plain Quick question's general answer is started alongside the router (`startsGeneralEarly`) and shown
 *     only once the route says general. A text the member asked for is written there too, from the documents it came
 *     with (`writingOf`), which `routed` and `answer` name;
 *   - else compose (its bottom line streamed as `answer_draft`s as it is written), `enforceGrounding` (quotes dropped because a stored document's text isn't held add a plain
 *     notice as the first flag), `normalizeAnswer`, identity leaks scrubbed from its text, `answer`, one `source` per case and document
 *     quote as Verify finishes it, one `mention` per other citation in the answer's text, `final`; then, in a
 *     matter chat with a document, `facts` with up to three proposals not already on the fact sheet (none: no
 *     event). The fact finder runs alongside the checks; its proposals are stored nowhere, and a failure is
 *     dropped, not an error.
 * Every answer but a refusal is followed, after `final`, by a `suggestions` event when there are any: next prompts
 * its checks call for (`checkSuggestions`), then one small call's (`suggestNext`, started alongside the checks so
 * `final` never waits for it, stopped with the turn or after SUGGEST_TIMEOUT_MS), held by `guardSuggestions`. A
 * failure suggests nothing. In a matter chat, `suggestions` and `facts` come in whichever order they are ready.
 * Any failure yields `error` with `publicErrorMessage` (never a model name or a raw provider message) and ends
 * the turn. `start_check` also ends it: the caller starts a cite check. When `deps.signal` is aborted, or the
 * reader stops reading (the generator is returned), the checks stop and nothing more is yielded.
 */
export async function* converse(input: TurnInput, deps: ConverseDeps): AsyncGenerator<ChatEvent> {
  const { text, slash, mode, messageId } = input;
  const started = Date.now();
  let ctx = withFocus(input.ctx, input.focus);
  const picked = (input.recallPick ?? []).slice(0, RECALL_PICK_MAX);
  const stop = new AbortController();
  const signal = deps.signal ? AbortSignal.any([deps.signal, stop.signal]) : stop.signal;
  // The router, the composer and the fact finder are sent the turn's signal: a reader who leaves stops paying.
  const model = withSignal(deps.model, signal);
  // The checks' budget runs from the turn's start (CHECK_BUDGET_MS).
  const budget = new AbortController();
  const budgetTimer = setTimeout(() => budget.abort(), deps.checkBudgetMs ?? CHECK_BUDGET_MS);
  const suggestTimeout = deps.suggestTimeoutMs ?? SUGGEST_TIMEOUT_MS;
  const deadline = budget.signal;
  // A general answer started with the router (`startsGeneralEarly`), and what the route decides about it.
  let early: { writing: Spool<TextDelta, string>; discard: () => void; keep: () => void } | null = null;
  try {
    if (slash === "cite-check") {
      yield { type: "start_check" };
      return;
    }
    if (slash === "remember") {
      yield { type: "final", messageId };
      return;
    }

    if (input.documentGone) {
      yield { type: "clarify", question: DOCUMENT_GONE_COPY };
      yield { type: "final", messageId };
      return;
    }

    // "Is Bowers v. Hardwick still good law?": the treatment lookup answers, in code, with no router call.
    const asked = treatmentQuestion(text);
    if (asked) {
      yield { type: "routed", intent: "case_law_question" };
      const check = {
        ...deps.check,
        stopped: () => signal.aborted || (deps.check.stopped?.() ?? false),
      };
      const reply = await answerTreatmentQuestion(asked, text, check);
      if (signal.aborted) return;
      if (reply.kind === "clarify") {
        yield { type: "clarify", question: reply.question };
        yield { type: "final", messageId };
        return;
      }
      const answer = normalizeAnswer(reply.answer);
      yield { type: "answer", messageId, answer };
      const suggesting = startSuggesting(text, answer, "treatment", ctx, model, signal, suggestTimeout);
      const checks: CheckEvent[] = [];
      yield* keeping(streamChecks(answer, ctx, deps.check, signal, deadline), checks);
      if (signal.aborted) return;
      yield { type: "final", messageId };
      const offered = await offerSuggestions(text, checks, suggesting);
      if (offered && !signal.aborted) yield offered;
      return;
    }

    // A plain Quick question's general answer starts with the router, not after it (`startsGeneralEarly`). It is
    // held unread until the route says general; any other route stops it reaching the reader, and out of scope
    // stops it outright. Every way out of this turn stops it too (`stop`, in `finally`). Its log entry waits for
    // the route: one the turn doesn't use is logged as discarded, before the turn ends (`finally`).
    // A docket number written in the message is looked up in our own list first (nothing is asked when none is
    // written), so every answer below, the early one too, has the case's record in front of it.
    const dockets = await findDockets(text, deps.check.sources, signal);
    if (dockets) ctx = { ...ctx, dockets };
    if (startsGeneralEarly(text, ctx, mode, model, picked)) {
      const stopEarly = new AbortController();
      let decide!: (used: boolean) => void;
      const used = new Promise<boolean>((r) => (decide = r));
      const writing = startGeneral(text, ctx, mode, model, AbortSignal.any([signal, stopEarly.signal]), { early: { used } });
      early = { writing, discard: () => (decide(false), stopEarly.abort()), keep: () => decide(true) };
    }
    let route: Awaited<ReturnType<typeof routeMessage>>;
    try {
      route = await routeMessage(text, ctx, model);
    } catch (err) {
      early?.discard();
      throw err;
    }
    // Earlier work to read (chat recall): the early answer, written without it, is never used.
    const recalling = deps.recall !== undefined && (route.recall != null || picked.length > 0);
    // A question about the law waits for its case search, so an answer started without it is never used.
    const keepEarly = route.intent === "general" && !route.missing && !recalling && !route.law;
    if (keepEarly) early?.keep();
    else early?.discard();
    const earlyWriting = keepEarly ? early?.writing : undefined;
    // What a text is about to be written from, said before its first word so it is never shown under another label.
    const from = route.intent === "general" ? (writingOf(text, ctx)?.from ?? []) : [];
    yield { type: "routed", intent: route.intent, ...(from.length > 0 ? { writtenFrom: from } : {}) };

    if (route.missing) {
      yield {
        type: "clarify",
        question: route.missing === "jurisdiction" ? ASK_JURISDICTION_COPY : ASK_DOCUMENT_COPY,
      };
      yield { type: "final", messageId };
      return;
    }
    if (route.intent === "cite_check") {
      yield { type: "start_check" };
      return;
    }
    if (route.intent === "out_of_scope") {
      yield { type: "answer", messageId, answer: outOfScopeAnswer() };
      yield { type: "final", messageId };
      yield { type: "suggestions", suggestions: [...OUT_OF_SCOPE_SUGGESTIONS] };
      return;
    }

    // Chat recall: the earlier work found is read as `<recalled>` and named before the answer; two chats that match
    // about equally are asked about, and a miss says what was looked for (never "Which document?"). A miss in this
    // chat, whose earlier answers are in the history already, is answered from the history.
    if (recalling && deps.recall) {
      const req: RecallRequest = {
        scope: picked.length > 0 ? "other_chats" : (route.recall?.scope ?? "other_chats"),
        about: picked.length > 0 ? "" : (route.recall?.about ?? ""),
        last: picked.length > 0 ? false : (route.recall?.last ?? false),
        picked,
      };
      const result = await deps.recall(req);
      if (signal.aborted) return;
      if (result.kind === "found") {
        ctx = { ...ctx, recalled: { source: result.source, text: result.text } };
        yield { type: "recalled", source: result.source };
      } else if (result.kind === "ambiguous") {
        const [a, b] = result.options;
        yield { type: "clarify", question: recallAmbiguousCopy(a, b) };
        yield { type: "final", messageId };
        yield { type: "suggestions", suggestions: [pickPrompt(a), pickPrompt(b)] };
        return;
      } else {
        const fromHistory = req.scope === "this_chat" && picked.length === 0 && (ctx.history.summary !== null || ctx.history.turns.some((t) => t.role === "assistant"));
        if (!fromHistory) {
          yield { type: "clarify", question: recallNoneCopy(picked.length > 0 ? "that chat" : lookedFor(req.about)) };
          yield { type: "final", messageId };
          return;
        }
      }
    }

    // A question about the law, asked plainly or as Research: authority is found, read on the issue, weighed and
    // checked for a later overruling before a word is written, so the answer stands on it. A text written from
    // documents (a letter, a memo) is not a legal answer and runs none.
    const research = ctx.focus?.kind === "research";
    const law = route.law === true || route.intent === "case_law_question";
    if ((law || (research && route.intent === "general")) && writingOf(text, ctx) === null) {
      const notes = researchNotes();
      const found = await findCases(text, ctx, model, deps.check.sources, signal, { notes, light: !research });
      if (signal.aborted) return;
      const [read, statutes] = await Promise.all([found ? readAuthorities(found, notes, model, deps.check.sources, signal) : null, findStatutes(text, notes, deps.check.sources, signal)]);
      if (signal.aborted) return;
      ctx = { ...ctx, ...(read ? { found: read } : {}), ...(statutes.length > 0 ? { statutes } : {}) };
    }

    if (route.intent === "general") {
      const again = () => startGeneral(text, ctx, mode, model, signal, { again: true });
      yield* generalTurn(text, ctx, mode, messageId, earlyWriting ?? startGeneral(text, ctx, mode, model, signal), deps.check, model, signal, deadline, suggestTimeout, earlyWriting ? again : null, started);
      return;
    }

    const composed = yield* composeLive(text, ctx, mode, model, signal);
    if (signal.aborted || composed === undefined) return;
    const finish = (written: Answer): Answer => {
      const grounded = enforceGrounding(written, ctx, { intent: route.intent });
      // Quotes dropped only because the document's text isn't held (a reload) are named plainly, first.
      const held: Answer =
        grounded.unchecked > 0
          ? { ...grounded.answer, missing: [{ flag: DOCUMENT_QUOTES_UNCHECKED_COPY, severity: "high", source: { kind: "none" } }, ...grounded.answer.missing] }
          : grounded.answer;
      return scrubAnswer(normalizeAnswer(held), profileForMode(mode));
    };
    const { answer, running } = await challenged(finish(composed), finish, text, ctx, mode, model, deps.check, signal, deadline, started);
    if (signal.aborted) return;
    // The fact finder needs only the question and the documents: it runs alongside the checks, and its proposals
    // are shown after `final` as before. A failure is dropped, never an error.
    const facts = ctx.matterId && ctx.documents.length > 0 ? newFacts(text, ctx, model).catch((): FactProposal[] => []) : null;
    yield { type: "answer", messageId, answer };
    const suggesting = startSuggesting(text, answer, route.intent, ctx, model, signal, suggestTimeout);
    const checks: CheckEvent[] = [];
    yield* keeping(running ? running.spool.drain() : streamChecks(answer, ctx, deps.check, signal, deadline), checks);
    if (signal.aborted) return;
    yield { type: "final", messageId };
    // The next prompts and the fact proposals, each as soon as it is ready: neither waits on the other.
    const proposed = facts?.then((proposals): ChatEvent | null => (proposals.length > 0 ? { type: "facts", proposals } : null));
    yield* asTheyArrive([offerSuggestions(text, checks, suggesting), ...(proposed ? [proposed] : [])], signal);
  } catch (err) {
    if (signal.aborted) return;
    // What failed and where, never its message (it can carry the member's words): the reader is told only that
    // something went wrong, so this line is the one place the cause can be read.
    console.error("A conversation turn failed", whatFailed(err));
    yield { type: "error", message: publicErrorMessage(err) };
  } finally {
    clearTimeout(budgetTimer);
    stop.abort();
    // A reader who stops the turn stops the early answer, logged as stopped, not discarded.
    early?.keep();
    await early?.writing.settled;
  }
}
