import type { StatusWord } from "../badge";
import type { QuoteResult } from "../answer";
import type { CheckResult } from "../checks";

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
  /** Nothing shows how well the page was read when the quote was taken. */
  reading_unknown: "needs_review",
  /** A person compared the passage with the page image and found the text differs. */
  reading_disputed: "needs_review",
  /** The case was found and a check needs a lawyer's look. */
  case_flagged: "needs_review",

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

  quote_matches: "verified",
  support_passed: "verified",
  case_verified: "verified",
  /** A fact unchanged since before the statement was written from it. */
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
export type FactVersion = "current" | "changed" | "unproven" | "missing" | "unread";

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
  changed?: boolean;
  compared?: "matches" | "differs" | null;
}

/** What a stored span says of its page's reading, before anything newer is looked up. */
export function spanReading(span: { quality?: "ok" | "low_confidence" | undefined }): RecordReading {
  return { quality: span.quality ?? null };
}

/**
 * The reasons a page's reading adds to a quote's own. A corrected page comes first (nothing about the old text
 * holds), then what a person found against the image, then the reading itself. A clear reading adds nothing, and
 * a person's "matches" adds nothing either: it removes the doubt, and the support review still decides.
 */
export function readingReasons(r: RecordReading): SupportReason[] {
  if (r.changed) return ["source_changed"];
  if (r.compared === "differs") return ["reading_disputed"];
  if (r.compared === "matches") return [];
  if (r.quality === "low_confidence") return ["source_doubtful"];
  if (r.quality === null) return ["reading_unknown"];
  return [];
}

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
  | { kind: "fact"; version: FactVersion }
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

const FACT: Record<FactVersion, SupportReason> = {
  current: "fact_current",
  changed: "source_changed",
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
      return [FACT[e.version]];
    case "none":
      return ["no_source"];
  }
}

/** One source's evidence, decided. */
export function decideEvidence(e: SupportEvidence): SupportDecision {
  return decideSupport(supportReasons(e));
}
