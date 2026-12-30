import type { StatusWord } from "../badge";
import type { QuoteResult } from "../answer";
import type { CheckResult } from "../checks";
import { citedReading, isCitablePage } from "../record-page";

/**
 * How well one statement is supported, decided once and the same way on every surface (D, Slice 2): the chat card,
 * the Defense Report, copied citations and exports. Pure and browser-safe.
 *
 * Every finding about a statement's source is a reason code, and each code belongs to one status. The statement
 * takes the most serious status among its reasons, in this fixed order: Fails (a specific check failed), Needs
 * review (the source changed, is disputed or is doubtful), Unverified (no support, or the check is unavailable),
 * then Verified (only when every reason verifies, for this assertion and this revision). No access is decided
 * before any of this: an item the reader can't open is answered as unknown, with no status at all.
 */

export type SupportStatus = "fails" | "needs_review" | "unverified" | "verified";

/** Each reason code and the status it gives. */
export const SUPPORT_REASONS = {
  quote_mismatch: "fails",
  quote_not_found: "fails",
  case_not_found: "fails",
  case_mismatch: "fails",
  support_failed: "fails",

  /** The source changed after the statement was written from it. */
  source_changed: "needs_review",
  /** Nothing proves which version of the source the statement was written from. */
  version_unproven: "needs_review",
  /** A reviewer disagreed or was unsure. */
  support_unclear: "needs_review",
  /** Placed on its page in code, but nothing has checked that it supports the point. */
  support_unchecked: "needs_review",
  /** The page's text was hard to read (a low-confidence scan), and no one has compared it with the page image. */
  source_doubtful: "needs_review",
  /** Nobody could read the page and a person typed in its text, and no one has compared it with the page image. */
  source_typed: "needs_review",
  /** Nothing shows how well the page was read when the quote was taken. */
  reading_unknown: "needs_review",
  /** A person compared the passage with the page image and found the text differs. */
  reading_disputed: "needs_review",
  /** The quote's words are on its page more than once, and nobody has said which place is meant. */
  passage_ambiguous: "needs_review",
  /** The case was found and a check needs a lawyer's look. */
  case_flagged: "needs_review",
  /** Nobody has decided what kind of statement the fact is. */
  fact_unresolved: "needs_review",
  /** The fact was retired from the fact sheet after the statement was written from it. */
  fact_retired: "needs_review",

  no_source: "unverified",
  /** A record quote code couldn't find on its page. */
  not_placed: "unverified",
  /** The source is gone (a deleted fact). */
  source_missing: "unverified",
  /** The source couldn't be read just now. */
  source_unread: "unverified",
  /** The check doesn't apply or is outside verified coverage. */
  check_unavailable: "unverified",
  check_unfinished: "unverified",
  check_pending: "unverified",
  /** What the client said: nobody has checked it against a source. */
  fact_client_reported: "unverified",
  /** A lawyer's reading, not a sourced fact. */
  fact_interpretation: "unverified",

  quote_matches: "verified",
  support_passed: "verified",
  case_verified: "verified",
  /** A fact a lawyer marked verified, unchanged since before the statement was written from it. */
  fact_current: "verified",
} as const satisfies Record<string, SupportStatus>;

export type SupportReason = keyof typeof SUPPORT_REASONS;

export interface SupportDecision {
  status: SupportStatus;
  /** The reasons that decided the status, in the order given. */
  reasons: SupportReason[];
  /** Whether a lawyer has to look before relying on it: Fails or Needs review. */
  reviewNeeded: boolean;
}

/** The fixed order: the first status any reason has wins. */
export const SUPPORT_ORDER: readonly SupportStatus[] = ["fails", "needs_review", "unverified", "verified"];

/** The status of a statement from every reason found about its source. No reason at all is Unverified (no support). */
export function decideSupport(reasons: readonly SupportReason[]): SupportDecision {
  const given = reasons.length > 0 ? [...new Set(reasons)] : (["no_source"] as SupportReason[]);
  const status = SUPPORT_ORDER.find((s) => given.some((r) => SUPPORT_REASONS[r] === s))!;
  return {
    status,
    reasons: given.filter((r) => SUPPORT_REASONS[r] === status),
    reviewNeeded: status === "fails" || status === "needs_review",
  };
}

