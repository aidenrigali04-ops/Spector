import { purposeLabel } from "@/lib/ai-purposes";
import { RecordScopeSchema } from "@/lib/chat-stream-client";
import {
  ABSENCE_UNCHECKED_COPY,
  absenceVerdict,
  absenceWithheldCopy,
  holdAbsence,
  isAbsenceClaim,
  recordScopeLine,
  type RecordScope,
  ChatAnswer,
  citationStatusWord,
  generalAnswerLabel,
  isGeneralAnswer,
  zonedParts,
  NOT_A_CITATOR,
  NOT_IN_RECORD_COPY,
  citationsCsv,
  citationText,
  portableCitation,
  type PortableCitation,
  recordSpanLabel,
  shownWords,
  spanNow,
  type Answer,
  type ChatEvent,
  type CheckResult,
  type CitationView,
  decideEvidence,
  FACT_LABEL_WORDS,
  factStanding,
  type FactLabel,
  pageKey,
  readingNow,
  type PageNow,
  type RecordReading,
  SUPPORT_ORDER,
  type FactVersion,
  type SourceRef,
  type SupportEvidence,
  type SupportReason,
  type SupportStatus,
} from "@spector/core";

/**
 * The Defense Report of one chat answer (PLAN §0): each statement with its source, the check run on it, its
 * status and any approval, and the AI used. Pure and browser-safe; the print page reads from here. Every status is
 * decided by `decideSupport` (@spector/core), as on the chat card, and is never better than what was checked: a
 * source nothing checked is Unverified, a record quote found on its page in code is Needs review until a support
 * review passes it, and a fact is Verified only when it is unchanged since the question was asked. A fact that
 * changed since, or whose version nothing proves, is Needs review and shows neither its current value nor its
 * approval: the answer's own sentence stays, and nothing newer borrows its place.
 */

export type DefenseStatus = "Verified" | "Needs review" | "Fails" | "Unverified";

export interface DefenseSource {
  label: string;
  quote: string | null;
  /** A link that opens the source (a record's page with the passage highlighted), absolute. */
  href: string | null;
  /** A record quote's citation in the form that leaves Spector (Slice 7); absent for other sources. */
  citation?: PortableCitation;
}

export interface DefenseStatement {
  section: "Bottom line" | "Why" | "What may be missing" | "Citation in the text" | "Answer";
  text: string;
  source: DefenseSource | null;
  status: DefenseStatus;
  /** What was checked, in words. */
  reason: string;
  /** Who approved the source, for a fact on the matter's fact sheet. */
  approval: string | null;
}

export interface DefenseReport {
  question: string;
  matterName: string | null;
  /** The firm's day it was asked, "2026-12-13". */
  askedOn: string | null;
  statements: DefenseStatement[];
  nextStep: string | null;
  /** The AI calls recorded for this answer, by purpose. */
  aiUsed: { label: string; calls: number }[];
  notes: string[];
}

export interface DefenseFact {
  id: string;
  label: string;
  value: string;
  approvedByName: string;
  /** ISO time. */
  createdAt: string;
  /** ISO time of its last change; null when never changed. */
  updatedAt: string | null;
  /** Its newest version. */
  versionId: string;
  classification: FactLabel;
  retired: boolean;
  /** Every version it has had, oldest first: what an answer that names its version is shown from. */
  versions: readonly DefenseFactVersion[];
}

export interface DefenseFactVersion {
  id: string;
  label: string;
  value: string;
  classification: FactLabel;
  cause: string;
  /** Who made it; null for a fact from before history was kept. */
  byName: string | null;
  /** ISO time. */
  at: string;
}

/**
 * The record pages an answer's quotes stand on, as they read now, keyed `fileId:pageNo` (`pageKey`): null for a
 * page that isn't there to read any more, and "unread" for the whole lookup when it failed.
 */
export type PagesNow = Readonly<Record<string, PageNow | null>> | "unread";

/** A quote's page from a lookup; undefined when there was no lookup (the span then speaks for itself). */
export function pageFor(pages: PagesNow | undefined, span: { fileId: string; page: number }): PageNow | null | "unread" | undefined {
  if (pages === undefined || pages === "unread") return pages;
  // A page the lookup never asked for (an answer newer than the lookup) is not a page that's gone.
  const key = pageKey(span);
  return key in pages ? (pages[key] ?? null) : undefined;
}

