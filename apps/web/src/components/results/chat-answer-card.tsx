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
  isAbsenceClaim,
  recordScopeLine,
  type RecordScope,
  GENERAL_ANSWER_LABEL,
  GENERAL_STOPPED_COPY,
  isGeneralAnswer,
  MAX_ANSWER_ITEMS,
  NOT_A_CITATOR,
  NOT_IN_RECORD_COPY,
  recordSpanHref,
  recordSpanLabel,
  TEXT_NOT_CHECKED_COPY,
  type AnswerField,
  type CheckResult,
  type ChatAnswer,
  type GeneralAnswer,
  type QuoteResult,
  type SourceRef,
} from "@spector/core";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { plainAnswerText } from "@/lib/plain-answer";
import { useId, useState, type ReactNode } from "react";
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

const QUOTE_STATUS: Record<QuoteResult, ResultStatus> = {
  exact: { kind: "verified", word: "Verified" },
  exact_with_alterations: { kind: "verified", word: "Verified" },
  mismatch: { kind: "mismatch", word: "Mismatch" },
  not_found: { kind: "not_found", word: "Not found" },
};

/** What the support review found for a record quote: pass is Verified, warn or uncertain needs a look, fail is a finding. */
const SUPPORT_STATUS: Record<CheckResult["outcome"], ResultStatus> = {
  pass: { kind: "verified", word: "Verified" },
  warn: { kind: "review", word: "Needs review" },
  uncertain: { kind: "review", word: "Needs review" },
  fail: { kind: "mismatch", word: "Mismatch" },
  not_applicable: { kind: "unchecked", word: "Unchecked" },
  out_of_coverage: { kind: "unchecked", word: "Unchecked" },
};

/**
 * A record quote's status: Checking while the answer streams, then what the support review found. A quote with no
 * review (it didn't finish, or the answer predates it) is Needs review, as in the Defense Report: code placed it on
 * its page word for word, but nothing checked that it supports the point.
 */
export function recordSupportStatus(state: SourceState | undefined, final: boolean): ResultStatus {
  if (state?.support) return SUPPORT_STATUS[state.support.outcome];
  if (state || final) return { kind: "review", word: "Needs review" };
  return { kind: "pending", word: PENDING_WORD };
}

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
  if (state) {
    if (source.kind === "case" && state.citation) return resultStatus(state.citation, true);
    if (source.kind === "document")
      return state.quote ? QUOTE_STATUS[state.quote] : { kind: "unchecked", word: "Unchecked" };
    return { kind: "unchecked", word: "Unchecked" };
  }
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
 * with quiet labels 24px above each part. A general answer is its text, under GENERAL_ANSWER_LABEL.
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
  const mark = (field: AnswerField, index: number | null, text: string): ReactNode => {
    const absence = recordScope && isAbsenceClaim(text) ? absenceVerdict(recordScope) : null;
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
      <p data-testid="bottom-line" className="text-lg font-semibold tracking-headline">
        {mark("bottomLine", null, answer.bottomLine)}
      </p>

      {why.length > 0 ? (
        <Section title="Why">
          <ul data-testid="why" className="flex flex-col gap-4">
            {why.map((w, i) => (
              <li key={i} className="flex flex-col gap-2">
                <p className="text-md">{mark("why", i, w.point)}</p>
                <SourceLine
                  source={w.source}
                  state={sources[sourceKey("why", i)]}
                  final={final}
                  onOpenQuote={onOpenQuote}
                />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {answer.missing.length > 0 ? (
        <Missing
          flags={answer.missing.map((m, i) => (
            <li key={i} className="flex flex-col gap-2">
              <p className="text-md">{mark("missing", i, m.flag)}</p>
              {m.source.kind !== "none" ? (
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
          <p className="text-md">{mark("nextStep", null, answer.nextStep)}</p>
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
 * A general answer (chat phase 1, minimum wiring): the label, then the text as written (shown as it streams),
 * each citation in it marked with its status once its check arrives. The checks' foot as for any answer.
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
  const shown = recordScope ? withAbsenceHeld(answer.text, recordScope) : { text: answer.text, unchecked: false };
  const working = !final && !interrupted;
  return (
    <div aria-label="Answer" role="region" data-testid="answer" className="flex flex-col">
      {/* Every general answer carries the label, whatever its flag says. */}
      <p data-testid="general-label" className="text-xs font-medium text-muted">
        {GENERAL_ANSWER_LABEL}
      </p>
      <div data-testid="general-text" className="whitespace-pre-wrap pt-2 text-md">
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

/** What "Copy citation" puts on the clipboard: the citation as text, the quote, and a link that opens it. */
export function recordCitationText(source: Extract<SourceRef, { kind: "record" }>, origin: string): string | null {
  if (!source.span) return null;
  return `${recordSpanLabel(source.span)}: "${source.quote}" ${origin}${recordSpanHref(source.span)}`;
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
  if (!source.span) {
    return (
      <p data-testid="source-line" className="text-sm text-muted">
        {NOT_IN_RECORD_COPY}
      </p>
    );
  }
  const label = recordSpanLabel(source.span);
  async function copy() {
    const text = recordCitationText(source, window.location.origin);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard: the link is still there to open or copy by hand.
    }
  }
  const reason = state?.support && state.support.outcome !== "pass" ? state.support.reason : null;
  return (
    <div data-testid="source-line" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span data-testid="source-status" className="shrink-0">
        <ResultBadge status={recordSupportStatus(state, final)} live={!final} />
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

/**
 * A general answer's text with each sentence that claims something is absent from the records held back (replaced
 * by the note), or, under a full review, kept and marked unchecked.
 */
export function withAbsenceHeld(text: string, scope: RecordScope): { text: string; unchecked: boolean } {
  const verdict = absenceVerdict(scope);
  let unchecked = false;
  const out = text.replace(/[^.!?\n]+[.!?]*[ \t]*/g, (sentence) => {
    if (!isAbsenceClaim(sentence)) return sentence;
    if (verdict === "unchecked") {
      unchecked = true;
      return sentence;
    }
    return `[${absenceWithheldCopy(scope)}] `;
  });
  return { text: out, unchecked };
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