/**
 * Which version of a fact a statement stands on. `current`: unchanged since before the statement was written;
 * `changed`: changed since; `unproven`: nothing shows which version it read (no time for the statement, or a fact
 * newer than it); `missing`: deleted; `unread`: the fact sheet couldn't be read.
 */
export type FactVersion = "current" | "changed" | "retired" | "unproven" | "missing" | "unread";

/** What kind of statement a fact is (D, Slice 4). Only `verified` is a lawyer's decision that a source backs it. */
export const FACT_LABELS = ["verified", "client_reported", "attorney_interpretation", "unresolved"] as const;
export type FactLabel = (typeof FACT_LABELS)[number];
export const FACT_LABEL_WORDS: Record<FactLabel, string> = {
  verified: "Verified fact",
  client_reported: "Client-reported",
  attorney_interpretation: "Attorney interpretation",
  unresolved: "Unresolved",
};

/** A fact as it stands now, for `factStanding`. `versionIds`: every version it has had. */
export interface FactNow {
  versionId: string;
  retired: boolean;
  createdAt: string;
  updatedAt: string | null;
  versionIds: readonly string[];
}

/**
 * Which version of a fact a statement stands on. A statement that names its version is `current` only while that
 * is still the fact's newest; an older one is `changed` (or `retired`), and a version the fact never had proves
 * nothing. A statement from before versions were kept falls back to the time rule (`factVersion`).
 */
export function factStanding(
  ref: { versionId?: string | undefined },
  fact: FactNow | null | undefined,
  askedAt: string | null,
): Exclude<FactVersion, "unread"> {
  if (!fact) return "missing";
  if (fact.retired) return "retired";
  if (ref.versionId === undefined) return factVersion(fact, askedAt);
  if (ref.versionId === fact.versionId) return "current";
  return fact.versionIds.includes(ref.versionId) ? "changed" : "unproven";
}

/**
 * How long before its question is saved an answer may have read the fact sheet: a fact changed in that time may
 * have been read before or after the change, so it is never taken as the version the answer used.
 */
export const FACT_READ_GRACE_MS = 30_000;

/**
 * A fact's version against the time its statement's question was asked. Only a fact whose last change (or, never
 * changed, its creation) is clearly before the question proves its current value is the one the answer read; any
 * doubt is never resolved in the fact's favour.
 */
export function factVersion(
  fact: { createdAt: string; updatedAt: string | null } | null | undefined,
  askedAt: string | null,
): Exclude<FactVersion, "unread"> {
  if (!fact) return "missing";
  const asked = askedAt === null ? NaN : Date.parse(askedAt);
  const created = Date.parse(fact.createdAt);
  if (Number.isNaN(asked) || Number.isNaN(created) || created > asked) return "unproven";
  if (fact.updatedAt === null) return "current";
  const updated = Date.parse(fact.updatedAt);
  if (Number.isNaN(updated)) return "unproven";
  return updated < asked - FACT_READ_GRACE_MS ? "current" : "changed";
}

/**
 * How far a record page's text can be trusted for one quote (D, Slice 3).
 * - `quality`: how the page was read when the quote was taken; null when nothing recorded it.
 * - `changed`: the page's text was corrected since, so the quote's offsets and its review are for an older reading.
 * - `compared`: a person's comparison of this passage with the page image, for this exact reading; null with none.
 */
export interface RecordReading {
  quality: "ok" | "low_confidence" | null;
  /** A person typed in the page's text, because nobody could read the page. */
  typed?: boolean;
  changed?: boolean;
  compared?: "matches" | "differs" | null;
  /** The page is no longer there to open (its record was removed). */
  missing?: boolean;
  /** The page couldn't be read just now: never taken as unchanged. */
  unread?: boolean;
  /** The quote's words are on the page more than once and nobody has said which place is meant (D, Slice 6). */
  ambiguous?: boolean;
}

/** What a stored span says of its page's reading, before anything newer is looked up. */
export function spanReading(span: { quality?: "ok" | "low_confidence" | undefined; typed?: boolean | undefined; places?: number | undefined }): RecordReading {
  // Placed among several places holding the same words: nobody has yet said which is meant.
  return { quality: span.quality ?? null, ...(span.typed ? { typed: true } : {}), ...(span.places && span.places > 1 ? { ambiguous: true } : {}) };
}

