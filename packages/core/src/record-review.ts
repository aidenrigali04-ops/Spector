/**
 * Phase D, slice 5: every page accounted for. Browser-safe rules shared by the review run, the Records tab and the
 * chat answer card.
 *
 * - A review reads every page; search reads the few pages that match best. An answer built from search says so
 *   (`recordScopeLine`).
 * - A claim that something is absent from the records ("no record of prior back pain") can't rest on search: it is
 *   held back unless a finished, current review covered every page (`absenceVerdict`). Even then nothing checks
 *   absence yet, so it stays unchecked, never Verified.
 */

/** Words too common to match a page by (search ignores them too). */
const STOP_WORDS = new Set(
  "about above after again also been before being below between both could does doing down during each from further have having here into itself just more most only other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your".split(
    " ",
  ),
);

/** A question's words that can match a page: lower case, longer than three letters, not a stop word. */
export function questionWords(question: string): string[] {
  return [
    ...new Set(
      question
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length > 3 && !STOP_WORDS.has(w)),
    ),
  ];
}

/**
 * Whether a page holds any of the question's words (a word counts at the start of a longer one, so "pain" finds
 * "painful"). Deterministic: the review reads pages without a model until the AI phases.
 */
export function pageMatchesQuestion(text: string, question: string): boolean {
  const asked = questionWords(question);
  if (asked.length === 0) return false;
  const onPage = new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  return asked.some((w) => onPage.has(w) || [...onPage].some((p) => p.startsWith(w)));
}

/** A review as the scope line needs it. */
export interface ScopeReview {
  id: string;
  /** Finished, with no page pending or failed, and no record filed or removed since. */
  covers: boolean;
  finishedAt: string | null;
}

/** Which pages an answer from the matter's records rests on, stored with the answer. */
export interface RecordScope {
  /** Pages the answer was given to quote from. */
  quoted: number;
  /** Readable pages on the matter's ready records when the answer was written. */
  pages: number;
  /** The matter's newest review then, if any. */
  review: ScopeReview | null;
}

/** Whether a review's counts and staleness let it stand for every page. */
export function reviewCovers(r: {
  status: "running" | "finished";
  counts: { pending: number; failed: number };
  newRecords: number;
  removedRecords: number;
  /** Pages corrected, read or typed in since: the review read, or left out, the page as it was. */
  changedPages: number;
  /** Records that weren't ready when the review started, so their pages were never in it. */
  recordsNotReady: number;
}): boolean {
  return (
    r.status === "finished" &&
    r.counts.pending === 0 &&
    r.counts.failed === 0 &&
    r.newRecords === 0 &&
    r.removedRecords === 0 &&
    r.changedPages === 0 &&
    r.recordsNotReady === 0
  );
}

const pagesWord = (n: number) => (n === 1 ? "1 page" : `${n} pages`);

/** The line under an answer from the matter's records: what it read, and that search isn't a full review. */
export function recordScopeLine(scope: RecordScope): string {
  const read = `Focused search: quoted ${pagesWord(scope.quoted)} of ${scope.pages} readable on this matter.`;
  if (scope.review?.covers) return `${read} A full review of every page has also finished.`;
  return `${read} Not a full review of the records.`;
}

/**
 * Whether a sentence claims something is absent from the records ("no record of", "never mentioned", "doesn't
 * show"). Conservative: it looks for phrases about the records, documents or notes, so ordinary negatives pass.
 */
export function isAbsenceClaim(text: string): boolean {
  const t = text.toLowerCase().replace(/[’']/g, "'");
  return ABSENCE.some((re) => re.test(t));
}

const SOURCE = "(?:records?|chart|notes?|files?|documents?|pages?|reports?)";
const ABSENCE: RegExp[] = [
  /\bno (?:record|mention|evidence|documentation|indication|sign|history|reference)s? of\b/,
  /\bnot (?:mentioned|documented|recorded|noted|reported|found) (?:in|anywhere)\b/,
  /\bnever (?:mentioned|documented|recorded|noted|reported)\b/,
  new RegExp(`\\bnothing in the ${SOURCE}\\b`),
  new RegExp(`\\b(?:the )?${SOURCE} (?:do not|don't|does not|doesn't|did not|didn't|never) (?:show|mention|document|record|note|reflect|indicate|contain)\\b`),
  new RegExp(`\\b(?:absent|missing) from the ${SOURCE}\\b`),
  /\bno prior (?:complaints?|injur(?:y|ies)|treatment|symptoms?)\b/,
  // Who looked matters: "the court did not find a violation" is a holding, not a claim about the records.
  /\b(?:i|we|spector|the search|the review) (?:could ?not|couldn't|did ?not|didn't|can ?not|cannot|can't) (?:find|locate|see|identify)\b/,
  /\b(?:i|we|spector|the search|the review) found no\b/,
  new RegExp(`\\b(?:the )?${SOURCE} (?:also |still |simply )?(?:contains?|shows?|includes?|has|have|reflects?) no\\b`),
  new RegExp(`\\bno (?:record|mention|evidence|documentation|indication|sign|history|reference)s? (?:in|anywhere in) (?:the |these |those )?${SOURCE}\\b`),
  new RegExp(`\\b(?:none of the|no) ${SOURCE} (?:show|mention|document|record|note|reflect|indicate|contain)s?\\b`),
  new RegExp(`\\b(?:the )?${SOURCE} (?:also |still |simply )(?:do not|don't|does not|doesn't|did not|didn't|never) (?:show|mention|document|record|note|reflect|indicate|contain)\\b`),
  new RegExp(`\\b(?:does|do|did) ?(?:not|n't) appear (?:in|anywhere in) (?:the |these |those )?${SOURCE}\\b`),
  /\b(?:is|are|was|were) (?:not|never) (?:mentioned|documented|recorded|noted|reported)(?=\s*[.;,!?]|\s*$)/,
];

/**
 * What happens to a claim that something is absent: held back unless a covering review exists, and otherwise
 * unchecked (no checker for absence yet; an unavailable checker never makes a claim Verified).
 */
export function absenceVerdict(scope: RecordScope | null | undefined): "withheld" | "unchecked" {
  return scope?.review?.covers ? "unchecked" : "withheld";
}

/** The note shown in place of a held-back absence claim. */
export function absenceWithheldCopy(scope: RecordScope): string {
  return `Held back: this says something isn't in the records, but only ${pagesWord(scope.quoted)} of ${scope.pages} ${
    scope.pages === 1 ? "was" : "were"
  } searched. Review all records to account for every page.`;
}

export const ABSENCE_UNCHECKED_COPY = "Says something isn't in the records. Unchecked: nothing checks a claim of absence yet.";

/**
 * A free-text answer with each sentence that claims something is absent from the records held back (replaced by the
 * note), or, under a covering review, kept and marked unchecked.
 */
export function holdAbsence(text: string, scope: RecordScope): { text: string; held: boolean; unchecked: boolean } {
  const verdict = absenceVerdict(scope);
  let unchecked = false;
  let held = false;
  const out = text.replace(/[^.!?\n]+[.!?]*[ \t]*/g, (sentence) => {
    if (!isAbsenceClaim(sentence)) return sentence;
    if (verdict === "unchecked") {
      unchecked = true;
      return sentence;
    }
    held = true;
    return `[${absenceWithheldCopy(scope)}] `;
  });
  return { text: out, held, unchecked };
}
