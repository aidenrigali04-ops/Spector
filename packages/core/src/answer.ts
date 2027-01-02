import { z } from "zod";
import type { CheckResult } from "./checks";
import { RecordPageSpan, type Passage } from "./legal";
import { printedMark, PRINTED_PAGE_MAX, typedMark } from "./record-page";
import type { RecordScope } from "./record-review";
import type { CitationView } from "./run-view";

/**
 * A conversation answer, in the owner's fixed order: the bottom line, why (at most three points, each with
 * its source), what is missing (at most three, most serious first), the next step. Browser-safe: no engine,
 * profile or provider detail lives here.
 */

/**
 * Where a quote sits in a matter's records: a page of a record, and the quote's character offsets in that page's
 * stored text (`start` inclusive, `end` exclusive). Set in code from the page text, never taken from a model.
 */
// Ids stay as lenient as when answers were first stored with spans; code only ever sets them non-empty.
export const RecordSpan = RecordPageSpan.extend({
  matterId: z.string(),
  fileId: z.string(),
  fileName: z.string(),
  /**
   * How well the page was read when the quote was taken from it (D, Slice 3). Absent on a span stored before this
   * was kept: an unknown reading is never taken as a clear one.
   */
  quality: z.enum(["ok", "low_confidence"]).optional(),
  /** Nobody could read the page, and a person typed in its text (`citedReading`). */
  typed: z.boolean().optional(),
  /** The number printed on the page, when it was known then. The page may have got it since (`spanNow`). */
  printedPage: z.string().max(PRINTED_PAGE_MAX).optional(),
  /** Which reading of the page's text the offsets are in: 1 as first read, one more for each correction. */
  revision: z.number().int().positive().optional(),
  /**
   * How many places the quote's words stood in the text it was taken from (D, Slice 6), when that is more than
   * one. The quote is placed at the first, so until a member says which is meant it is not Verified.
   */
  places: z.number().int().min(2).optional(),
});
export type RecordSpan = z.infer<typeof RecordSpan>;

/** The link to a span: the record's page viewer, opened at the page with the passage highlighted. */
export function recordSpanHref(s: RecordPageSpan & { revision?: number | undefined }): string {
  // `r` names the reading the offsets are in, so a page corrected since never highlights the wrong words.
  const reading = s.revision ? `&r=${s.revision}` : "";
  return `/matters/${s.matterId}/records/${s.fileId}?p=${s.page}&s=${s.start}-${s.end}${reading}#passage`;
}

/** Where a passage opens: a record passage at its page with its text highlighted, else its source's address. */
export function passageHref(p: Pick<Passage, "span" | "url">): string | null {
  return p.span ? recordSpanHref(p.span) : (p.url ?? null);
}

/**
 * A span as a lawyer cites it in text: the file and its page, which is what the link opens, the number printed on that
 * page when it's another, and whether a person typed the page's text in.
 */
export function recordSpanLabel(s: Pick<RecordSpan, "fileName" | "page" | "typed" | "printedPage">): string {
  return `${s.fileName}, p. ${s.page}${printedMark(s.page, s.printedPage)}${typedMark(s.typed)}`;
}

/** Where one point of an answer comes from. `none` is shown as "Not from the record". */
export const SourceRef = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("document"), quote: z.string() }),
  /** A quote from a page of the matter's records (`recordRef` names the excerpt the answer was given); `span` is set in code once the quote is found on that page. */
  z.object({ kind: z.literal("record"), recordRef: z.string(), quote: z.string(), span: RecordSpan.nullable() }),
  /** `versionId` is the version of the fact the answer read, set in code (D, Slice 4); absent on an older answer. */
  z.object({ kind: z.literal("fact"), factId: z.string(), versionId: z.string().optional() }),
  z.object({ kind: z.literal("check"), runRef: z.string() }),
  z.object({ kind: z.literal("case"), citation: z.string(), quote: z.string().nullable() }),
  z.object({ kind: z.literal("help") }),
  z.object({ kind: z.literal("none") }),
]);
export type SourceRef = z.infer<typeof SourceRef>;

export const Severity = z.enum(["high", "medium", "low"]);
export type Severity = z.infer<typeof Severity>;

