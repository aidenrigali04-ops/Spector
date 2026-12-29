/**
 * What a record page's text is worth, and where it's from: one list for the database, the page reader and the screens.
 * Browser-safe.
 */

/**
 * `ok` and `low_confidence`: read, the second with doubt. `typed`: nobody could read the page and a person typed its text
 * in; it stays so for good. The other three have no text of their own to quote.
 */
export type PageQuality = "ok" | "low_confidence" | "unreadable" | "blank" | "duplicate" | "typed";
export type PageTextSource = "layer" | "ocr" | "none" | "typed";

/** A page with text a quote can be from. Whatever cites a `typed` page says that a person typed it. */
export type CitablePageQuality = Extract<PageQuality, "ok" | "low_confidence" | "typed">;
const CITABLE: ReadonlySet<string> = new Set<CitablePageQuality>(["ok", "low_confidence", "typed"]);
export const isCitablePage = (quality: string | null | undefined): quality is CitablePageQuality => quality != null && CITABLE.has(quality);

/**
 * A page's quality as a citation carries it. A typed page is one that needs review, with a mark beside it: a browser tab
 * from before there were typed pages refuses a quality it doesn't know and would lose the whole answer, while a mark it
 * doesn't know it leaves out.
 */
export const citedReading = (quality: CitablePageQuality): { quality: "ok" | "low_confidence"; typed?: true } =>
  quality === "typed" ? { quality: "low_confidence", typed: true } : { quality };

/** What follows a page wherever it's named as a source, when a person typed in its text. */
export const typedMark = (typed: boolean | undefined): string => (typed ? ", typed by a person" : "");

/** A number printed on a page: digits, or a production number such as "SMITH 000123". The database lets in no other. */
const PRINTED = /^(?:[0-9]{1,4}|[A-Z][A-Z0-9_.&-]*[ _-]?[0-9]{4,10})$/;
export const PRINTED_PAGE_MAX = 40;

/** The number printed on a page, when what's said to be one is. It comes from a file somebody else made. */
export const printedPage = (said: string | null | undefined): string | null =>
  said && said.length <= PRINTED_PAGE_MAX && PRINTED.test(said) ? said : null;

/** What follows a file's page wherever it's cited, when the page has another number printed on it. */
export function printedMark(page: number, printed: string | null | undefined): string {
  const number = printedPage(printed);
  if (!number) return "";
  if (!/^[0-9]+$/.test(number)) return ` (printed ${number})`;
  return Number(number) === page ? "" : ` (printed p. ${number})`;
}

/**
 * A page's text, or a quote from it, as it's shown and copied. A word that a line breaks in two has a soft hyphen there,
 * which can't be seen in the middle of a line. Beside a digit it was always a printed hyphen, and it's shown as one:
 * "CLM-00123". Between letters nothing says whether the word has a hyphen of its own, so it stays. Every place in the
 * text stays where it was, and what's copied is found again on the page (`locateQuote`).
 */
export const shownWords = (text: string): string => text.replace(/(?<=[0-9])\u00ad|\u00ad(?=[0-9])/g, "-");
