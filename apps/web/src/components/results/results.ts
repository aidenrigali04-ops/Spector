import type { StatusKind } from "@/components/ui/status-badge";
import type { RunPhase } from "@/lib/run-ui";
import {
  CHECK_KINDS,
  citationStatusWord,
  decidingReason,
  isPartlyVerified,
  statusWord,
  wordDiff,
  type CheckKind,
  type CitationView,
  type DiffPart,
  type RunView,
  type StatusWord,
} from "@spector/core";

/**
 * The pure parts of the results: how a citation's status reads, the answer card's bottom line and
 * problem list, where each citation sits in the document's text, the compared passage and the
 * misquote difference. Browser-safe, free of React, tested on its own.
 */

/** What a citation shows: one of the five status words, or a run state while it has no badge. */
export type ResultKind = StatusKind | "pending" | "unfinished";

export interface ResultStatus {
  kind: ResultKind;
  /** The word shown, e.g. "Verified", "Mismatch", "Checking". */
  word: string;
  /** A second line under the word, e.g. "Overruled-or-questioned check not run". */
  note?: string;
}

export const PENDING_WORD = "Checking";
export const UNFINISHED_WORD = "Not finished";
export const PARTLY_VERIFIED_NOTE = "Overruled-or-questioned check not run";

const KIND_OF_WORD: Record<StatusWord, StatusKind> = {
  Verified: "verified",
  "Needs review": "review",
  "Not found": "not_found",
  Mismatch: "mismatch",
  Unchecked: "unchecked",
};

/**
 * Partly verified, shown as "Verified": core's `isPartlyVerified`, narrowed to the one case where the only
 * check that didn't run is the overruled-or-questioned (treatment) check. Any other check out of coverage
 * (pin cite, quote…) keeps core's own word, Unchecked.
 */
export function isVerifiedButTreatmentNotRun(c: CitationView): boolean {
  if (!isPartlyVerified(c) || c.checks.treatment?.outcome !== "out_of_coverage") return false;
  return CHECK_KINDS.every((k) => k === "treatment" || c.checks[k]?.outcome !== "out_of_coverage");
}

/**
 * A citation's status: core's status word, except that a citation whose only unrun check is the
 * overruled-or-questioned check reads "Verified" with that on a second line. `settled`: the run is over,
 * so a citation with no badge will not get one ("Not finished").
 */
export function resultStatus(c: CitationView, settled: boolean): ResultStatus {
  if (c.badge === undefined)
    return settled
      ? { kind: "unfinished", word: UNFINISHED_WORD }
      : { kind: "pending", word: PENDING_WORD };
  if (isVerifiedButTreatmentNotRun(c))
    return { kind: "verified", word: statusWord("verified", []), note: PARTLY_VERIFIED_NOTE };
  const word = citationStatusWord(c)!;
  return { kind: KIND_OF_WORD[word], word };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * The answer card's bottom line, one or two sentences: "12 of 14 citations verified. 2 need attention."
 * Partly verified citations count as verified. A run that stopped says "Not finished." first.
 */
export function bottomLine(view: RunView, settled: boolean): string {
  const total = view.citations.length;
  const kinds = view.citations.map((c) => resultStatus(c, settled).kind);
  const count = (...ks: ResultKind[]) => kinds.filter((k) => ks.includes(k)).length;

  if (view.status !== "done") {
    if (total === 0) return "Not finished.";
    const checked = total - count("pending", "unfinished");
    return `Not finished. ${checked} of ${total} ${plural(total, "citation", "citations")} checked before it stopped.`;
  }
  if (total === 0) return "No citations found.";

  const verified = count("verified");
  const attention = count("not_found", "mismatch", "review");
  const unchecked = count("unchecked");
  const unfinished = count("pending", "unfinished");
  const rest = [
    attention > 0 ? `${attention} ${plural(attention, "needs", "need")} attention` : null,
    unchecked > 0 ? `${unchecked} unchecked` : null,
    unfinished > 0 ? `${unfinished} not finished` : null,
  ].filter((p): p is string => p !== null);
  const first = `${verified} of ${total} ${plural(total, "citation", "citations")} verified.`;
  return rest.length ? `${first} ${rest.join(", ")}.` : first;
}

const SEVERITY: Partial<Record<ResultKind, number>> = { not_found: 0, mismatch: 1, review: 2 };

/** What needs attention: Not found, then Mismatch, then Needs review, each in found order. */
export function attentionCitations(view: RunView): CitationView[] {
  return view.citations
    .map((c, i) => ({ c, i, rank: SEVERITY[resultStatus(c, true).kind] }))
    .filter((x): x is { c: CitationView; i: number; rank: number } => x.rank !== undefined)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.c);
}