export const Answer = z.object({
  bottomLine: z.string(),
  why: z.array(z.object({ point: z.string(), source: SourceRef })),
  missing: z.array(z.object({ flag: z.string(), severity: Severity, source: SourceRef })),
  nextStep: z.string(),
  notInRecord: z.boolean(),
});
export type Answer = z.infer<typeof Answer>;

/**
 * What the router decided a message is. `general`: answered from general knowledge as free text (writing,
 * explaining, brainstorming, small talk). `out_of_scope`: a request Spector refuses for safety, nothing else.
 */
export const Intent = z.enum(["cite_check", "document_question", "case_law_question", "app_question", "general", "out_of_scope"]);
export type Intent = z.infer<typeof Intent>;

/** A quotation in a general answer (quotation marks of any style, or a blockquote), compared in code with what it may quote. */
export const QuotedPassage = z.object({ text: z.string(), found: z.boolean() });
export type QuotedPassage = z.infer<typeof QuotedPassage>;

/**
 * A free-text answer (markdown): from general knowledge, or a text the member asked for. Its label says which
 * (`generalAnswerLabel`).
 * `citations`: the citations the finder found in `text`, each checked like any other (its `mention` events).
 * `quotes`: its quotations; one not found in the member's own words (their message, earlier messages and
 * notes), or in a document it was written from, is marked in `text` with UNVERIFIED_QUOTE_MARK, never silently kept.
 * `writtenFrom`: set on a text the member asked for (a message, a letter, notes written up), the names of the
 * documents it was written from, empty when there were none. Any other general answer never sees a document: a question
 * sent with one is answered on the document path.
 */
export const GeneralAnswer = z.object({
  kind: z.literal("general"),
  text: z.string(),
  general: z.boolean(),
  citations: z.array(z.string()),
  quotes: z.array(QuotedPassage),
  writtenFrom: z.array(z.string()).optional(),
  /** Set on a Research answer written after a case search: the searches run and how many cases they found. */
  searched: z.object({ queries: z.array(z.string()), found: z.number().int().min(0) }).optional(),
});
export type GeneralAnswer = z.infer<typeof GeneralAnswer>;

/** Any answer a chat turn gives: the fixed-order `Answer`, or a `GeneralAnswer`. Stored answers without `kind` are `Answer`. */
export const ChatAnswer = z.union([GeneralAnswer, Answer]);
export type ChatAnswer = z.infer<typeof ChatAnswer>;

export function isGeneralAnswer(a: ChatAnswer): a is GeneralAnswer {
  return "kind" in a && a.kind === "general";
}

/** The most reasons and the most missing items an answer shows. */
export const MAX_ANSWER_ITEMS = 3;

const SEVERITY_ORDER: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 };

function trimSource(s: SourceRef): SourceRef {
  switch (s.kind) {
    case "document":
      return { kind: "document", quote: s.quote.trim() };
    case "fact":
      return { kind: "fact", factId: s.factId.trim() };
    case "check":
      return { kind: "check", runRef: s.runRef.trim() };
    case "case":
      return { kind: "case", citation: s.citation.trim(), quote: s.quote === null ? null : s.quote.trim() };
    default:
      return s;
  }
}

/** Trims every text field, keeps three reasons, and keeps the three most serious missing items, high first. */
export function normalizeAnswer(a: Answer): Answer {
  const missing = a.missing
    .map((m, i) => ({ m, i }))
    .sort((x, y) => SEVERITY_ORDER[x.m.severity] - SEVERITY_ORDER[y.m.severity] || x.i - y.i)
    .slice(0, MAX_ANSWER_ITEMS)
    .map(({ m }) => ({ flag: m.flag.trim(), severity: m.severity, source: trimSource(m.source) }));
  return {
    bottomLine: a.bottomLine.trim(),
    why: a.why.slice(0, MAX_ANSWER_ITEMS).map((w) => ({ point: w.point.trim(), source: trimSource(w.source) })),
    missing,
    nextStep: a.nextStep.trim(),
    notInRecord: a.notInRecord,
  };
}

