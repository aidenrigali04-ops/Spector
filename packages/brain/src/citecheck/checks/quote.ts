import type { CheckResult } from "@spector/core";
import { QUOTE_BREAK, quoteViews, withoutQuoteBreak, type OpinionText } from "@spector/sources";
import type { FoundCitation, QuoteMatchResult, VerifyClient } from "../types";
import { VerifyRejectedError, VerifyUnavailableError } from "../verify-client";

const result = (
  outcome: CheckResult["outcome"],
  reason: string,
  extra: Partial<CheckResult> = {},
): CheckResult => ({ kind: "quote_fidelity", outcome, performedBy: "code", reason, ...extra });

/** Stands in for the opinion when its text could not be fetched; `unavailable` is the reason to show. */
export interface OpinionUnavailable {
  unavailable: string;
}

/**
 * A quotation's own star-page markers ("state*896ment", "[*896]", "of *897 the") mark where the printed page
 * turned; they are not words of the opinion, so they are not matched. A marker with no space around it sat
 * inside a word; one with a space is between words. A number after an asterisk only, never a bare number.
 */
export function withoutPageMarkers(quote: string): string {
  return quote
    .replace(/(\s*)\[?(?<!\d)\*\d{1,4}\]?(\s*)/g, (_m, before: string, after: string) => (before || after ? " " : ""))
    .trim();
}

/** The matcher's diff with the lines that are only the break marker taken out. */
function diffWithoutBreak(diff: string): string {
  return diff
    .split("\n")
    .filter((line) => withoutQuoteBreak(line.slice(1)) !== "")
    .join("\n");
}

/** A word broken over two lines with a hyphen: a letter, the hyphen, the line end, a small letter. */
const LINE_HYPHEN = /(\p{L})[-‐‑]\n[ \t]*(?=\p{Ll})/u;

/**
 * The readings of text that was taken from a printed page with its line ends kept (a slip opinion: Dobbs has
 * 1,654 words broken over two lines). "men-\ntioned" is "mentioned", and "rational-\nbasis" is "rational-basis";
 * which a break is cannot be read from the text, so after the text as it stands come one reading that closes
 * every break and one that keeps every hyphen. A quote is accepted if it matches in any.
 */
export function lineReadings(text: string): string[] {
  if (!LINE_HYPHEN.test(text)) return [text];
  const all = new RegExp(LINE_HYPHEN.source, "gu");
  return [text, text.replace(all, "$1"), text.replace(all, "$1-")];
}

const matched = (m: QuoteMatchResult) => m.status === "exact" || m.status === "exact_with_alterations";

/**
 * A match that ran from the opinion's text into a footnote: the matched passage holds the break marker, or
 * ends on an earlier page than it starts (a note is credited to the page that cites it, and sits after the
 * last page). A quotation with an ellipsis can reach across that gap; the source has no continuous text there.
 */
const crossesBreak = (m: QuoteMatchResult) =>
  (m.matchedText?.includes(QUOTE_BREAK) ?? false) ||
  (m.page !== null && m.endPage !== null && m.endPage < m.page);

const ACROSS_FOOTNOTE_REASON = "This quote runs across the text and a footnote in the source";

/**
 * Asks the matcher about each reading of the opinion (`quoteViews`) until one matches. A quote that matches
 * in neither reading gets the first's answer, so its diff is against the passage closest to what was quoted.
 */
async function matchInViews(quote: string, opinion: OpinionText, verify: VerifyClient): Promise<QuoteMatchResult> {
  const views = quoteViews(opinion);
  // An opinion with no page map is searched as one body, in each reading of its line ends.
  const readings = views ? views.map((pages) => ({ pages, text: opinion.text })) : lineReadings(opinion.text).map((text) => ({ pages: null, text }));
  let first: QuoteMatchResult | null = null;
  let crossing: QuoteMatchResult | null = null;
  for (const { pages, text } of readings) {
    const answer = await verify.matchQuote(quote, pages, text);
    if (matched(answer)) {
      if (!crossesBreak(answer)) return answer;
      crossing ??= answer;
      continue;
    }
    first ??= answer;
  }
  return crossing ?? first!;
}

/**
 * Quote fidelity: the quotation in the brief against the opinion's own text, matched by the verify
 * service. A tooling problem (opinion not fetched, service down or refusing the request) is uncertain,
 * never a finding against the brief.
 */
export async function quoteCheck(
  c: FoundCitation,
  opinion: OpinionText | OpinionUnavailable,
  verify: VerifyClient,
): Promise<{ result: CheckResult; page: number | null; endPage: number | null }> {
  const quote = c.quotedText ? withoutPageMarkers(c.quotedText) : c.quotedText;
  if (!quote) {
    return {
      result: result("not_applicable", "The brief quotes nothing from this case"),
      page: null,
      endPage: null,
    };
  }
  if ("unavailable" in opinion) {
    return { result: result("uncertain", opinion.unavailable), page: null, endPage: null };
  }

  let match;
  try {
    match = await matchInViews(quote, opinion, verify);
  } catch (err) {
    if (err instanceof VerifyUnavailableError) {
      return {
        result: result("uncertain", "The quote check is unavailable right now. Try again later"),
        page: null,
        endPage: null,
      };
    }
    if (err instanceof VerifyRejectedError) {
      return { result: result("uncertain", err.message), page: null, endPage: null };
    }
    throw err;
  }

  const page = match.page;
  const endPage = match.endPage;
  const where = page !== null ? ` on page ${page}` : "";
  const passage = match.matchedText !== null ? withoutQuoteBreak(match.matchedText) : null;
  const evidence: Partial<CheckResult> = passage !== null ? { evidenceText: passage } : {};

  const truncatedReason =
    "This quote was not found, but the opinion text was cut short, so it may lie in the part not read";
  const uncertain = (reason: string) => ({ result: result("uncertain", reason), page: null, endPage: null });

  if (
    (match.status === "exact" || match.status === "exact_with_alterations") &&
    match.matchedText === null
  ) {
    return uncertain("The quote matched but the source passage wasn't returned");
  }
  if (match.status === "mismatch" && opinion.truncated) return uncertain(truncatedReason);
  // A match that runs from the text into a footnote is not a match of continuous text, and not a finding
  // against the brief either.
  if (matched(match) && crossesBreak(match)) return uncertain(ACROSS_FOOTNOTE_REASON);
  // A passage that spans text and a footnote has nothing left to diff once the break is taken out.
  if (match.status === "mismatch" && match.diff !== null && diffWithoutBreak(match.diff) === "") {
    return uncertain(ACROSS_FOOTNOTE_REASON);
  }

  switch (match.status) {
    case "exact":
      return { result: result("pass", `The quote matches the opinion word for word${where}`, evidence), page, endPage };
    case "exact_with_alterations":
      return {
        result: result(
          "pass",
          `The quote matches the opinion apart from marked alterations or omissions${where}`,
          evidence,
        ),
        page,
        endPage,
      };
    case "mismatch":
      return {
        result: result("fail", `The quote does not match the opinion's wording${where}`, {
          ...evidence,
          ...(match.diff !== null ? { diff: diffWithoutBreak(match.diff) } : {}),
        }),
        page,
        endPage,
      };
    case "not_found":
      if (opinion.truncated) return uncertain(truncatedReason);
      return {
        result: result("fail", "This quote doesn't appear in the opinion"),
        page: null,
        endPage: null,
      };
  }
}