/** The result strip's order: problems first, most serious first, then Unchecked, then Verified. */
export const STRIP_ORDER: readonly StatusKind[] = [
  "not_found",
  "mismatch",
  "review",
  "unchecked",
  "verified",
];

export interface ResultStrip {
  total: number;
  /** One per status that has a count, in `STRIP_ORDER`. */
  items: { kind: StatusKind; count: number }[];
  /** Citations without a result: "checking" while the run goes, "not finished" once it is over. */
  pending: { count: number; word: "checking" | "not finished" } | null;
  /** The strip in one sentence, for the bar's label: "11 citations: 2 Not found, 6 Verified, 3 checking". */
  text: string;
}

/** The count per result for the run card's strip and bar, using the status words as they are. */
export function resultStrip(view: RunView, phase: RunPhase): ResultStrip {
  const over = phase === "done" || phase === "incomplete";
  const kinds = view.citations.map((c) => resultStatus(c, over).kind);
  const total = kinds.length;
  const items = STRIP_ORDER.map((kind) => ({
    kind,
    count: kinds.filter((k) => k === kind).length,
  })).filter((i) => i.count > 0);
  const waiting = kinds.filter((k) => k === "pending" || k === "unfinished").length;
  const pending =
    waiting > 0
      ? { count: waiting, word: over ? ("not finished" as const) : ("checking" as const) }
      : null;
  const parts = [
    ...items.map((i) => `${i.count} ${STATUS_LABEL[i.kind]}`),
    ...(pending ? [`${pending.count} ${pending.word}`] : []),
  ];
  const head = `${total} ${plural(total, "citation", "citations")}`;
  return { total, items, pending, text: parts.length ? `${head}: ${parts.join(", ")}` : head };
}

const STATUS_LABEL = Object.fromEntries(
  Object.entries(KIND_OF_WORD).map(([word, kind]) => [kind, word]),
) as Record<StatusKind, StatusWord>;

/** How many problems the answer card lists before "More". */
export const ATTENTION_SHOWN = 3;

/** "Palsgraf v. Long Island R.R. Co., 248 N.Y. 339, 344" → "Palsgraf, 248 N.Y. at 344". */
export function shortCite(raw: string): string {
  const m = /^(.+?)\sv\.\s.+?,\s(\d+)\s(.+?)\s(\d+)(?:,\s(\d+))?/.exec(raw);
  if (!m) return raw;
  const [, party, vol, reporter, page, pin] = m;
  return pin ? `${party}, ${vol} ${reporter} at ${pin}` : `${party}, ${vol} ${reporter} ${page}`;
}

/**
 * The case name as the document cites it: "Federal Insurance v. Safenet, Inc., 817 F. Supp. 2d 290" →
 * "Federal Insurance v. Safenet, Inc.". The whole citation when it has no "v." name.
 */
export function caseName(raw: string): string {
  return /^(.+?\sv\.\s.+?),\s*\d/.exec(raw)?.[1] ?? raw;
}

/** One sentence for the hover card and the problem row: why the citation got its status. */
export function citationReason(c: CitationView, settled: boolean): string {
  const status = resultStatus(c, settled);
  if (status.kind === "pending") return "Spector is still checking this citation.";
  if (status.kind === "unfinished") return "The check stopped before this citation was finished.";
  return decidingReason(c) ?? "Every check passed.";
}

/** The source text a citation was compared with, and which check compared it. */
export function comparedPassage(c: CitationView): { kind: CheckKind; text: string } | null {
  // The deciding check's passage first, then the quote, then what was read for support.
  const order: CheckKind[] = [...CHECK_KINDS].sort((a, b) => rank(c, b) - rank(c, a));
  for (const kind of order) {
    const text = c.checks[kind]?.evidenceText?.trim();
    if (text) return { kind, text };
  }
  return null;
}

function rank(c: CitationView, kind: CheckKind): number {
  const outcome = c.checks[kind]?.outcome;
  const base = outcome === "fail" ? 30 : outcome === "warn" || outcome === "uncertain" ? 20 : 0;
  return base + (kind === "quote_fidelity" ? 2 : kind === "proposition_support" ? 1 : 0);
}

/**
 * The word-level difference for a misquote (the quote check didn't pass and has both texts), from the
 * opinion to the document's quote: "removed" words are in the opinion but not the quote, "added" words are
 * in the quote but not the opinion. Null when there is no misquote to show.
 */