/**
 * Result of checking one quotation from the conversation's document. `exact_with_alterations`: the words match
 * once the quote's own brackets or ellipses are allowed for. Null when it couldn't be checked.
 */
export type QuoteResult = "exact" | "exact_with_alterations" | "mismatch" | "not_found";

/** A text field of an answer. `index` is null for `bottomLine`, `nextStep` and a general answer's `text`. */
export type AnswerField = "bottomLine" | "why" | "missing" | "nextStep" | "text";

/** The kinds of fact on a matter's fact sheet, in the order the "Type" select lists them. */
export const FACT_KINDS = ["party", "court", "jurisdiction", "key_date", "position", "other"] as const;
export const FactKind = z.enum(FACT_KINDS);
export type FactKind = z.infer<typeof FactKind>;
/** The "Type" select's words for each kind. */
export const FACT_KIND_LABELS: Record<FactKind, string> = {
  party: "Party",
  court: "Court",
  jurisdiction: "Jurisdiction",
  key_date: "Key date",
  position: "Position",
  other: "Other",
};

/**
 * A fact Spector proposes from a document in a matter chat: stored nowhere until a person adds it.
 * `quote` is the document text it rests on (always found in a document of that turn).
 */
export const FactProposal = z.object({ kind: FactKind, label: z.string(), value: z.string(), quote: z.string() });
export type FactProposal = z.infer<typeof FactProposal>;

/**
 * A change to the firm's records that Spector proposes under a chat answer (chat actions, slice 2). Nothing changes
 * until the member confirms it on its card.
 * - `move_event`: an event to another time, both as ISO instants.
 * - `cancel_event`: an event taken off the calendar, into its trash, where it waits 30 days.
 * - `edit_document`: words in a document replaced by others, written into it as a suggestion to accept or reject.
 *   `everywhere`: in each place they stand (`places` of them when the card was made), as the one suggestion.
 * - `change_agreement`: a draft agreement renamed, given a passage, or a variable filled.
 * - `add_task`, `add_event`, `log_time`, `start_agreement`: something new on a client or a matter.
 */
