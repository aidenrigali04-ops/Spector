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
