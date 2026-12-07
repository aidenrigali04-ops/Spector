import type { CheckResult } from "@specter/core";
import type { OpinionText } from "@specter/sources";
import type { ResolvedCase } from "../lookup";
import type { FoundCitation } from "../types";

const result = (outcome: CheckResult["outcome"], reason: string): CheckResult => ({
  kind: "pin_cite",
  outcome,
  performedBy: "code",
  reason,
});

const NO_PAGES = "Page numbers aren't available for this opinion's text";
const UNCHECKED_PIN = "Star-page and paragraph pins aren't checked yet";

export interface PinRange {
  start: number;
  end: number;
}

export interface PageBounds {
  first: number;
  last: number;
}

/** Star pages ("*5"), paragraph or section marks ("¶ 12", "§ 3"), footnotes ("n.5") and "para". */
const UNCHECKED = /[*¶§]|\bnn?\s*\.?\s*\d|\bparas?\b/i;

/**
 * Reads the pages of a pin cite: "494", "494-95", "494, 496", "494-95, 500". A short range end completes
 * the first number ("494-95" is 494 to 495). Returns "unchecked" for pins this check does not handle
 * (star pages, paragraphs, footnotes) and null when no page can be read.
 */
export function parsePin(pin: string): PinRange[] | "unchecked" | null {
  if (UNCHECKED.test(pin)) return "unchecked";
  const ranges: PinRange[] = [];
  for (const part of pin.split(/[,;&]|\band\b/i)) {
    const segment = part.trim();
    if (!segment) continue;
    const m = /^(?:at\s+)?(\d+)(?:\s*[-–—]\s*(\d+))?$/i.exec(segment);
    if (!m) return null;
    const first = m[1]!;
    const tail = m[2];
    const start = Number(first);
    if (tail === undefined) {
      ranges.push({ start, end: start });
      continue;
    }
    const end =
      tail.length < first.length
        ? Number(first.slice(0, first.length - tail.length) + tail)
        : Number(tail);
    if (end < start) return null;
    ranges.push({ start, end });
  }
  return ranges.length > 0 ? ranges : null;
}

/**
 * The lowest and highest page label in an opinion's text, or null when it has no page labels or was cut
 * short (a truncated text may be missing its last pages, so its labels do not bound the case).
 */
export function pageBounds(opinion: OpinionText): PageBounds | null {
  if (opinion.truncated || opinion.pages === null || opinion.pages.length === 0) return null;
  const labels = opinion.pages.map((p) => p.page);
  return { first: Math.min(...labels), last: Math.max(...labels) };
}

interface Range {
  first: number;
  last: number;
  /** "case" when the source's own page range, "opinion" when taken from the opinion's page labels. */
  from: "case" | "opinion";
}

function rangeOf(rc: ResolvedCase, bounds: PageBounds | null, hasPages: boolean): Range | null {
  if (rc.firstPage !== null && rc.lastPage !== null) {
    return { first: rc.firstPage, last: rc.lastPage, from: "case" };
  }
  if (hasPages && bounds) return { ...bounds, from: "opinion" };
  return null;
}

function outsideCopy(label: string, r: Range): string {
  const where = r.from === "case" ? "this case" : "this opinion's text";
  return `The pin cite ${label} is outside ${where}, which runs from page ${r.first} to page ${r.last}`;
}

/**
 * Pin cite: every page of the pin is inside the case's page range and, when the brief quotes the case,
 * the quote sits on (or spans) one of the pin's pages. The range is the source's own first and last page
 * or, when the source gives none, the lowest and highest page label of the opinion text (`pageBounds`).
 * `quotePage` and `quoteEndPage` are where the quote check found the quote (null when it was not found
 * or the opinion has no page breaks). Without a range that was actually compared, the result is never a
 * pass.
 */
export function pinCiteCheck(
  c: FoundCitation,
  rc: ResolvedCase,
  quotePage: number | null,
  hasPages: boolean,
  quoteEndPage: number | null = null,
  bounds: PageBounds | null = null,
): CheckResult {
  if (!c.pinCite) return result("not_applicable", "The brief gives no pin cite");
  const label = c.pinCite.trim();
  const pin = parsePin(label);
  if (pin === "unchecked") return result("out_of_coverage", UNCHECKED_PIN);
  if (!pin) return result("uncertain", `Could not read the page in the pin cite "${label}"`);

  const range = rangeOf(rc, bounds, hasPages);
  if (range && pin.some((p) => p.start < range.first || p.end > range.last)) {
    return result("fail", outsideCopy(label, range));
  }

  if (c.quotedText && quotePage !== null) {
    const quoteEnd = quoteEndPage ?? quotePage;
    if (!pin.some((p) => quotePage <= p.end && quoteEnd >= p.start)) {
      const pages = quoteEnd > quotePage ? `pages ${quotePage}-${quoteEnd}` : `page ${quotePage}`;
      return result("fail", `The quote is on ${pages}, not ${label}`);
    }
  }

  if (!hasPages || !range) return result("out_of_coverage", NO_PAGES);
  if (c.quotedText && quotePage === null) {
    return result("uncertain", "Couldn't locate the quote to check it sits on the pin page");
  }
  return result(
    "pass",
    `The pin cite ${label} is within ${range.from === "case" ? "this case" : "this opinion's text"}`,
  );
}

/**
 * Pin cite when the opinion could not be fetched: a tooling problem, so uncertain with that reason. A
 * pin that is outside the case's known page range is still a definite fail, since that needs no opinion.
 */
export function pinCiteUnavailable(
  c: FoundCitation,
  reason: string,
  rc?: ResolvedCase,
): CheckResult {
  if (!c.pinCite) return result("not_applicable", "The brief gives no pin cite");
  const label = c.pinCite.trim();
  const pin = parsePin(label);
  if (pin === "unchecked") return result("out_of_coverage", UNCHECKED_PIN);
  if (pin && rc && rc.firstPage !== null && rc.lastPage !== null) {
    const range: Range = { first: rc.firstPage, last: rc.lastPage, from: "case" };
    if (pin.some((p) => p.start < range.first || p.end > range.last)) {
      return result("fail", outsideCopy(label, range));
    }
  }
  return result("uncertain", reason);
}