/**
 * The reasons a page's reading adds to a quote's own. A corrected page comes first (nothing about the old text
 * holds), then what a person found against the image, then the reading itself. A clear reading adds nothing, and
 * a person's "matches" adds nothing either: it removes the doubt, and the support review still decides.
 */
export function readingReasons(r: RecordReading): SupportReason[] {
  if (r.missing) return ["source_missing"];
  if (r.unread) return ["source_unread"];
  if (r.changed) return ["source_changed"];
  // Which place is meant is its own question: a clear reading, or a person's "matches", doesn't answer it.
  const where: SupportReason[] = r.ambiguous ? ["passage_ambiguous"] : [];
  if (r.compared === "differs") return ["reading_disputed", ...where];
  if (r.compared === "matches") return where;
  if (r.typed) return ["source_typed", ...where];
  if (r.quality === "low_confidence") return ["source_doubtful", ...where];
  if (r.quality === null) return ["reading_unknown", ...where];
  return where;
}

/** A record page as it reads now: its reading, and people's comparisons of that reading with the image, newest first. */
export interface PageNow {
  quality: string;
  revision: number;
  /** The number printed on it, when it's known. */
  printedPage?: string | null;
  comparisons: readonly { start: number; end: number; outcome: "matches" | "differs" }[];
  /**
   * The quotes looked up on this page whose words are there more than once (D, Slice 6): where the quote was
   * placed, how many places hold the same words, and the place a member said is meant (null while nobody has).
   */
  repeats?: readonly PageRepeat[];
}

export interface PageRepeat {
  start: number;
  end: number;
  of: number;
  picked: { start: number; end: number } | null;
}

/** The place a member said a repeated quote means, when it isn't where the quote was first placed. */
export function pickedPlace(span: { start: number; end: number }, page: PageNow | null | "unread" | undefined): { start: number; end: number } | null {
  if (!page || page === "unread") return null;
  return page.repeats?.find((r) => r.start === span.start && r.end === span.end)?.picked ?? null;
}

/**
 * A stored quote's reading against its page as it is now. `page` is undefined when nothing was looked up (an
 * answer still on screen from its own stream): the span speaks for itself. It is null when the lookup found no
 * such page, and "unread" when the lookup failed.
 *
 * A span stored before readings were numbered names no revision. A page still on its first reading has never
 * changed, and a page's quality changes only when somebody types in a page that had no text to quote, so both are
 * proven for that span; on a corrected page nothing proves
 * which text the span was taken from, and it reads as changed. A comparison counts only when it is of the current
 * reading: a "matches" when it covers the whole quote, a "differs" when it touches any part of it. The newest decides.
 */
export function readingNow(
  span: { start: number; end: number; quality?: "ok" | "low_confidence" | undefined; typed?: boolean | undefined; revision?: number | undefined; places?: number | undefined },
  page: PageNow | null | "unread" | undefined,
): RecordReading {
  const stored = spanReading(span);
  if (page === undefined) return stored;
  if (page === "unread") return { ...stored, unread: true };
  if (page === null) return { ...stored, missing: true };
  // A span newer than the lookup (an answer written after the page was last read here) speaks for itself.
  if (span.revision !== undefined && span.revision > page.revision) return stored;
  const revision = span.revision ?? (page.revision === 1 ? 1 : null);
  if (revision !== page.revision) return { ...stored, changed: true };
  // Of the same reading, so the page can say what a span stored without it doesn't.
  const { quality, typed } = stored.quality === null && isCitablePage(page.quality) ? citedReading(page.quality) : stored;
  // Newest first: a "matches" must cover the whole quote to count; a "differs" counts when it touches any of it.
  const deciding = page.comparisons.find((c) =>
    c.outcome === "matches" ? c.start <= span.start && c.end >= span.end : c.start < span.end && c.end > span.start,
  );
  const repeat = page.repeats?.find((r) => r.start === span.start && r.end === span.end);
  // With no repeats looked up for this page, the span's own count still speaks.
  const ambiguous = repeat ? !repeat.picked : page.repeats === undefined && (span.places ?? 0) > 1;
  return { quality, ...(typed ? { typed } : {}), compared: deciding?.outcome ?? null, ...(ambiguous ? { ambiguous: true } : {}) };
}

