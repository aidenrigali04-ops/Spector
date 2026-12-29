import { recordSpanHref, recordSpanLabel, type RecordSpan } from "./answer";
import { printedPage, shownWords } from "./record-page";

/**
 * A record citation that can leave Spector (track D, slice 7): the one form chat's "Copy citation", the Defense
 * Report and its spreadsheet export all write. It carries the record's name, the page, the exact quote, which
 * reading of the page the quote was taken from, and a link into the app. The link is the only address: it opens
 * the record's page for someone who is signed in and may read the matter, and tells anyone else nothing. A
 * storage address (which would work for whoever holds it, for a while) is never written. Browser-safe.
 */
export interface PortableCitation {
  /** The record's file name. */
  record: string;
  /** The page of the file (not a number printed on the page). */
  page: number;
  /** The number printed on the page, when it's known. */
  printedPage?: string;
  /** The quote exactly as it stands on the page, line breaks included. It's written out as `shownWords` gives it. */
  quote: string;
  /** Which reading of the page's text the quote is from: 1 as first read, one more per correction. Null when unknown. */
  revision: number | null;
  /** A person typed in the page's text, because nobody could read the page. */
  typed?: boolean;
  /** An absolute link to the passage in the app. */
  link: string;
}

/** The citation for a quote at its place on a record page. `origin` is the app's own address (`https://…`, no trailing slash). */
export function portableCitation(span: RecordSpan, quote: string, origin: string): PortableCitation {
  const printed = printedPage(span.printedPage);
  return {
    record: span.fileName,
    page: span.page,
    ...(printed ? { printedPage: printed } : {}),
    quote,
    revision: span.revision ?? null,
    ...(span.typed ? { typed: true } : {}),
    link: `${origin.replace(/\/+$/, "")}${recordSpanHref(span)}`,
  };
}

/**
 * The citation on one line, for an email, a memo or a draft: `ER notes.pdf, p. 4: "the quote" https://…`. Line
 * breaks in the quote become spaces so the line stays one line; the words are untouched. A page whose text has
 * been corrected says which version the quote is from, and one that a person typed in says that.
 */
export function citationText(c: PortableCitation): string {
  const version = c.revision !== null && c.revision > 1 ? ` (text version ${c.revision})` : "";
  return `${recordSpanLabel({ fileName: c.record, page: c.page, printedPage: c.printedPage, typed: c.typed })}${version}: "${shownWords(c.quote).replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ")}" ${c.link}`;
}

/**
 * A cell's text made safe for a spreadsheet: one that starts with a character a spreadsheet reads as a formula
 * (`=`, `+`, `-`, `@`, a tab or a line break) gets a leading apostrophe, so it is shown, never run. The test is
 * made as a spreadsheet may read the cell: leading spaces dropped, and full-width signs taken as plain ones.
 */
export function guardCell(value: string): string {
  return /^[\t\r\n]/.test(value) || /^[=+\-@]/.test(value.normalize("NFKC").trimStart()) ? `'${value}` : value;
}

const csvCell = (value: string): string => `"${guardCell(value).replace(/"/g, '""')}"`;

export const CITATION_CSV_COLUMNS = ["Record", "File page", "Printed page", "Quote", "Text version", "Link"] as const;

/**
 * Citations as CSV text (RFC 4180): every cell quoted, a quote mark doubled, a line break kept inside its cell,
 * and formula-like cells guarded. One row per citation, under a header row.
 */
export function citationsCsv(citations: readonly PortableCitation[]): string {
  const rows = citations.map((c) => [c.record, String(c.page), c.printedPage ?? "", shownWords(c.quote), [c.revision === null ? "" : String(c.revision), c.typed ? "typed by a person" : ""].filter(Boolean).join(", "), c.link]);
  return [[...CITATION_CSV_COLUMNS], ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