/** Every record page a stored answer quotes from. */
export function answerRecordPages(content: unknown): { fileId: string; pageNo: number; start: number; end: number }[] {
  const stored = storedAnswer(content);
  if (!stored || isGeneralAnswer(stored.answer)) return [];
  return [...stored.answer.why, ...stored.answer.missing].flatMap((it) =>
    it.source.kind === "record" && it.source.span
      ? [{ fileId: it.source.span.fileId, pageNo: it.source.span.page, start: it.source.span.start, end: it.source.span.end }]
      : [],
  );
}

export interface DefenseInput {
  question: string;
  matterName: string | null;
  askedAt: string | null;
  /** The firm's: the report's days are the firm's days, as the fact sheet's are. */
  timeZone: string;
  /** The stored answer message's content. */
  content: unknown;
  /** The matter's facts; null when they couldn't be read (never taken as "deleted"). */
  facts: readonly DefenseFact[] | null;
  /** The work log's rows for this answer (its purposes); null when they couldn't be read. */
  work: readonly { purpose: string }[] | null;
  /** The site's origin, for absolute links. */
  origin: string;
  /** The quoted record pages as they read now; omitted when nothing was looked up. */
  pages?: PagesNow;
}

type CheckEvent = Extract<ChatEvent, { type: "source" | "mention" | "text_unchecked" }>;

export const DEFENSE_TITLE = "Defense Report";
const NO_AI_COPY = "No AI calls are recorded for this answer.";
const AI_UNREAD_COPY = "Spector couldn't read this answer's AI calls. Open the report again to retry.";
const UNFINISHED_NOTE = "Some checks had not finished when this answer was saved; those statements are Unverified.";
const GENERAL_NOTE = "This answer is from general knowledge, not from the matter's record.";
const WRITTEN_NOTE = "Spector wrote this text from the documents named below. A quotation it couldn't find in them is marked, and its citations are checked. Nothing else in it is.";
const FACTS_UNREAD_NOTE = "Spector couldn't read the matter's fact sheet, so its facts are Unverified. Open the report again to retry.";
const TEXT_UNCHECKED_NOTE = "The citations written in this answer's text couldn't be found to check.";

/** Calls that open a turn: they can start just before its question is saved. Any other call belongs to the turn it follows. */
const OPENING = new Set(["route", "chat_general"]);
/** How long before its question is saved a turn's opening call can start. */
export const START_GRACE_MS = 30_000;

/**
 * The work-log rows that made one answer, from the chat's rows around it (already bounded to the window from a little
 * before its question to the next question). Before the question, only this turn's opening calls count, not the
 * last turn's trailing ones; just before the next question, that turn's opening calls are its own.
 */
export function answerWork<R extends { at: string; purpose: string }>(
  rows: readonly R[],
  askedAt: string | null,
  nextAt: string | null,
): R[] {
  const asked = askedAt ? Date.parse(askedAt) : null;
  const next = nextAt ? Date.parse(nextAt) : null;
  return rows.filter((r) => {
    const t = Date.parse(r.at);
    if (next !== null && t >= next) return false;
    if (asked !== null && t < asked) return OPENING.has(r.purpose);
    if (next !== null && t >= next - START_GRACE_MS && OPENING.has(r.purpose)) return false;
    return true;
  });
}

/** The parts of a stored answer message, or null when it isn't one. */
export function storedAnswer(content: unknown): { answer: ChatAnswer; checks: CheckEvent[]; final: boolean } | null {
  if (typeof content !== "object" || content === null) return null;
  const c = content as { kind?: unknown; answer?: unknown; sources?: unknown; final?: unknown };
  if (c.kind !== "answer") return null;
  const parsed = ChatAnswer.safeParse(c.answer);
  if (!parsed.success) return null;
  const checks = Array.isArray(c.sources) ? (c.sources as CheckEvent[]) : [];
  return { answer: parsed.data, checks, final: c.final === true };
}

const STATUS: Record<SupportStatus, DefenseStatus> = {
  fails: "Fails",
  needs_review: "Needs review",
  unverified: "Unverified",
  verified: "Verified",
};

