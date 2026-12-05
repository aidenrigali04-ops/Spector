import type { CheckResult } from "@spector/core";
import type { ResolvedCase } from "../lookup";
import type { FoundCitation } from "../types";

const result = (outcome: CheckResult["outcome"], reason: string): CheckResult => ({
  kind: "pin_cite",
  outcome,
  performedBy: "code",
  reason,
});

interface PinRange {
  start: number;
  end: number;
}

/**
 * Reads a pin cite such as "494", "494-95", "494, 496" or "494 n.5" into the pages it covers. A short
 * second number completes the first ("494-95" is 494 to 495). Null when no page can be read.
 */
export function parsePin(pin: string): PinRange | null {
  const numbers = [...pin.matchAll(/\d+/g)].map((m) => m[0]);
  const first = numbers[0];
  if (first === undefined) return null;
  const start = Number(first);
  const rangeMatch = /^\s*\d+\s*[-–—]\s*(\d+)/.exec(pin);
  if (!rangeMatch) return { start, end: start };
  const tail = rangeMatch[1]!;
  const end = tail.length < first.length ? Number(first.slice(0, first.length - tail.length) + tail) : Number(tail);
  return { start, end: Math.max(start, end) };
}

/**
 * Pin cite: the pinned page is inside the case's page range and, when the brief quotes the case, the
 * quote sits on that page. `quotePage` and `quoteEndPage` are where the quote check found it (null when it
 * was not found or the opinion has no page breaks); a quote that runs across pages is accepted when any
 * of its pages is the pin.
 */
export function pinCiteCheck(
  c: FoundCitation,
  rc: ResolvedCase,
  quotePage: number | null,
  hasPages: boolean,
  quoteEndPage: number | null = null,
): CheckResult {
  if (!c.pinCite) return result("not_applicable", "The brief gives no pin cite");
  const pin = parsePin(c.pinCite);
  if (!pin) return result("uncertain", `Could not read the page in the pin cite "${c.pinCite}"`);
  const label = c.pinCite.trim();

  if (rc.firstPage !== null && rc.lastPage !== null) {
    if (pin.start < rc.firstPage || pin.end > rc.lastPage) {
      return result(
        "fail",
        `The pin cite ${label} is outside this case, which runs from page ${rc.firstPage} to page ${rc.lastPage}`,
      );
    }
  }

  if (c.quotedText && quotePage !== null) {
    const quoteEnd = quoteEndPage ?? quotePage;
    const overlaps = quotePage <= pin.end && quoteEnd >= pin.start;
    if (!overlaps) {
      return result("fail", `The quote is on page ${quotePage}, not ${pin.start}`);
    }
  }

  if (!hasPages) {
    return result("out_of_coverage", "Page numbers aren't available for this opinion's text");
  }
  return result("pass", `Page ${label} is within this case`);
}

/** Pin cite when the opinion could not be fetched: a tooling problem, so uncertain with that reason. */
export function pinCiteUnavailable(c: FoundCitation, reason: string): CheckResult {
  if (!c.pinCite) return result("not_applicable", "The brief gives no pin cite");
  return result("uncertain", reason);
}
