import { purposeLabel } from "@/lib/ai-purposes";
import {
  ChatAnswer,
  citationStatusWord,
  isGeneralAnswer,
  NOT_A_CITATOR,
  NOT_IN_RECORD_COPY,
  recordSpanHref,
  recordSpanLabel,
  type Answer,
  type ChatEvent,
  type CheckResult,
  type CitationView,
  type QuoteResult,
  type SourceRef,
} from "@spector/core";

/**
 * The Defense Report of one chat answer (PLAN §0): each statement with its source, the check run on it, its
 * status and any approval, and the AI used. Pure and browser-safe; the print page reads from here. A status is
 * never better than what was checked: a source nothing checked is Unverified, and a record quote found on its
 * page in code is Needs review until a support review passes it.
 */

export type DefenseStatus = "Verified" | "Needs review" | "Fails" | "Unverified";

export interface DefenseSource {
  label: string;
  quote: string | null;
  /** A link that opens the source (a record's page with the passage highlighted), absolute. */
  href: string | null;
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
  askedAt: string | null;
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
}

export interface DefenseInput {
  question: string;
  matterName: string | null;
  askedAt: string | null;
  /** The stored answer message's content. */
  content: unknown;
  facts: readonly DefenseFact[];
  /** The work log's rows for this answer (its purposes); null when they couldn't be read. */
  work: readonly { purpose: string }[] | null;
  /** The site's origin, for absolute links. */
  origin: string;
}

type CheckEvent = Extract<ChatEvent, { type: "source" | "mention" | "text_unchecked" }>;

export const DEFENSE_TITLE = "Defense Report";
const NO_AI_COPY = "No AI calls are recorded for this answer.";
const AI_UNREAD_COPY = "Spector couldn't read this answer's AI calls. Open the report again to retry.";
const UNFINISHED_NOTE = "Some checks had not finished when this answer was saved; those statements are Unverified.";
const GENERAL_NOTE = "This answer is from general knowledge, not from the matter's record.";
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

const QUOTE: Record<QuoteResult, { status: DefenseStatus; reason: string }> = {
  exact: { status: "Verified", reason: "The quote matches the document word for word." },
  exact_with_alterations: {
    status: "Verified",
    reason: "The quote matches the document once its own brackets and ellipses are allowed for.",
  },
  mismatch: { status: "Fails", reason: "The quote's words differ from the document." },
  not_found: { status: "Fails", reason: "The quote isn't in the document." },
};

/** A case citation's status, from its checked badge. */
function citationStatus(c: CitationView | null): { status: DefenseStatus; reason: string } {
  const word = c ? citationStatusWord(c) : null;
  switch (word) {
    case "Verified":
      return { status: "Verified", reason: "The case was found and its checks passed." };
    case "Needs review":
      return { status: "Needs review", reason: "The case was found; a check needs a lawyer's look." };
    case "Not found":
      return { status: "Fails", reason: "The case couldn't be found." };
    case "Mismatch":
      return { status: "Fails", reason: "The case was found but doesn't match what the answer says of it." };
    default:
      return { status: "Unverified", reason: "The case couldn't be checked." };
  }
}

const RECORD_PLACED = "The quote is on this page word for word, found in code.";

/** A placed record quote's status from its support review. Without one it stays Needs review, never better. */
function recordSupport(support: CheckResult | null | undefined, final: boolean): { status: DefenseStatus; reason: string } {
  if (!support) {
    const pending = support === undefined && !final;
    return { status: "Needs review", reason: `${RECORD_PLACED} ${pending ? "Its support is still being checked." : "Whether it supports the point hasn't been checked."}` };
  }
  switch (support.outcome) {
    case "pass":
      return { status: "Verified", reason: `${RECORD_PLACED} ${support.reason}` };
    case "fail":
      return { status: "Fails", reason: support.reason };
    case "warn":
    case "uncertain":
      return { status: "Needs review", reason: support.reason };
    default:
      return { status: "Needs review", reason: `${RECORD_PLACED} Whether it supports the point hasn't been checked.` };
  }
}

const UNCHECKED = (reason: string) => ({ status: "Unverified" as const, reason });