const Span = z.object({ startsAt: z.string().datetime(), endsAt: z.string().datetime() });
const Title = z.string().trim().min(1).max(300);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
/** The client it's for, and the matter when it's on one. `name` is the matter's, or the client's without one. */
/** An all-day event's days, the end not included. */
const DaySpan = z.object({ startDate: Day, endDate: Day });
const When = z.union([Span, DaySpan]);
const FiledTo = z.object({ clientId: z.string().uuid(), matterId: z.string().uuid().nullable(), name: z.string().max(300) });
export const AgreementChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), title: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("add_text"), markup: z.string().trim().min(1).max(8000), after: z.string().trim().min(1).max(200).nullable() }),
  z.object({ action: z.literal("set_variable"), key: z.string().min(1).max(120), value: z.string().max(2000), was: z.string().max(2000).nullable() }),
  // Words of the text replaced, or taken out when `replace` is empty.
  z.object({ action: z.literal("replace_text"), find: z.string().min(1).max(2000), replace: z.string().max(4000), everywhere: z.boolean().optional(), places: z.number().int().min(1).max(200).optional() }),
]);
export type AgreementChange = z.infer<typeof AgreementChange>;
export const ChangeProposal = z.discriminatedUnion("kind", [
  // `at` and `repeats`: one time of a repeating event (its key in the series, and "Weekly on Tuesday"); only that one moves.
  z.object({ kind: z.literal("move_event"), eventId: z.string().uuid(), title: z.string().max(300), from: When, to: When, at: z.string().max(24).optional(), repeats: z.string().max(200).optional() }),
  // `when`: the time it is on the calendar now. `at` and `repeats` as for a move: only that one time is cancelled.
  z.object({ kind: z.literal("cancel_event"), eventId: z.string().uuid(), title: z.string().max(300), when: When, at: z.string().max(24).optional(), repeats: z.string().max(200).optional() }),
  z.object({ kind: z.literal("edit_document"), documentId: z.string().uuid(), title: z.string().max(300), find: z.string().min(1).max(2000), replace: z.string().max(4000), everywhere: z.boolean().optional(), places: z.number().int().min(1).max(200).optional() }),
  z.object({ kind: z.literal("change_agreement"), agreementId: z.string().uuid(), title: z.string().max(300), change: AgreementChange }),
  // A message written for a firm channel, saved as the member's unsent draft there: never posted.
  z.object({
    kind: z.literal("draft_message"),
    // Null for a direct message, which is opened with `to` (a colleague) when the card is confirmed.
    channelId: z.string().uuid().nullable(),
    to: z.string().uuid().optional(),
    title: z.string().max(300),
    text: z.string().trim().min(1).max(4000),
  }),
  // One field of a client or a matter: what it holds now (null when empty) and what it would hold.
  z.object({
    kind: z.literal("set_field"),
    object: z.enum(["client", "matter"]),
    recordId: z.string().uuid(),
    title: z.string().max(300),
    property: z.string().min(1).max(60),
    label: z.string().min(1).max(60),
    was: z.string().max(300).nullable(),
    value: z.string().trim().min(1).max(300),
    // What the card reads when the field holds an id (a person, a stage): the names. Never what is saved.
    shown: z.object({ was: z.string().max(300).nullable(), value: z.string().min(1).max(300) }).optional(),
  }),
  // Work handed on from a document (Docs, Slice 8). What isn't known yet is null, for the person to choose on the card.
  // `time` is when it's due that day, in the firm's zone; null for the usual time. `remind` is then too.
  z.object({ kind: z.literal("add_task"), title: Title, on: FiledTo, assignee: z.object({ id: z.string().uuid(), name: z.string().max(300) }), day: Day.nullable(), time: Clock.nullable(), remind: z.boolean(), notes: z.string().max(5000) }),
  // `from` and `to` are the clock's, in the firm's zone; null for all day.
  z.object({
    kind: z.literal("add_event"),
    title: Title,
    on: FiledTo,
    type: z.enum(["deadline", "hearing", "deposition", "meeting", "consultation"]),
    day: Day.nullable(),
    time: z.object({ from: Clock, to: Clock }).nullable(),
    notes: z.string().max(5000),
  }),
  z.object({ kind: z.literal("log_time"), title: z.string().trim().max(2000), on: FiledTo, day: Day, minutes: z.number().int().min(1).max(1440).nullable() }),
  z.object({ kind: z.literal("start_agreement"), title: z.string().trim().min(1).max(200), on: FiledTo, template: z.object({ id: z.string().uuid(), name: z.string().max(300) }).nullable() }),
]);
export type ChangeProposal = z.infer<typeof ChangeProposal>;
/** The most changes proposed under one answer. */
export const MAX_CHANGE_PROPOSALS = 3;

/**
 * Earlier work a member referred to ("the landlord agreement from last chat", "the clause you wrote earlier", or a
 * chat picked with @): where it came from, shown as "Using: {title} · {date}". `at` is the recalled answer's time.
 */
export const RecallSource = z.object({
  conversationId: z.string(),
  messageId: z.string(),
  title: z.string(),
  matterName: z.string().nullable(),
  at: z.string(),
});
export type RecallSource = z.infer<typeof RecallSource>;

/**
 * What to look for. `scope`: this chat's older answers, or the member's other chats. `about`: the thing referred
 * to, in a few words. `last`: "last chat", "previous chat". `picked`: chats picked with @, used as given.
 */
export interface RecallRequest {
  scope: "this_chat" | "other_chats";
  about: string;
  last: boolean;
  picked: string[];
}

/** What a recall found: one answer's text, two that match about equally (the member picks), or nothing. */
export type RecallResult =
  | { kind: "found"; source: RecallSource; text: string }
  | { kind: "ambiguous"; options: [RecallSource, RecallSource] }
  | { kind: "none" };

/** The most of a recalled answer a turn reads. */
export const RECALL_TEXT_MAX = 12_000;
/** How much of a longer one's end is kept. */
const RECALL_TAIL_CHARS = 3_000;

/**
 * A recalled answer as a turn reads it: whole up to RECALL_TEXT_MAX characters, else its start and its end with
 * one line saying how much is not shown, so a long draft is never cut silently mid-clause.
 */
