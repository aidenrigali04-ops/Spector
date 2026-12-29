"use client";

import { WorkingMark } from "@/components/brand/logos";
import { Button, FOCUS_RING } from "@/components/ui";
import { usePreview } from "@/components/shell/preview-state";
import { cn } from "@/lib/cn";
import { sourceKey, type Mention, type SourceState } from "@/lib/chat-turns";
import {
  ABSENCE_UNCHECKED_COPY,
  absenceVerdict,
  absenceWithheldCopy,
  holdAbsence,
  isAbsenceClaim,
  recordScopeLine,
  type RecordScope,
  GENERAL_STOPPED_COPY,
  generalAnswerLabel,
  isGeneralAnswer,
  MAX_ANSWER_ITEMS,
  NOT_A_CITATOR,
  NOT_IN_RECORD_COPY,
  citationText,
  portableCitation,
  recordSpanHref,
  recordSpanLabel,
  spanNow,
  TEXT_NOT_CHECKED_COPY,
  type AnswerField,
  type ChatAnswer,
  type GeneralAnswer,
  decideEvidence,
  readingNow,
  type QuoteResult,
  type RecordReading,
  type SourceRef,
  type SupportDecision,
  type SupportReason,
} from "@spector/core";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { pageFor, READING_WORDS, type PagesNow } from "@/lib/defense-report";
import { plainAnswerText } from "@/lib/plain-answer";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { CitationChip } from "./citation-chip";
import { ResultBadge } from "./result-badge";
import {
  PENDING_WORD,
  resultStatus,
  shortCite,
  UNFINISHED_WORD,
  type ResultStatus,
} from "./results";

/** The most "What you might be missing" rows shown before "More (n)". */
export const MISSING_SHOWN = 3;

/** While an answer is on its way and none of its checks has started yet. */
export const ANSWERING_COPY = "Spector is answering…";

/** The answer's working line: the turning mark, then the words that say what is happening (its accessible name). */
function WorkingLine({ children }: { children: ReactNode }) {
  return (
    <p data-testid="answer-working" className="flex items-center gap-1.5">
      <WorkingMark size={14} />
      {children}
    </p>
  );
}

const QUOTE_LINE: Record<QuoteResult, string> = {
  exact: "Quote matches",
  exact_with_alterations: "Quote matches, with marked changes",
  mismatch: "Quote doesn't match the document",
  not_found: "Quote not found in the document",
};
const QUOTE_UNCHECKED_LINE = "Quote couldn't be checked";

/**
 * The card's badge for a decision from `decideSupport`, in the words the card has always used: a failed quote or
 * case reads Mismatch or Not found, a check that doesn't apply reads Unchecked, and a check that hasn't arrived
 * reads Checking or Not finished.
 */
export function supportBadge(d: SupportDecision): ResultStatus {
  const has = (r: SupportReason) => d.reasons.includes(r);
  switch (d.status) {
    case "verified":
      return { kind: "verified", word: "Verified" };
    case "needs_review":
      return { kind: "review", word: "Needs review" };
    case "fails":
      return has("quote_not_found") || has("case_not_found") ? { kind: "not_found", word: "Not found" } : { kind: "mismatch", word: "Mismatch" };
    case "unverified":
      if (has("check_pending")) return { kind: "pending", word: PENDING_WORD };
      if (has("check_unfinished")) return { kind: "unfinished", word: UNFINISHED_WORD };
      return { kind: "unchecked", word: "Unchecked" };
  }
}

/**
 * A record quote's status: Checking while the answer streams, then what the support review found, decided as in
 * the Defense Report. A quote with no review (it didn't finish, or the answer predates it) is Needs review: code
 * placed it on its page word for word, but nothing checked that it supports the point. A quote on a page that was
 * hard to read is Needs review whatever the review said, until a member compares it with the page image.
 */
export function recordSupportStatus(state: SourceState | undefined, final: boolean, reading: RecordReading): ResultStatus {
  if (!state && !final) return { kind: "pending", word: PENDING_WORD };
  return supportBadge(recordDecision(state, reading));
}

