/*
 * Lines of text as the browser drew them, for the page layout (page-layout.ts) and the footnotes it puts at a
 * page's foot (note-lines.ts): read from the text's boxes, the only thing that knows where a line wrapped.
 */

/** A line, or a box that takes the place of some, drawn: from the text's top. */
export interface Line {
  top: number;
  bottom: number;
}

/** Lines of a text block, as drawn: the gaps drawn in it (`gaps`) are boxes of their own, not lines. */
export function linesOf(
  el: HTMLElement,
  y: (v: number) => number,
  gaps: readonly Line[] = [],
): Line[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()]
    .map((r) => ({ top: y(r.top), bottom: y(r.bottom) }))
    .filter((r) => r.bottom - r.top > 0.5)
    .filter(
      (r) =>
        !gaps.some((g) => Math.abs(r.top - g.top) < 0.5 && Math.abs(r.bottom - g.bottom) < 0.5),
    )
    .sort((a, b) => a.top - b.top);
  const lines: Line[] = [];
  for (const r of rects) {
    const line = lines[lines.length - 1];
    // Boxes on one line overlap by most of the shorter one; lines never do.
    if (line && r.top < line.bottom - Math.min(r.bottom - r.top, line.bottom - line.top) / 2) {
      line.top = Math.min(line.top, r.top);
      line.bottom = Math.max(line.bottom, r.bottom);
    } else lines.push({ ...r });
  }
  return lines;
}

/** Each line's bottom from the block's top, as paginate reads them: halfway to the next line's top. */
export function lineBottoms(
  boxes: readonly Line[],
  blockTop: number,
  height: number,
): number[] | undefined {
  if (boxes.length === 0) return undefined;
  const bottoms: number[] = [];
  for (let j = 0; j < boxes.length; j++) {
    const b = j < boxes.length - 1 ? (boxes[j]!.bottom + boxes[j + 1]!.top) / 2 - blockTop : height;
    bottoms.push(Math.min(height, Math.max(bottoms[j - 1] ?? 0, b)));
  }
  return bottoms;
}