/** A statement's status and reason in words, from its source's evidence decided by `decideSupport`. */
function decided(evidence: SupportEvidence, words: (reason: SupportReason) => string): { status: DefenseStatus; reason: string } {
  const d = decideEvidence(evidence);
  // Every reason that decided the status is said, once each, in the order found.
  return { status: STATUS[d.status], reason: [...new Set(d.reasons.map(words))].join(" ") };
}

const QUOTE_WORDS: Partial<Record<SupportReason, string>> = {
  quote_matches: "The quote matches the document word for word.",
  quote_mismatch: "The quote's words differ from the document.",
  quote_not_found: "The quote isn't in the document.",
  check_unavailable: "The quote couldn't be checked.",
  check_unfinished: "The quote's check didn't finish.",
  check_pending: "The quote is still being checked.",
};

const CASE_WORDS: Partial<Record<SupportReason, string>> = {
  case_verified: "The case was found and its checks passed.",
  case_flagged: "The case was found; a check needs a lawyer's look.",
  case_not_found: "The case couldn't be found.",
  case_mismatch: "The case was found but doesn't match what the answer says of it.",
  check_unavailable: "The case couldn't be checked.",
  check_unfinished: "The case's check didn't finish.",
  check_pending: "The case is still being checked.",
};

const FACT_WORDS: Partial<Record<SupportReason, string>> = {
  fact_current: "On the matter's fact sheet as a verified fact, unchanged since this answer.",
  fact_client_reported: "On the matter's fact sheet as what the client reported. Nobody has checked it against a source.",
  fact_interpretation: "On the matter's fact sheet as an attorney's interpretation, not a sourced fact.",
  fact_unresolved: "On the matter's fact sheet, but nobody has decided whether it is verified, client-reported or an interpretation.",
  fact_retired: "This fact was retired from the matter's fact sheet after this answer. Check why before relying on it.",
  source_changed: "This fact has changed since this answer, so its current value and approval aren't shown. Check the fact sheet before relying on it.",
  version_unproven: "Nothing shows which version of this fact the answer used, so its current value and approval aren't shown.",
  source_missing: "The fact is no longer on the matter's fact sheet.",
  source_unread: "Spector couldn't read the matter's fact sheet to check this fact.",
};

/** For an answer that names the version it read: that version is shown, so the words say so. */
const PINNED_FACT_WORDS: Partial<Record<SupportReason, string>> = {
  ...FACT_WORDS,
  source_changed: "This fact was changed after this answer. The value shown is the one the answer read; check the fact sheet for the current one.",
  fact_retired: "This fact was retired from the matter's fact sheet after this answer. The value shown is the one the answer read.",
};

/** A day as the firm's calendar has it, "2026-12-13": what was done in the evening is on that day, not the next one. */
const dayIn = (timeZone: string) => (iso: string) => zonedParts(new Date(iso), timeZone).date;

const words = (table: Partial<Record<SupportReason, string>>) => (r: SupportReason) => table[r] ?? "It couldn't be checked.";

/** A case citation's status, from its checked badge (null when it has none). */
function citationStatus(c: CitationView | null, final = true): { status: DefenseStatus; reason: string } {
  return decided({ kind: "case", word: c ? citationStatusWord(c) : null, final }, words(CASE_WORDS));
}

const RECORD_PLACED = "The quote is on this page word for word, found in code.";
const COMPARED = "A member compared the passage with the original page.";

/** What a page's reading says of a quote on it, in words, the same on the chat card and in the report. */
export const READING_WORDS: Partial<Record<SupportReason, string>> = {
  source_doubtful: "This page was hard to read, so its text may not match the page. Compare the passage with the original page before relying on it.",
  source_typed: "Spector couldn't read this page, so a person typed in its text. Compare the passage with the original page before relying on it.",
  reading_unknown: "Nothing shows how well this page was read when the quote was taken. Compare the passage with the original page before relying on it.",
  passage_ambiguous: "These words appear more than once on this page, and nobody has said which place the quote means. Open the page and choose the place.",
  reading_disputed: "A member compared this passage with the original page and found the text differs.",
  source_changed: "This page's text was corrected after this answer, so the quote and its review are for the earlier text. Ask again to check it against the corrected page.",
  source_missing: "The record is no longer on the matter.",
  source_unread: "Spector couldn't read the record's page to check this quote. Open it again to retry.",
};