/**
 * Whether somebody found a page's text to differ from its image and nobody has settled it: a newer "matches" over all of
 * what differed does, and so does a correction, which starts the page with no comparisons. `comparisons` are the newest first.
 */
export function pageDisputed(comparisons: PageNow["comparisons"]): boolean {
  return comparisons.some((c, i) => c.outcome === "differs" && !comparisons.slice(0, i).some((m) => m.outcome === "matches" && m.start <= c.start && m.end >= c.end));
}

/** A stored span as it's cited today: its page may have got its printed number since the quote was taken. */
export function spanNow<S extends { printedPage?: string | undefined }>(span: S, page: PageNow | null | "unread" | undefined): S {
  const printed = page && page !== "unread" ? page.printedPage : null;
  return printed ? { ...span, printedPage: printed } : span;
}

/** The key a page is looked up by, for a span on it. */
export const pageKey = (s: { fileId: string; page: number }) => `${s.fileId}:${s.page}`;

/** What is known about one statement's source, before it is decided. */
export type SupportEvidence =
  /**
   * A record quote: `support` is its review, null when it couldn't finish, undefined when there is none (yet);
   * `reading` is how far the page's text can be trusted, which caps the status whatever the review said.
   */
  | { kind: "record"; placed: boolean; support: CheckResult | null | undefined; reading: RecordReading }
  /** A quote checked against the chat's document: undefined while no check has arrived. */
  | { kind: "quote"; result: QuoteResult | null | undefined; final: boolean }
  /** A case: its checked status word, null when it couldn't be checked, undefined while no check has arrived. */
  | { kind: "case"; word: StatusWord | null | undefined; final: boolean }
  /** A fact: `label` is what kind of statement it is, which decides the status once the version is the one read. */
  | { kind: "fact"; version: FactVersion; label: FactLabel }
  /** Not from the record, a filed check, or Spector's help: nothing to verify it against here. */
  | { kind: "none" };

const SUPPORT_OUTCOME: Record<CheckResult["outcome"], SupportReason> = {
  pass: "support_passed",
  fail: "support_failed",
  warn: "support_unclear",
  uncertain: "support_unclear",
  not_applicable: "check_unavailable",
  out_of_coverage: "check_unavailable",
};

const QUOTE_RESULT: Record<QuoteResult, SupportReason> = {
  exact: "quote_matches",
  exact_with_alterations: "quote_matches",
  mismatch: "quote_mismatch",
  not_found: "quote_not_found",
};

const CASE_WORD: Record<StatusWord, SupportReason> = {
  Verified: "case_verified",
  "Needs review": "case_flagged",
  "Not found": "case_not_found",
  Mismatch: "case_mismatch",
  Unchecked: "check_unavailable",
};

const FACT_LABEL: Record<FactLabel, SupportReason> = {
  verified: "fact_current",
  client_reported: "fact_client_reported",
  attorney_interpretation: "fact_interpretation",
  unresolved: "fact_unresolved",
};

const FACT: Record<FactVersion, SupportReason> = {
  current: "fact_current",
  changed: "source_changed",
  retired: "fact_retired",
  unproven: "version_unproven",
  missing: "source_missing",
  unread: "source_unread",
};

/** The reason codes one source's evidence gives. */
export function supportReasons(e: SupportEvidence): SupportReason[] {
  switch (e.kind) {
    case "record":
      if (!e.placed) return ["not_placed"];
      return [e.support ? SUPPORT_OUTCOME[e.support.outcome] : "support_unchecked", ...readingReasons(e.reading)];
    case "quote":
      if (e.result === undefined) return [e.final ? "check_unfinished" : "check_pending"];
      return [e.result === null ? "check_unavailable" : QUOTE_RESULT[e.result]];
    case "case":
      if (e.word === undefined) return [e.final ? "check_unfinished" : "check_pending"];
      return [e.word === null ? "check_unavailable" : CASE_WORD[e.word]];
    case "fact":
      return [e.version === "current" ? FACT_LABEL[e.label] : FACT[e.version]];
    case "none":
      return ["no_source"];
  }
}

/** One source's evidence, decided. */
export function decideEvidence(e: SupportEvidence): SupportDecision {
  return decideSupport(supportReasons(e));
}
