/** A text's own block: words on either side of one are apart, though nothing in the page's text says so. */
const BLOCK = "p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote, div";
/** The most a blank or a field can take up on the page, where the text Spector reads has its name in [brackets]. */
const GAP = "[\\s\\S]{0,80}?";

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Between the cells of a fee table, as Spector reads its rows; the page has only the cells. A bar of the text's own still matches. */
const cells = (pattern: string) => pattern.replaceAll("\\|\\s+", "(?:\\|\\s+)?");

/**
 * Where words quoted from an agreement are on its page, spaces and line breaks aside. A blank or a field is written
 * [in brackets] for Spector and drawn on the page in its own way, so whatever is there matches. Null when they aren't there.
 */
export function wordsOnPage(page: HTMLElement, quote: string): Range | null {
  const pieces = quote
    .split(/\[[^[\]]*\]/)
    .map((piece) => cells(piece.trim().split(/\s+/).filter(Boolean).map(escaped).join("\\s+")))
    .filter(Boolean);
  if (pieces.length === 0) return null;

  const spots: { node: Text; start: number }[] = [];
  let text = "";
  let block: Element | null = null;
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      if (node.nodeName === "BR") text += "\n";
      continue;
    }
    // The editor stays under the preview, out of sight.
    if (node.parentElement?.closest("[hidden]")) continue;
    const its = node.parentElement?.closest(BLOCK) ?? null;
    if (its !== block) text += "\n";
    block = its;
    spots.push({ node, start: text.length });
    text += node.data;
  }

  const found = new RegExp(pieces.join(GAP)).exec(text);
  if (!found) return null;
  const at = (offset: number) => spots.findLast((s) => s.start <= offset)!;
  const [from, to] = [found.index, found.index + found[0].length];
  const range = document.createRange();
  range.setStart(at(from).node, from - at(from).start);
  // The last character's own text, not the start of the next.
  range.setEnd(at(to - 1).node, to - at(to - 1).start);
  return range;
}