/** A placed record quote's status from its support review and its page's reading. Without a review it stays Needs review, never better. */
function recordSupport(support: CheckResult | null | undefined, final: boolean, reading: RecordReading): { status: DefenseStatus; reason: string } {
  return decided({ kind: "record", placed: true, support, reading }, (r) => {
    if (READING_WORDS[r]) return READING_WORDS[r];
    switch (r) {
      case "support_passed":
        return `${RECORD_PLACED} ${support!.reason}${reading.compared === "matches" ? ` ${COMPARED}` : ""}`;
      case "support_failed":
      case "support_unclear":
        return support!.reason;
      case "check_unavailable":
        return `${RECORD_PLACED} Its support couldn't be checked.`;
      default:
        return `${RECORD_PLACED} ${support === undefined && !final ? "Its support is still being checked." : "Whether it supports the point hasn't been checked."}`;
    }
  });
}

const UNCHECKED = (reason: string) => ({ status: "Unverified" as const, reason });

function sourceRow(
  source: SourceRef,
  check: Extract<CheckEvent, { type: "source" }> | undefined,
  final: boolean,
  facts: ReadonlyMap<string, DefenseFact> | null,
  askedAt: string | null,
  origin: string,
  pages: PagesNow | undefined,
  day: (iso: string) => string,
): Pick<DefenseStatement, "source" | "status" | "reason" | "approval"> {
  const none = { source: null, approval: null };
  switch (source.kind) {
    case "record":
      if (!source.span) return { ...none, ...UNCHECKED(`${NOT_IN_RECORD_COPY}: the quote wasn't found on the page.`) };
      // eslint-disable-next-line no-case-declarations
      const span = spanNow(source.span, pageFor(pages, source.span));
      const citation = portableCitation(span, source.quote, origin);
      return {
        source: { label: recordSpanLabel(span), quote: shownWords(source.quote), href: citation.link, citation },
        approval: null,
        ...recordSupport(check?.support, final, readingNow(source.span, pageFor(pages, source.span))),
      };
    case "document": {
      const src = { label: "The chat's document", quote: source.quote, href: null };
      const said = (r: SupportReason) =>
        r === "quote_matches" && check?.quote === "exact_with_alterations"
          ? "The quote matches the document once its own brackets and ellipses are allowed for."
          : words(QUOTE_WORDS)(r);
      return { source: src, approval: null, ...decided({ kind: "quote", result: check ? check.quote : undefined, final }, said) };
    }
    case "case": {
      const src = { label: source.citation, quote: source.quote, href: null };
      if (!check) return { source: src, approval: null, ...decided({ kind: "case", word: undefined, final }, words(CASE_WORDS)) };
      return { source: src, approval: null, ...citationStatus(check.citation) };
    }
    case "fact": {
      const fact = facts?.get(source.factId);
      const version: FactVersion =
        facts === null
          ? "unread"
          : factStanding(source, fact ? { ...fact, versionIds: fact.versions.map((v) => v.id) } : null, askedAt);
      // The version the answer named, when the fact still has it: an old answer keeps the value it read and who recorded it.
      const read = source.versionId === undefined ? undefined : fact?.versions.find((v) => v.id === source.versionId);
      const label: FactLabel = (version === "current" ? fact?.classification : read?.classification) ?? "unresolved";
      const row = decided({ kind: "fact", version, label }, words(read ? PINNED_FACT_WORDS : FACT_WORDS));
      if (version === "current" && fact) {
        const verified = fact.classification === "verified" ? fact.versions.findLast((v) => v.cause === "classified" && v.classification === "verified") : undefined;
        return {
          source: { label: `Fact sheet: ${fact.label} (${FACT_LABEL_WORDS[fact.classification]})`, quote: fact.value, href: null },
          approval: verified
            ? `Marked verified by ${verified.byName || "a member"} on ${day(verified.at)}`
            : `Added by ${fact.approvedByName || "a member"} on ${day(fact.createdAt)}`,
          ...row,
        };
      }
      // Never a newer value or approval beside the old sentence: the version the answer read, or nothing.
      if (read && (version === "changed" || version === "retired")) {
        return {
          source: { label: `Fact sheet: ${read.label} (${FACT_LABEL_WORDS[read.classification]}), as this answer read it`, quote: read.value, href: null },
          approval: read.byName === null ? "Recorded before fact history was kept" : `Recorded by ${read.byName || "a member"} on ${day(read.at)}`,
          ...row,
        };
      }
      return { source: fact ? { label: "The matter's fact sheet", quote: null, href: null } : null, approval: null, ...row };
    }
    case "check":
      return { source: { label: "A filed check", quote: null, href: null }, approval: null, ...UNCHECKED("Its own report shows that check's results.") };
    case "help":
      return { source: { label: "Spector's help", quote: null, href: null }, approval: null, ...UNCHECKED("From Spector's help, not the record.") };
    case "none":
      return { ...none, ...UNCHECKED(`${NOT_IN_RECORD_COPY}: Spector can't establish this from the record.`) };
  }
}