export function recalledExcerpt(text: string): string {
  if (text.length <= RECALL_TEXT_MAX) return text;
  const line = (n: number) => `\n[${n.toLocaleString("en-US")} characters of this earlier answer are not shown here.]\n`;
  const head = RECALL_TEXT_MAX - RECALL_TAIL_CHARS - line(text.length).length;
  return `${text.slice(0, head)}${line(text.length - head - RECALL_TAIL_CHARS)}${text.slice(-RECALL_TAIL_CHARS)}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A recalled answer's date as "Dec 8" (its ISO time's date); the ISO date itself when it can't be read. */
export function recallDate(at: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${month} ${Number(m[3])}` : at.slice(0, 10);
}

/** Two earlier chats match about equally: the member picks one. */
export function recallAmbiguousCopy(a: RecallSource, b: RecallSource): string {
  return `Which one: ${a.title} (${recallDate(a.at)}) or ${b.title} (${recallDate(b.at)})?`;
}

/** Nothing earlier matched what the member referred to. */
export function recallNoneCopy(about: string): string {
  return `I couldn't find ${about} in your earlier chats. Pick the chat with @ and I'll use it.`;
}

/** One line of the NDJSON stream a conversation turn sends to the browser. */
export type ChatEvent =
  /** `writtenFrom`: the documents a text is about to be written from, by name, so it is labelled from its first word. */
  | { type: "routed"; intent: Intent; writtenFrom?: string[] }
  /**
   * Before the answer: it uses earlier work the member referred to (chat recall), shown as "Using: {title} · {date}".
   * Only a chat the member can open is ever named.
   */
  | { type: "recalled"; source: RecallSource }
  | { type: "clarify"; question: string }
  | { type: "start_check" }
  /**
   * Part of a general answer's text, as it is written. `reset`: drop what arrived before this part (the
   * answer was started again). The `answer` event that follows holds the whole text and replaces the parts.
   */
  | { type: "text_delta"; text: string; reset?: boolean }
  /**
   * Part of a fixed-order answer's bottom line, as it is written (shown at once, under the working line). `reset`:
   * drop what arrived before this part. The `answer` event that follows replaces it with the whole answer.
   */
  | { type: "answer_draft"; text: string; reset?: boolean }
  | { type: "answer"; messageId: string; answer: ChatAnswer }
  /**
   * After `answer`, in a matter chat with records: which pages the answer could quote, of how many, and whether a
   * full review covers every page (phase D, slice 5). Stored with the answer.
   */
  | { type: "record_scope"; scope: RecordScope }
  | {
      type: "source";
      item: "why" | "missing";
      index: number;
      /** Set for a case source, always with a status (Unchecked when it couldn't be read). Null for a document quote. */
      citation: CitationView | null;
      quote: QuoteResult | null;
      /**
       * For a record quote: whether the quoted passage supports the point (a proposition-support check). Pass is
       * Verified; warn and uncertain need a lawyer's look; fail is a finding against the point. Absent elsewhere.
       */
      support?: CheckResult | null;
    }
  /**
   * A citation written in an answer's text that is not that item's own case source (in the bottom line, the
   * next step, a point or flag's wording, or a second citation inside a source's citation). Checked like a
   * source; `text` is the citation as found, so the reader can mark it where it appears.
   */
  | { type: "mention"; field: AnswerField; index: number | null; text: string; citation: CitationView }
  /**
   * The answer's citations couldn't be found (the citation finder failed), so citations written in its text
   * have no result. Shown once under the answer as TEXT_NOT_CHECKED_COPY. Case sources still get a `source`
   * event each, Unchecked.
   */
  | { type: "text_unchecked" }
  | { type: "final"; messageId: string }
  /**
   * After `final` (before any `facts`): two to four next prompts for the member to send with one click
   * (`cleanSuggestions`). None: no event. Stored with the reply, shown under the latest answer only.
   */
  | { type: "suggestions"; suggestions: string[] }
  /** After `final`, in a matter chat only, when Spector has facts to propose: "Add to the fact sheet?". */
  | { type: "facts"; proposals: FactProposal[] }
  /** After `final`, when the member asked for a change Spector can propose: a card to confirm each. Never stored. */
  | { type: "changes"; proposals: ChangeProposal[] }
  | { type: "error"; message: string };