/** A placed record quote, decided from its support review and its page's reading (D, Slice 3), as in the Defense Report. */
function recordDecision(state: SourceState | undefined, reading: RecordReading): SupportDecision {
  return decideEvidence({ kind: "record", placed: true, support: state?.support, reading });
}

/**
 * The record pages the chat's stored answers quote from, as they read now. Absent for an answer still on screen
 * from its own stream: its span then speaks for itself.
 */
const RecordPages = createContext<PagesNow | undefined>(undefined);
export const RecordPagesProvider = RecordPages.Provider;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A case or document quote: the sources Verify checks. */
const checkable = (s: SourceRef) => s.kind === "case" || s.kind === "document";

/**
 * The status a checked source shows: its own result once its event arrived; "Checking" until then; and
 * "Not finished" when the answer is over without one. Never a guess.
 */
function sourceStatus(
  source: SourceRef,
  state: SourceState | undefined,
  final: boolean,
): ResultStatus {
  if (state && source.kind === "case" && state.citation) return resultStatus(state.citation, true);
  if (source.kind === "document") return supportBadge(decideEvidence({ kind: "quote", result: state ? state.quote : undefined, final }));
  if (state) return { kind: "unchecked", word: "Unchecked" };
  return final
    ? { kind: "unfinished", word: UNFINISHED_WORD }
    : { kind: "pending", word: PENDING_WORD };
}

/**
 * An answer to a question, in the chat column, in the owner's fixed order: the bottom line (the card's
 * most prominent element); Why, up to three points each with its source and that source's status; What you
 * might be missing, three shown and the rest under "More (n)"; the next step. Under it, how many sources are
 * being or were checked, and the citator statement once a case was checked. Citations written in the text
 * are marked in place once their result arrives (`mentions`). Frameless: plain text on the page, no card,
 * with quiet labels 24px above each part. A general answer, or a text the member asked for, is its text under the
 * label that says what it was made of (`generalAnswerLabel`).
 */