const DEFENSE_ORDER: readonly DefenseStatus[] = SUPPORT_ORDER.map((s) => STATUS[s]);

/**
 * The bottom line stands on its reasons: it takes the first status any of them has in the fixed order (Fails, Needs
 * review, Unverified, Verified), and Unverified with none.
 */
function bottomLineStatus(why: readonly DefenseStatement[]): DefenseStatus {
  if (why.length === 0) return "Unverified";
  return DEFENSE_ORDER.find((s) => why.some((w) => w.status === s))!;
}

function mentionRows(checks: readonly CheckEvent[]): DefenseStatement[] {
  return checks.flatMap((e) =>
    e.type === "mention"
      ? [{ section: "Citation in the text" as const, text: e.text, source: { label: e.text, quote: null, href: null }, approval: null, ...citationStatus(e.citation) }]
      : [],
  );
}

function aiUsed(work: readonly { purpose: string }[]): DefenseReport["aiUsed"] {
  const counts = new Map<string, number>();
  for (const w of work) {
    const label = purposeLabel(w.purpose);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, calls]) => ({ label, calls }));
}

/** The report of one stored answer, or null when the content isn't an answer. */
export function buildDefenseReport(input: DefenseInput): DefenseReport | null {
  const stored = storedAnswer(input.content);
  if (!stored) return null;
  const { answer, checks, final } = stored;
  const notes: string[] = [];
  // Which record pages the answer could quote, stored with it (D, Slice 5); null for an answer without it.
  const parsedScope = RecordScopeSchema.safeParse((input.content as { recordScope?: unknown } | null)?.recordScope);
  const scope: RecordScope | null = parsedScope.success ? parsedScope.data : null;
  if (scope) notes.push(recordScopeLine(scope));
  if (!final) notes.push(UNFINISHED_NOTE);
  if (checks.some((e) => e.type === "text_unchecked")) notes.push(TEXT_UNCHECKED_NOTE);
  const ai = aiUsed(input.work ?? []);
  if (input.work === null) notes.push(AI_UNREAD_COPY);
  else if (ai.length === 0) notes.push(NO_AI_COPY);
  const head = { question: input.question, matterName: input.matterName, askedOn: input.askedAt ? dayIn(input.timeZone)(input.askedAt) : null, aiUsed: ai };

  if (isGeneralAnswer(answer)) {
    const written = (answer.writtenFrom?.length ?? 0) > 0;
    notes.unshift(written ? WRITTEN_NOTE : GENERAL_NOTE);
    const text: DefenseStatement = {
      section: "Answer",
      text: scope ? holdAbsence(answer.text, scope).text : answer.text,
      source: null,
      approval: null,
      ...UNCHECKED(written ? `${generalAnswerLabel(answer)}.` : `${NOT_IN_RECORD_COPY}: general knowledge.`),
    };
    return { ...head, statements: [text, ...mentionRows(checks)], nextStep: null, notes };
  }

  const facts = input.facts === null ? null : new Map(input.facts.map((f) => [f.id, f]));
  if (facts === null && [...answer.why, ...answer.missing].some((it) => it.source.kind === "fact")) notes.push(FACTS_UNREAD_NOTE);
  const sourceCheck = (item: "why" | "missing", index: number) =>
    checks.find((e): e is Extract<CheckEvent, { type: "source" }> => e.type === "source" && e.item === item && e.index === index);
  const rows = (items: Answer["why"] | Answer["missing"], item: "why" | "missing"): DefenseStatement[] =>
    items.map((it, i) => ({
      section: item === "why" ? "Why" : "What may be missing",
      text: "point" in it ? it.point : it.flag,
      ...sourceRow(it.source, sourceCheck(item, i), final, facts, input.askedAt, input.origin, input.pages, dayIn(input.timeZone)),
    }));
  const why = rows(answer.why, "why").map((st) => absenceHeld(st, scope));
  const missing = rows(answer.missing, "missing").map((st) => absenceHeld(st, scope));
  const bottom: DefenseStatement = {
    section: "Bottom line",
    text: answer.bottomLine,
    source: null,
    approval: null,
    status: bottomLineStatus(why),
    reason: why.length === 0 ? "No reason with a source was given." : "As strong as the weakest reason below.",
  };
  return {
    ...head,
    statements: [absenceHeld(bottom, scope), ...why, ...missing, ...mentionRows(checks)],
    nextStep: (scope && answer.nextStep ? holdAbsence(answer.nextStep, scope).text : answer.nextStep) || null,
    notes,
  };
}