export const NOT_IN_RECORD_COPY = "Not from the record";
/** The reply to a request Spector refuses for safety (the only out-of-scope requests). */
export const OUT_OF_SCOPE_COPY = "Spector can't help with this request.";
/** Shown with every general answer that no document went into. */
export const GENERAL_ANSWER_LABEL = "General answer, not checked against sources";
/**
 * A general answer that opens a paragraph by reciting its own label ("Label: General answer, not checked against
 * sources. This assumes ...") says it twice, since Spector shows the label above it. The recital is dropped; the
 * rest of the paragraph stays.
 */
export function dropEchoedLabel(text: string): string {
  const label = GENERAL_ANSWER_LABEL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/,?\s+/g, ",?\\s+");
  // Bold, italic or quoted, with or without "Label:". It has to end there: with its full stop or colon, or alone on
  // its line. "General answer, not checked against sources, because ..." is a sentence of the answer's own.
  const mark = "(?:\\*{1,2}|_{1,2})?";
  const end = `(?:[.:]${mark}(?=\\s|$)|${mark}(?=[ \\t]*(?:\\n|$)))`;
  const echoed = new RegExp(`(^|\\n)[ \\t]*(?:>[ \\t]*)?${mark}(?:Label:${mark}\\s*)?${mark}${label}${end}[ \\t]*\\n*`, "gi");
  return text.replace(echoed, "$1").trim();
}
/** The most documents a written text's label names; the rest are counted. */
const LABEL_NAMES = 2;
/** Shown with a text written from documents: which ones, and that what it says wasn't checked against them. */
export function writtenFromLabel(names: readonly string[]): string {
  const more = names.length - LABEL_NAMES;
  const listed = more > 0 ? `${names.slice(0, LABEL_NAMES).join(", ")} and ${more} more` : names.join(" and ");
  return `Written from ${listed}, not checked against ${names.length === 1 ? "it" : "them"}`;
}
/** What a general answer is shown under, from what it was made of, whatever it says of itself. */
export const generalAnswerLabel = (a: Pick<GeneralAnswer, "writtenFrom" | "searched">): string =>
  a.writtenFrom && a.writtenFrom.length > 0 ? writtenFromLabel(a.writtenFrom) : a.searched ? researchAnswerLabel(a.searched.found) : GENERAL_ANSWER_LABEL;
/** Shown with a Research answer written after a case search: what it stands on, and that each citation gets its own check. */
export function researchAnswerLabel(found: number): string {
  return found > 0
    ? `Research answer from a case search: ${found} ${found === 1 ? "case" : "cases"} found, every citation checked`
    : "Research answer: the case search found nothing, so this is general knowledge; every citation checked";
}
/**
 * Written in a Research answer after a case its search did not find: by the answer itself when it names a leading
 * case from memory, and by code after any other case the search did not return (`markUnfound`).
 */
export const SEARCH_MISSED_MARK = "(not found by the search; confirm before relying on it)";
/** Written after a general answer's quotation that neither the member's own words nor a document it was written from holds. */
export const UNVERIFIED_QUOTE_MARK = "[quote not checked]";
/**
 * Under a general answer that stopped before it finished (Stop, or a failure while it was written or checked):
 * what arrived stays on screen, and none of it counts as checked.
 */
export const GENERAL_STOPPED_COPY = "Stopped before it finished. Not checked.";
export const ASK_JURISDICTION_COPY = "Which court or state is this for?";
export const TEXT_NOT_CHECKED_COPY = "Citations in this answer's text were not checked.";
export const ASK_DOCUMENT_COPY = "Which document? Add it with + or paste it.";
/** A chat's stored document is gone (removed outside Spector, or stored elsewhere): it is asked for again. */
export const DOCUMENT_GONE_COPY = "The document attached to this chat is no longer available. Add it again to ask about it.";
/** After a reload the document's text isn't held, so no quote from it can be checked: none is shown. */
export const DOCUMENT_QUOTES_UNCHECKED_COPY =
  "Quotes from the document can't be checked after the page reloads, so none are shown. Add the document again to see checked quotes.";