function sourceRow(
  source: SourceRef,
  check: Extract<CheckEvent, { type: "source" }> | undefined,
  final: boolean,
  facts: ReadonlyMap<string, DefenseFact>,
  origin: string,
): Pick<DefenseStatement, "source" | "status" | "reason" | "approval"> {
  const none = { source: null, approval: null };
  switch (source.kind) {
    case "record":
      if (!source.span) return { ...none, ...UNCHECKED(`${NOT_IN_RECORD_COPY}: the quote wasn't found on the page.`) };
      return {
        source: { label: recordSpanLabel(source.span), quote: source.quote, href: `${origin}${recordSpanHref(source.span)}` },
        approval: null,
        ...recordSupport(check?.support, final),
      };
    case "document": {
      const src = { label: "The chat's document", quote: source.quote, href: null };
      if (!check) return { source: src, approval: null, ...UNCHECKED(final ? "The quote's check didn't finish." : "The quote is still being checked.") };
      return { source: src, approval: null, ...(check.quote ? QUOTE[check.quote] : UNCHECKED("The quote couldn't be checked.")) };
    }
    case "case": {
      const src = { label: source.citation, quote: source.quote, href: null };
      if (!check) return { source: src, approval: null, ...UNCHECKED(final ? "The case's check didn't finish." : "The case is still being checked.") };
      return { source: src, approval: null, ...citationStatus(check.citation) };
    }
    case "fact": {
      const fact = facts.get(source.factId);
      if (!fact) return { ...none, ...UNCHECKED("The fact is no longer on the matter's fact sheet.") };
      return {
        source: { label: `Fact sheet: ${fact.label}`, quote: fact.value, href: null },
        status: "Verified",
        reason: "On the matter's fact sheet, approved by a member.",
        approval: `Approved by ${fact.approvedByName || "a member"} on ${fact.createdAt.slice(0, 10)}`,
      };
    }
    case "check":
      return { source: { label: "A filed check", quote: null, href: null }, approval: null, ...UNCHECKED("Its own report shows that check's results.") };
    case "help":
      return { source: { label: "Spector's help", quote: null, href: null }, approval: null, ...UNCHECKED("From Spector's help, not the record.") };
    case "none":
      return { ...none, ...UNCHECKED(`${NOT_IN_RECORD_COPY}: Spector can't establish this from the record.`) };
  }
}

const RANK: Record<DefenseStatus, number> = { Verified: 0, "Needs review": 1, Unverified: 2, Fails: 3 };

/** The bottom line stands on its reasons: it is as strong as the weakest of them, and Unverified with none. */
function bottomLineStatus(why: readonly DefenseStatement[]): DefenseStatus {
  if (why.length === 0) return "Unverified";
  return why.reduce<DefenseStatus>((worst, s) => (RANK[s.status] > RANK[worst] ? s.status : worst), "Verified");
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
  if (!final) notes.push(UNFINISHED_NOTE);
  if (checks.some((e) => e.type === "text_unchecked")) notes.push(TEXT_UNCHECKED_NOTE);
  const ai = aiUsed(input.work ?? []);
  if (input.work === null) notes.push(AI_UNREAD_COPY);
  else if (ai.length === 0) notes.push(NO_AI_COPY);
  const head = { question: input.question, matterName: input.matterName, askedAt: input.askedAt, aiUsed: ai };

  if (isGeneralAnswer(answer)) {
    notes.unshift(GENERAL_NOTE);
    const text: DefenseStatement = {
      section: "Answer",
      text: answer.text,
      source: null,
      approval: null,
      ...UNCHECKED(`${NOT_IN_RECORD_COPY}: general knowledge.`),
    };
    return { ...head, statements: [text, ...mentionRows(checks)], nextStep: null, notes };
  }

  const facts = new Map(input.facts.map((f) => [f.id, f]));
  const sourceCheck = (item: "why" | "missing", index: number) =>
    checks.find((e): e is Extract<CheckEvent, { type: "source" }> => e.type === "source" && e.item === item && e.index === index);
  const rows = (items: Answer["why"] | Answer["missing"], item: "why" | "missing"): DefenseStatement[] =>
    items.map((it, i) => ({
      section: item === "why" ? "Why" : "What may be missing",
      text: "point" in it ? it.point : it.flag,
      ...sourceRow(it.source, sourceCheck(item, i), final, facts, input.origin),
    }));
  const why = rows(answer.why, "why");
  const missing = rows(answer.missing, "missing");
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
    statements: [bottom, ...why, ...missing, ...mentionRows(checks)],
    nextStep: answer.nextStep || null,
    notes,
  };
}

/** The report as plain text, for copying into an email or a memo. */
export function defenseReportText(r: DefenseReport): string {
  const lines = [DEFENSE_TITLE, `Question: ${r.question}`];
  if (r.matterName) lines.push(`Matter: ${r.matterName}`);
  if (r.askedAt) lines.push(`Asked: ${r.askedAt.slice(0, 10)}`);
  lines.push("");
  for (const s of r.statements) {
    lines.push(`${s.section}: ${s.text}`, `  Status: ${s.status}. ${s.reason}`);
    if (s.source) lines.push(`  Source: ${s.source.label}${s.source.quote ? `: "${s.source.quote}"` : ""}${s.source.href ? ` ${s.source.href}` : ""}`);
    if (s.approval) lines.push(`  ${s.approval}`);
  }
  if (r.nextStep) lines.push("", `Next step: ${r.nextStep}`);
  lines.push("", `AI used: ${r.aiUsed.length ? r.aiUsed.map((a) => `${a.label} (${a.calls})`).join(", ") : "none recorded"}`);
  for (const n of r.notes) lines.push(n);
  lines.push("", NOT_A_CITATOR);
  return lines.join("\n");
}