/**
 * A statement that says something isn't in the records (D, Slice 5). From search alone it is held back, as on the
 * answer; under a review that covered every page it is kept, and is never more than Unverified: nothing checks
 * absence yet.
 */
function absenceHeld(st: DefenseStatement, scope: RecordScope | null): DefenseStatement {
  if (!scope || !isAbsenceClaim(st.text)) return st;
  if (absenceVerdict(scope) === "withheld") {
    return { ...st, text: "(held back)", source: null, approval: null, status: "Unverified", reason: absenceWithheldCopy(scope) };
  }
  return st.status === "Verified" ? { ...st, status: "Unverified", reason: ABSENCE_UNCHECKED_COPY } : { ...st, reason: `${st.reason} ${ABSENCE_UNCHECKED_COPY}` };
}

/** The report's record citations, each once, in the order the report gives them. */
export function reportCitations(r: DefenseReport): PortableCitation[] {
  const seen = new Set<string>();
  return r.statements.flatMap((s) => {
    const c = s.source?.citation;
    if (!c || seen.has(`${c.link}\n${c.quote}`)) return [];
    seen.add(`${c.link}\n${c.quote}`);
    return [c];
  });
}

/**
 * The report's record citations as a spreadsheet file's text; null when it cites no record, or when the app's own
 * address isn't known here, so a link would open nothing once it left the app.
 */
export function reportCitationsCsv(r: DefenseReport): string | null {
  const all = reportCitations(r);
  return all.length > 0 && all.every((c) => /^https?:\/\//.test(c.link)) ? citationsCsv(all) : null;
}

/** The report as plain text, for copying into an email or a memo. */
export function defenseReportText(r: DefenseReport): string {
  const lines = [DEFENSE_TITLE, `Question: ${r.question}`];
  if (r.matterName) lines.push(`Matter: ${r.matterName}`);
  if (r.askedOn) lines.push(`Asked: ${r.askedOn}`);
  lines.push("");
  for (const s of r.statements) {
    lines.push(`${s.section}: ${s.text}`, `  Status: ${s.status}. ${s.reason}`);
    // A record quote is written by the one citation serializer, the same line "Copy citation" gives in chat.
    if (s.source?.citation) lines.push(`  Source: ${citationText(s.source.citation)}`);
    else if (s.source) lines.push(`  Source: ${s.source.label}${s.source.quote ? `: "${s.source.quote}"` : ""}${s.source.href ? ` ${s.source.href}` : ""}`);
    if (s.approval) lines.push(`  ${s.approval}`);
  }
  if (r.nextStep) lines.push("", `Next step: ${r.nextStep}`);
  lines.push("", `AI used: ${r.aiUsed.length ? r.aiUsed.map((a) => `${a.label} (${a.calls})`).join(", ") : "none recorded"}`);
  for (const n of r.notes) lines.push(n);
  lines.push("", NOT_A_CITATOR);
  return lines.join("\n");
}
