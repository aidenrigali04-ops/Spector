import type { OpinionPage, OpinionText, PageLayout } from "./cap";

/**
 * What an opinion looks like to the quote matcher.
 *
 * A reporter prints a page's footnotes at the foot of the page and breaks words across pages, so an opinion's
 * pages cannot be joined as they are: a quotation that crosses a page break would have a footnote block, and
 * half a word, in the middle of it. The matcher takes pages (so it can say which page a quote is on) and
 * joins them with a space, so this builds the pages it is given:
 *
 * - each page holds its own words only; a word a page break split is whole again at the end of the page it
 *   began on;
 * - the footnotes follow the last page, each by itself and credited to the page that cites it, so a quote
 *   taken from a note is still found and reports that page;
 * - between the body and the notes, and between one note and the next, stands `QUOTE_BREAK`, a character no
 *   quotation contains, so a quote cannot match across a place where the source has no continuous text.
 *
 * This is the one place the assembly is done; the matcher itself stays a plain text matcher. A word that
 * broke at a hyphen may be a compound ("well-known") or a line break ("inter-ested"), and which it is cannot be
 * read from the page, so there are two views: the first closes the break (the hyphen was a line break's), the
 * second keeps the hyphen. A quote is accepted if it matches in either.
 */
export const QUOTE_BREAK = "⁣";

type View = "close" | "keep";

function assemble(layout: PageLayout[], hyphen: View): OpinionPage[] {
  const bodies = layout.map((l) => ({ page: l.page, body: l.body }));
  for (let i = 1; i < layout.length; i++) {
    const join = layout[i]!.continues;
    if (!join) continue;
    // The join belongs to the nearest earlier page that has text.
    let prev = i - 1;
    while (prev > 0 && bodies[prev]!.body === "") prev -= 1;
    const into = bodies[prev]!;
    const tail = /^\S+/.exec(bodies[i]!.body)?.[0];
    if (!tail || into.body === "") continue;
    const stem = join === "hyphen" && hyphen === "close" ? into.body.slice(0, -1) : into.body;
    into.body = stem + tail;
    bodies[i]!.body = bodies[i]!.body.slice(tail.length).trimStart();
  }

  const pages: OpinionPage[] = bodies.filter((b) => b.body !== "").map((b) => ({ page: b.page, text: b.body }));
  const notes: OpinionPage[] = [];
  for (const l of layout) {
    for (const note of l.notes) {
      notes.push({ page: l.page, text: QUOTE_BREAK }, { page: l.page, text: note });
    }
  }
  if (notes.length === 0) return pages;
  return [...pages, ...notes];
}

/**
 * The pages to send the quote matcher, one array per reading of the opinion (see above), or null when the
 * opinion has no page breaks (the matcher then searches `opinion.text` as one body). Text cached before the
 * layout was kept has only `pages`, which are sent as they are.
 */
export function quoteViews(opinion: Pick<OpinionText, "pages" | "layout">): OpinionPage[][] | null {
  const { layout, pages } = opinion;
  if (!layout || layout.length === 0) return pages && pages.length > 0 ? [pages] : null;
  const closed = assemble(layout, "close");
  if (!layout.some((l) => l.continues === "hyphen")) return [closed];
  return [closed, assemble(layout, "keep")];
}

/** Removes `QUOTE_BREAK` and the spaces it leaves from text the matcher returned. */
export function withoutQuoteBreak(text: string): string {
  return text.split(QUOTE_BREAK).join("").replace(/ {2,}/g, " ").trim();
}