export function misquoteDiff(c: CitationView): DiffPart[] | null {
  const q = c.checks.quote_fidelity;
  if (!q || q.outcome === "pass" || q.outcome === "not_applicable") return null;
  const quoted = q.quotedText ?? c.quotedText;
  if (!q.evidenceText || !quoted) return null;
  const parts = wordDiff(q.evidenceText, quoted);
  return parts.some((p) => p.op !== "same") ? parts : null;
}

function formatDay(iso: string): string | null {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * When and where the overruled-or-questioned (treatment) check looked, only when it finished (passed,
 * warned or failed) and its reason states the date it was checked "as of". No fallback date: a check that
 * didn't finish, or doesn't say, shows none. The source is CourtListener's citation index, plus the Library
 * of Congress table for Supreme Court cases (the engine's reason names that list).
 */
export function treatmentProvenance(c: CitationView): { date: string; source: string } | null {
  const t = c.checks.treatment;
  if (!t || (t.outcome !== "pass" && t.outcome !== "warn" && t.outcome !== "fail")) return null;
  // The structured status, when the run carries one; older runs are read from the reason's wording.
  const asOf = t.treatment?.asOf ?? /as of (\d{4}-\d{2}-\d{2})/.exec(t.reason)?.[1];
  const date = asOf ? formatDay(asOf) : null;
  if (!date) return null;
  const loc = t.treatment
    ? t.treatment.sources.includes("loc_table")
    : /list of overruled decisions|Library of Congress/i.test(t.reason);
  return {
    date,
    source: loc
      ? "Library of Congress table of overruled decisions, CourtListener"
      : "CourtListener",
  };
}

/**
 * The hover card should carry the citator statement: the result says something about treatment (every
 * check passed, the treatment check decided it, or it didn't run).
 */
export function speaksToTreatment(c: CitationView, settled: boolean): boolean {
  const status = resultStatus(c, settled);
  if (status.kind === "pending" || status.kind === "unfinished") return false;
  if (status.kind === "verified") return true;
  const t = c.checks.treatment?.reason;
  const reason = citationReason(c, settled);
  return Boolean(t && reason.includes(t));
}

export type DocumentSegment = { text: string } | { text: string; citation: CitationView };

/**
 * The document's text cut into plain runs and citations, each citation at the first place its text
 * appears after the previous one. Citations whose text isn't found are returned in `unplaced`.
 */
export function locateCitations(
  text: string,
  citations: readonly CitationView[],
): { segments: DocumentSegment[]; unplaced: CitationView[] } {
  const found: { start: number; end: number; citation: CitationView }[] = [];
  const unplaced: CitationView[] = [];
  let cursor = 0;
  for (const c of citations) {
    const raw = c.rawText.trim();
    let at = raw ? text.indexOf(raw, cursor) : -1;
    // Out of order in the text: look again from the start, without overlapping one already placed.
    if (at < 0 && raw) {
      at = text.indexOf(raw);
      while (at >= 0 && found.some((f) => at < f.end && at + raw.length > f.start))
        at = text.indexOf(raw, at + 1);
    }
    if (at < 0) {
      unplaced.push(c);
      continue;
    }
    found.push({ start: at, end: at + raw.length, citation: c });
    cursor = at + raw.length;
  }
  found.sort((a, b) => a.start - b.start);
  const segments: DocumentSegment[] = [];
  let pos = 0;
  for (const f of found) {
    if (f.start > pos) segments.push({ text: text.slice(pos, f.start) });
    segments.push({ text: text.slice(f.start, f.end), citation: f.citation });
    pos = f.end;
  }
  if (pos < text.length) segments.push({ text: text.slice(pos) });
  return { segments, unplaced };
}

/** "Pasted text · 412 words · Quick", "brief.pdf · Thorough": what the person sent, said once. */
export function sentLine({
  name,
  pasted,
  size,
  text,
  mode,
}: {
  name: string;
  pasted: boolean;
  size: string;
  text: string | null;
  mode: string;
}): string {
  if (!pasted) return `${name} · ${mode}`;
  const words = text ? text.trim().split(/\s+/).filter(Boolean).length : null;
  const amount =
    words !== null ? `${words.toLocaleString("en-US")} ${words === 1 ? "word" : "words"}` : size;
  // A check reopened at its address has neither its text nor its size: the part is left out.
  return [name, amount, mode].filter(Boolean).join(" · ");
}