export function ChatAnswerCard({
  answer,
  sources,
  final,
  mentions = [],
  textUnchecked = false,
  interrupted = false,
  onOpenQuote,
  recordScope = null,
}: {
  answer: ChatAnswer;
  /** Each checked source's result, keyed `sourceKey(item, index)`; absent until its event arrives. */
  sources: Record<string, SourceState>;
  /** The checks are over. */
  final: boolean;
  mentions?: Mention[];
  textUnchecked?: boolean;
  /** Stored before its checks finished: the answer itself says "Not finished". */
  interrupted?: boolean;
  /** Opens the Document tab at a quoted passage. Without it, the tab opens. */
  onOpenQuote?: (quote: string) => void;
  /** Which of the matter's record pages the answer could quote (phase D, slice 5); null outside a matter with records. */
  recordScope?: RecordScope | null;
}) {
  if (isGeneralAnswer(answer)) {
    return (
      <GeneralAnswerText
        answer={answer}
        final={final}
        mentions={mentions}
        textUnchecked={textUnchecked}
        interrupted={interrupted}
        recordScope={recordScope}
      />
    );
  }
  // Three reasons at most (core's `normalizeAnswer` caps them; a stored or streamed answer is held to it here too).
  const why = answer.why.slice(0, MAX_ANSWER_ITEMS);
  const items = [
    ...why.map((w, i) => ({ item: "why" as const, index: i, source: w.source })),
    ...answer.missing.map((m, i) => ({ item: "missing" as const, index: i, source: m.source })),
  ].filter((x) => checkable(x.source));
  const results = items.filter((x) => sources[sourceKey(x.item, x.index)]).length;
  const caseChecked =
    mentions.length > 0 || Object.values(sources).some((s) => s.citation !== null);
  // Streaming or being checked: the mark turns until `final` (an error sets it too) or the answer is cut off.
  const working = !final && !interrupted;
  // A claim that something is absent from the records is held back unless a full review covers every page, and is
  // never more than unchecked (phase D, slice 5).
  const absenceOf = (text: string) => (recordScope && isAbsenceClaim(text) ? absenceVerdict(recordScope) : null);
  const mark = (field: AnswerField, index: number | null, text: string): ReactNode => {
    const absence = absenceOf(text);
    if (absence === "withheld" && recordScope) return <AbsenceWithheld scope={recordScope} />;
    const body = marked(
      text,
      mentions.filter((m) => m.field === field && m.index === index),
      final,
    );
    return absence === "unchecked" ? (
      <>
        {body}
        <AbsenceUnchecked />
      </>
    ) : (
      body
    );
  };

  return (
    <div aria-label="Answer" role="region" data-testid="answer" className="flex flex-col">
      <p data-testid="bottom-line" className="font-serif text-lg font-semibold">
        {mark("bottomLine", null, answer.bottomLine)}
      </p>

      {why.length > 0 ? (
        <Section title="Why">
          <ul data-testid="why" className="flex flex-col gap-4">
            {why.map((w, i) => (
              <li key={i} className="flex flex-col gap-2">
                <p className="prose-answer">{mark("why", i, w.point)}</p>
                {/* A quote can't show that something is absent: its source line and badge go with the claim. */}
                {absenceOf(w.point) === null ? (
                  <SourceLine
                    source={w.source}
                    state={sources[sourceKey("why", i)]}
                    final={final}
                    onOpenQuote={onOpenQuote}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {answer.missing.length > 0 ? (
        <Missing
          flags={answer.missing.map((m, i) => (
            <li key={i} className="flex flex-col gap-2">
              <p className="prose-answer">{mark("missing", i, m.flag)}</p>
              {m.source.kind !== "none" && absenceOf(m.flag) === null ? (
                <SourceLine
                  source={m.source}
                  state={sources[sourceKey("missing", i)]}
                  final={final}
                  onOpenQuote={onOpenQuote}
                />
              ) : null}
            </li>
          ))}
        />
      ) : null}

      {answer.nextStep ? (
        <Section title="Next step">
          <p className="prose-answer">{mark("nextStep", null, answer.nextStep)}</p>
        </Section>
      ) : null}

      {interrupted ? (
        <div
          data-testid="answer-unfinished"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-6 text-sm text-muted"
        >
          <ResultBadge status={{ kind: "unfinished", word: UNFINISHED_WORD }} />
          <span>Spector stopped before every check on this answer ran.</span>
        </div>
      ) : null}

      {working || items.length > 0 || textUnchecked || caseChecked || recordScope ? (
        <div data-testid="answer-foot" className="flex flex-col gap-1 pt-6 text-xs text-muted">
          {recordScope ? <p data-testid="record-scope">{recordScopeLine(recordScope)}</p> : null}
          {working ? (
            <WorkingLine>
              {items.length > 0 ? `Checking ${plural(items.length, "source", "sources")}` : ANSWERING_COPY}
            </WorkingLine>
          ) : null}
          {final && results > 0 ? <p>{plural(results, "source", "sources")} checked</p> : null}
          {textUnchecked ? <p>{TEXT_NOT_CHECKED_COPY}</p> : null}
          {final && caseChecked ? <p className="max-w-prose">{NOT_A_CITATOR}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A general answer (chat phase 1, minimum wiring), or a text written for the member: the label, then the text as
 * written (shown as it streams), each citation in it marked with its status once its check arrives. The checks' foot as
 * for any answer.
 */
function GeneralAnswerText({
  answer,
  final,
  mentions,
  textUnchecked,
  interrupted,
  recordScope,
}: {
  answer: GeneralAnswer;
  final: boolean;
  mentions: Mention[];
  textUnchecked: boolean;
  interrupted: boolean;
  recordScope: RecordScope | null;
}) {
  const citations = answer.citations.length;
  const shown = recordScope ? holdAbsence(answer.text, recordScope) : { text: answer.text, unchecked: false };
  const working = !final && !interrupted;
  return (
    <div aria-label="Answer" role="region" data-testid="answer" className="flex flex-col">
      {/* Every one carries a label, whatever its flag says. Any file's name can be in it, so a long one breaks. */}
      <p data-testid="general-label" className="text-xs font-medium text-muted wrap-anywhere">
        {generalAnswerLabel(answer)}
      </p>
      <div data-testid="general-text" className="prose-answer whitespace-pre-wrap pt-2">
        {marked(
          shown.text,
          mentions.filter((m) => m.field === "text"),
          final,
        )}
        {shown.unchecked ? <AbsenceUnchecked /> : null}
        {/* While the text is still being written: a caret at its end (still under reduced motion). */}
        {working && answer.text ? <span aria-hidden data-testid="stream-caret" className="stream-caret" /> : null}
      </div>
      {interrupted ? (
        // Stopped before it finished (while written, or while checked): none of it counts as checked.
        <div
          data-testid="answer-unfinished"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-6 text-sm text-muted"
        >
          <ResultBadge status={{ kind: "unfinished", word: UNFINISHED_WORD }} />
          <span>{GENERAL_STOPPED_COPY}</span>
        </div>
      ) : null}
      {!interrupted && (working || citations > 0 || textUnchecked || recordScope) ? (
        <div data-testid="answer-foot" className="flex flex-col gap-1 pt-6 text-xs text-muted">
          {recordScope ? <p data-testid="record-scope">{recordScopeLine(recordScope)}</p> : null}
          {working ? (
            <WorkingLine>
              {citations > 0 ? `Checking ${plural(citations, "citation", "citations")}` : ANSWERING_COPY}
            </WorkingLine>
          ) : null}
          {textUnchecked ? <p>{TEXT_NOT_CHECKED_COPY}</p> : null}
          {final && mentions.length > 0 ? <p className="max-w-prose">{NOT_A_CITATOR}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 pt-7">
      <h3 id={id} className="text-xs font-medium text-muted">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Missing({ flags }: { flags: ReactNode[] }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const hidden = flags.length - MISSING_SHOWN;
  return (
    <Section title="What you might be missing">
      <ul id={listId} data-testid="missing" className="flex flex-col gap-4">
        {expanded ? flags : flags.slice(0, MISSING_SHOWN)}
      </ul>
      {hidden > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 text-muted"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((e) => !e)}
          >
            {expanded ? "Fewer" : `More (${hidden})`}
            <ChevronDown
              aria-hidden
              className={cn(
                "transition-transform motion-reduce:transition-none",
                expanded && "rotate-180",
              )}
            />
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

const SOURCE_LINE: Record<Exclude<SourceRef["kind"], "case" | "document" | "record">, string> = {
  fact: "From the fact sheet",
  check: "From a filed check",
  help: "From Spector's help",
  none: NOT_IN_RECORD_COPY,
};

/** What "Copy citation" puts on the clipboard: the citation as text, the quote, and a link that opens it. `page`: as it reads now. */
export function recordCitationText(source: Extract<SourceRef, { kind: "record" }>, origin: string, page?: ReturnType<typeof pageFor>): string | null {
  if (!source.span) return null;
  return citationText(portableCitation(spanNow(source.span, page), source.quote, origin));
}

/**
 * A quote from the matter's records: the file and page, linking to the page with the passage highlighted (for
 * anyone who can read the matter), and a copy of the citation with its link. A quote code couldn't place is
 * never shown as one (grounding made it "Not from the record").
 */
function RecordSourceLine({
  source,
  state,
  final,
}: {
  source: Extract<SourceRef, { kind: "record" }>;
  state: SourceState | undefined;
  final: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const pages = useContext(RecordPages);
  if (!source.span) {
    return (
      <p data-testid="source-line" className="text-sm text-muted">
        {NOT_IN_RECORD_COPY}
      </p>
    );
  }
  const page = pageFor(pages, source.span);
  const label = recordSpanLabel(spanNow(source.span, page));
  async function copy() {
    const text = recordCitationText(source, window.location.origin, page);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard: the link is still there to open or copy by hand.
    }
  }
  const reading = readingNow(source.span, page);
  const reviewed = state?.support && state.support.outcome !== "pass" ? state.support.reason : null;
  // What the page's reading adds, once the answer is over: why a quote the review passed still isn't Verified.
  const doubts = !state && !final ? [] : recordDecision(state, reading).reasons.flatMap((r) => READING_WORDS[r] ?? []);
  const reason = [reviewed, ...doubts].filter(Boolean).join(" ") || null;
  return (
    <div data-testid="source-line" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span data-testid="source-status" className="shrink-0">
        <ResultBadge status={recordSupportStatus(state, final, reading)} live={!final} />
      </span>
      <Link
        href={recordSpanHref(source.span)}
        className={cn("tap-target min-w-0 truncate underline decoration-current/40 underline-offset-4", FOCUS_RING)}
      >
        From {label}
      </Link>
      <Button size="xs" variant="ghost" onClick={() => void copy()}>
        {copied ? "Copied" : "Copy citation"}
        <span className="sr-only"> {label}</span>
      </Button>
      {reason ? <p className="basis-full text-muted">{reason}</p> : null}
    </div>
  );
}

/** Where a point comes from. A case or a quote shows its status and opens the Sources or Document tab. */
function SourceLine({
  source,
  state,
  final,
  onOpenQuote,
}: {
  source: SourceRef;
  state: SourceState | undefined;
  final: boolean;
  onOpenQuote?: (quote: string) => void;
}) {
  const preview = usePreview();
  if (source.kind === "record") return <RecordSourceLine source={source} state={state} final={final} />;
  if (source.kind !== "case" && source.kind !== "document") {
    return (
      <p data-testid="source-line" className="text-sm text-muted">
        {SOURCE_LINE[source.kind]}
      </p>
    );
  }
  const status = sourceStatus(source, state, final);
  const badge = (
    <span data-testid="source-status" className="shrink-0">
      <ResultBadge status={status} live={!final} />
    </span>
  );
  if (source.kind === "case") {
    const citation = state?.citation ?? null;
    const label = shortCite(source.citation);
    return (
      <div
        data-testid="source-line"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      >
        {badge}
        {citation ? (
          <button
            type="button"
            onClick={() => preview.openCitation(citation.id)}
            className={cn(
              "tap-target min-w-0 cursor-pointer truncate text-left underline decoration-current/40 underline-offset-4",
              FOCUS_RING,
            )}
          >
            {label}
          </button>
        ) : (
          <span className="min-w-0 truncate">{label}</span>
        )}
      </div>
    );
  }
  const line = state ? (state.quote ? QUOTE_LINE[state.quote] : QUOTE_UNCHECKED_LINE) : null;
  return (
    <div data-testid="source-line" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {badge}
      <button
        type="button"
        onClick={() =>
          onOpenQuote ? onOpenQuote(source.quote) : preview.show("document", { user: true })
        }
        className={cn(
          "tap-target cursor-pointer text-left underline decoration-current/40 underline-offset-4",
          FOCUS_RING,
        )}
      >
        From the document
      </button>
      {line ? <span className="text-muted">{line}</span> : null}
    </div>
  );
}

/** The text with each mentioned citation marked where it appears (its first unmarked occurrence). */
function AbsenceWithheld({ scope }: { scope: RecordScope }) {
  return (
    <span data-testid="absence-withheld" className="text-muted italic">
      {absenceWithheldCopy(scope)}
    </span>
  );
}

function AbsenceUnchecked() {
  return (
    <span data-testid="absence-unchecked" className="block pt-1 text-xs text-muted">
      {ABSENCE_UNCHECKED_COPY}
    </span>
  );
}

function marked(written: string, mentions: Mention[], final: boolean): ReactNode {
  // Plain lines: no bullet dashes, heading hashes or bold markers (see plainAnswerText).
  const text = plainAnswerText(written);
  if (mentions.length === 0) return text;
  const spots: { start: number; end: number; m: Mention }[] = [];
  for (const m of mentions) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(m.text, from);
      if (at === -1) break;
      const end = at + m.text.length;
      if (!spots.some((s) => at < s.end && end > s.start)) {
        spots.push({ start: at, end, m });
        break;
      }
      from = at + 1;
    }
  }
  if (spots.length === 0) return text;
  spots.sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let at = 0;
  spots.forEach((s, i) => {
    if (s.start > at) out.push(text.slice(at, s.start));
    out.push(
      <CitationChip
        key={i}
        citation={s.m.citation}
        settled={final}
        label={text.slice(s.start, s.end)}
      />,
    );
    at = s.end;
  });
  if (at < text.length) out.push(text.slice(at));
  return out;
}
