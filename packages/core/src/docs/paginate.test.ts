import { describe, expect, it } from "vitest";
import { paginate, type LaidOutPage, type PageBlock } from "./paginate";

/*
 * The paged view's layout: where pages start for measured blocks. A page's text is 100 px tall in
 * most cases here, with 60 px from one page's text to the next (foot margin, gap, head margin), and
 * lines 10 px tall, so the numbers read easily.
 */

const H = 100;
const GAP = 60;
const LINE = 10;

/** A block of `n` lines, 10 px each, that may split between them. */
const para = (n: number, more: Partial<PageBlock> = {}): PageBlock => ({
  height: n * LINE,
  lines: Array.from({ length: n }, (_, i) => (i + 1) * LINE),
  ...more,
});
/** A block that never splits. */
const box = (height: number, more: Partial<PageBlock> = {}): PageBlock => ({ height, ...more });
const heading = (height = 20, more: Partial<PageBlock> = {}): PageBlock => ({
  height,
  keepWithNext: true,
  ...more,
});
const table = (heights: number[], headerRows = 1, more: Partial<PageBlock> = {}): PageBlock => ({
  height: heights.reduce((a, b) => a + b, 0),
  rows: { heights, headerRows },
  ...more,
});

const starts = (pages: LaidOutPage[]) => pages.map((p) => p.start);
const layout = (blocks: PageBlock[], options = {}) => paginate(blocks, H, { gap: GAP, ...options });

describe("paginate", () => {
  it("keeps what fits on one page", () => {
    expect(layout([para(3), box(40), para(2)])).toEqual([{ start: { block: 0 }, gap: 0 }]);
    expect(layout([])).toEqual([{ start: { block: 0 }, gap: 0 }]);
  });

  it("starts a page with the block that doesn't fit, its gap reaching the next page's text", () => {
    // 60 + 30 fit; the 30-px box ends at 120, past 100: it starts page 2. The gap runs from where
    // it would have started (90) to the next page's text (100 + 60).
    const pages = layout([box(60), box(30), box(30)]);
    expect(pages).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 2 }, gap: 160 - 90 },
    ]);
  });

  it("counts the space between blocks, and drops it at a page's top", () => {
    // 40, then 20 of space and 40 (to 100): fits. Then 20 of space: page 2 starts at the third box,
    // its gap from where its space ends (120); on page 2 that space is gone, so 3 boxes of 40 with
    // space fit no more than two.
    const blocks = [
      box(40),
      box(40, { space: 20 }),
      box(40, { space: 20 }),
      box(40, { space: 20 }),
    ];
    expect(layout(blocks)).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 2 }, gap: 160 - 120 },
    ]);
  });

  it("splits a paragraph between lines, two at least on each side", () => {
    // 50 px of room: 5 of the 9 lines fit, 4 go on.
    expect(starts(layout([box(50), para(9)]))).toEqual([{ block: 0 }, { block: 1, line: 5 }]);
    expect(layout([box(50), para(9)])[1]!.gap).toBe(160 - 100);
    // Room for 8 of 9: only 7 stay, so 2 go on (no widow).
    expect(starts(layout([box(15), para(9)]))).toEqual([{ block: 0 }, { block: 1, line: 7 }]);
    // Room for 1: the whole paragraph goes on (no orphan), its gap from where it would have started.
    const orphan = layout([box(85), para(9)]);
    expect(starts(orphan)).toEqual([{ block: 0 }, { block: 1 }]);
    expect(orphan[1]!.gap).toBe(160 - 85);
  });

  it("never splits a paragraph of three lines or fewer", () => {
    expect(starts(layout([box(80), para(3)]))).toEqual([{ block: 0 }, { block: 1 }]);
    expect(starts(layout([box(80), para(4)]))).toEqual([{ block: 0 }, { block: 1, line: 2 }]);
  });

  it("splits a paragraph longer than a page as often as it takes", () => {
    // 25 lines: 10, 10 and 5, keeping two on the last page.
    expect(starts(layout([para(25)]))).toEqual([
      { block: 0 },
      { block: 0, line: 10 },
      { block: 0, line: 20 },
    ]);
    // 21 lines: 10, then 9 so the last page keeps two.
    expect(starts(layout([para(21)]))).toEqual([
      { block: 0 },
      { block: 0, line: 10 },
      { block: 0, line: 19 },
    ]);
  });

  it("moves a heading at a page's foot to the next page with its paragraph", () => {
    // The heading fits (60 + 20) but not two lines of its paragraph: both go on.
    const pages = layout([box(60), heading(20, { space: 5 }), para(6, { space: 5 })]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1 }]);
    expect(pages[1]!.gap).toBe(160 - 65);
    // With room for the heading and two lines, the heading stays and the paragraph splits.
    expect(starts(layout([box(50), heading(20), para(6)]))).toEqual([
      { block: 0 },
      { block: 2, line: 3 },
    ]);
  });

  it("moves a run of headings together, unless it's more than a page", () => {
    // 60 + 15 + 15 leaves 10: not two lines of the paragraph, so both headings go on.
    expect(starts(layout([box(60), heading(15), heading(15), para(6)]))).toEqual([
      { block: 0 },
      { block: 1 },
    ]);
    // Three headings of 40 and the paragraph's lines are more than a page: the first heading stays
    // where it falls, and the other two go on with the paragraph, a page's worth.
    expect(starts(layout([box(10), heading(40), heading(40), heading(40), para(2)]))).toEqual([
      { block: 0 },
      { block: 2 },
    ]);
  });

  it("keeps a heading with a table's header row and its first row", () => {
    // 55 + 20 leaves 25: not the header row and the first row (30).
    expect(starts(layout([box(55), heading(20), table([15, 15, 15])]))).toEqual([
      { block: 0 },
      { block: 1 },
    ]);
  });

  it("lets a block taller than a page run across the boundary, the next block after it", () => {
    // 250 px from the top of page 1: it crosses into page 2, whose text starts at 160, and ends 90
    // down it, where a line still fits.
    const pages = layout([box(250), para(1)]);
    expect(pages).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 0, within: true }, gap: 0 },
    ]);
    // On a page with something above it, it starts the next page first.
    expect(starts(layout([box(30), box(200), box(10)]))).toEqual([
      { block: 0 },
      { block: 1 },
      { block: 1, within: true },
    ]);
    // One that ends in the gap between pages: the next block starts the page after.
    const inGap = layout([box(130), box(10)]);
    expect(inGap).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 1 }, gap: 160 - 130 },
    ]);
  });

  it("starts a page after a page break, even with room left, and an empty page for two", () => {
    const brk = box(0);
    expect(starts(layout([para(2), brk, para(2, { breakBefore: true })]))).toEqual([
      { block: 0 },
      { block: 2 },
    ]);
    const pages = layout([
      para(2),
      brk,
      box(0, { breakBefore: true }),
      para(2, { breakBefore: true }),
    ]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 2 }, { block: 3 }]);
    // The gap fills the rest of each page.
    expect(pages[1]!.gap).toBe(160 - 20);
    expect(pages[2]!.gap).toBe(160);
  });

  it("ends a page that's full with a page break, and leaves no page for the break alone", () => {
    // The space after the last paragraph runs past the page's foot, with the break after it.
    const pages = layout([
      box(95),
      box(0, { space: 12 }),
      para(2, { breakBefore: true, space: 0 }),
    ]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 2 }]);
    expect(pages[1]!.gap).toBe(160 - 95 - 12);
  });

  it("splits a table between rows, its header row drawn again on the next page", () => {
    // A header row and six rows of 20: from 30 down, the header and two rows fit (to 90).
    const pages = layout([box(30), table([20, 20, 20, 20, 20, 20, 20])]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1, row: 3 }]);
    expect(pages[1]!.gap).toBe(160 - 90);
    // Page 2 draws the header (20) then rows 3 to 6 (80): 100, so all fit.
    expect(pages).toHaveLength(2);
    // A long table: each page holds the header and four rows.
    const long = layout([table(Array.from({ length: 12 }, () => 20))]);
    expect(starts(long)).toEqual([{ block: 0 }, { block: 0, row: 5 }, { block: 0, row: 9 }]);
  });

  it("never leaves a table's header row alone at a page's foot", () => {
    expect(starts(layout([box(70), table([20, 20, 20])]))).toEqual([{ block: 0 }, { block: 1 }]);
    // Without a header row, one row is enough.
    expect(starts(layout([box(70), table([20, 20, 20], 0)]))).toEqual([
      { block: 0 },
      { block: 1, row: 1 },
    ]);
  });

  it("lets a table row taller than a page run across, the rows after it following", () => {
    // The tall row starts page 2 and runs into page 3, where the last row follows it.
    const pages = layout([table([20, 250, 10], 0)]);
    expect(starts(pages)).toEqual([
      { block: 0 },
      { block: 0, row: 1 },
      { block: 0, row: 1, within: true },
    ]);
    // One that stops in the gap: the next row starts the page after.
    expect(starts(layout([table([20, 150, 20], 0)]))).toEqual([
      { block: 0 },
      { block: 0, row: 1 },
      { block: 0, row: 2 },
    ]);
  });

  it("is the same for the same blocks, measured at once or one by one", () => {
    const blocks: PageBlock[] = [];
    for (let i = 0; i < 200; i++) {
      if (i % 9 === 0) blocks.push(heading(20 + (i % 3) * 5, { space: 12 }));
      else if (i % 13 === 0) blocks.push(table([18, 22, 22, 30, 22], 1, { space: 12 }));
      else if (i % 17 === 0) blocks.push(box(0, {}), para(3, { breakBefore: true, space: 12 }));
      else blocks.push(para(1 + ((i * 7) % 11), { space: i % 2 ? 4 : 12 }));
    }
    const once = paginate(blocks, 300, { gap: 220 });
    expect(paginate(blocks, 300, { gap: 220 })).toEqual(once);
    // Measured on demand, lines asked for only where needed.
    let asked = 0;
    const lazy = paginate(
      (i) => {
        const b = blocks[i];
        if (!b?.lines) return b;
        return { ...b, lines: () => (asked++, b.lines as number[]) };
      },
      300,
      { gap: 220 },
    );
    expect(lazy).toEqual(once);
    expect(asked).toBeLessThan(blocks.length / 2);
    expect(once.length).toBeGreaterThan(10);
  });

  it("lays out from an earlier page's start just as from the top, and stops when asked", () => {
    const blocks = Array.from({ length: 60 }, (_, i) =>
      i % 7 === 3 ? heading(20, { space: 10 }) : para(2 + (i % 8), { space: 6 }),
    );
    const all = layout(blocks);
    expect(all.length).toBeGreaterThan(5);
    for (const k of [1, 2, 4]) {
      const again = layout(blocks, { from: all[k]!.start });
      expect(again.slice(1)).toEqual(all.slice(k + 1));
    }
    const some = layout(blocks, { until: (_: LaidOutPage, index: number) => index === 2 });
    expect(some).toEqual(all.slice(0, 3));
  });

  it("lays out a continued table from its row, the header drawn first", () => {
    const blocks = [table(Array.from({ length: 12 }, () => 20))];
    const all = layout(blocks);
    expect(layout(blocks, { from: all[1]!.start }).slice(1)).toEqual(all.slice(2));
  });

  it("always ends, with every gap a number, whatever the measurements", () => {
    const finite = (pages: LaidOutPage[]) =>
      pages.every((p) => Number.isFinite(p.gap) && p.gap >= 0);
    // A page starting past a paragraph's last line, or a table's last row: the block ends there.
    const past = layout([para(30), para(3)], { from: { block: 0, line: 40 } });
    expect(finite(past)).toBe(true);
    expect(past.length).toBeLessThan(4);
    const rows = layout([table([20, 20, 20]), para(3)], { from: { block: 0, row: 9 } });
    expect(finite(rows)).toBe(true);
    expect(rows.length).toBeLessThan(3);
    // Heights the browser couldn't give count as none, and lines out of order are put in order.
    const odd = layout([
      para(5, { height: Number.NaN }),
      box(Number.POSITIVE_INFINITY),
      para(12, { lines: [10, 20, Number.NaN, 5, 50, 60, 70, 80, 90, 100, 110, 400] }),
      table([20, Number.NaN, 30], 1, { space: Number.NaN }),
      para(30),
    ]);
    expect(finite(odd)).toBe(true);
    expect(odd.length).toBeLessThan(6);
    // One line taller than a page, left at a page's top: it runs across, and the next block follows.
    const tall = layout([{ height: 260, lines: [40, 80, 120, 260] }, para(2)]);
    expect(finite(tall)).toBe(true);
    expect(starts(tall).at(-1)?.block).toBeLessThanOrEqual(1);
    expect(tall.length).toBeLessThan(6);
  });
});

describe("paginate, with each page's own text height (headers and footers)", () => {
  /** Page 1 shorter, as a first page with its own taller header has: 80 px of text, then 100 a page. */
  const firstShort = (page: number) => (page === 0 ? 80 : H);
  const firstGap = (page: number) => (page === 0 ? GAP + 20 : GAP);

  it("is the one height's layout when every page asks for it", () => {
    const blocks = Array.from({ length: 40 }, (_, i) =>
      i % 6 === 2 ? heading(20, { space: 10 }) : para(2 + (i % 7), { space: 6 }),
    );
    expect(paginate(blocks, () => H, { gap: () => GAP })).toEqual(layout(blocks));
  });

  it("fills page 1 to its own height, and the gap after it reaches page 2's text", () => {
    // Three 30-px boxes: 90 doesn't fit page 1's 80, so the third starts page 2. Its gap runs from 60
    // to page 2's text, 80 + 80 down.
    const pages = paginate([box(30), box(30), box(30), box(30)], firstShort, { gap: firstGap });
    expect(pages).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 2 }, gap: 80 + 80 - 60 },
    ]);
    // The same boxes on equal pages: all three fit page 1.
    expect(starts(layout([box(30), box(30), box(30), box(30)]))).toEqual([
      { block: 0 },
      { block: 3 },
    ]);
  });

  it("splits a paragraph at page 1's own foot, and later pages take their own height", () => {
    // 24 lines: 8 on page 1 (80 px), then 10 on each page after.
    expect(starts(paginate([para(24)], firstShort, { gap: firstGap }))).toEqual([
      { block: 0 },
      { block: 0, line: 8 },
      { block: 0, line: 18 },
    ]);
    // A table's rows likewise.
    const rows = paginate(
      [
        table(
          Array.from({ length: 20 }, () => 20),
          0,
        ),
      ],
      firstShort,
      {
        gap: firstGap,
      },
    );
    expect(starts(rows)).toEqual([
      { block: 0 },
      { block: 0, row: 4 },
      { block: 0, row: 9 },
      { block: 0, row: 14 },
      { block: 0, row: 19 },
    ]);
  });

  it("counts the pages a block taller than a page runs across, each at its own height", () => {
    // 330 px with no lines: page 1's 80 and gap 80, page 2's 100 and gap 60, so it ends 10 into page 3.
    const pages = paginate([box(330), box(10)], firstShort, { gap: firstGap });
    expect(pages).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 0, within: true }, gap: 0 },
      { start: { block: 0, within: true }, gap: 0 },
    ]);
    // 300 px ends in page 2's gap: the next block starts page 3, its gap from there to page 3's text.
    expect(paginate([box(300), box(10)], firstShort, { gap: firstGap })).toEqual([
      { start: { block: 0 }, gap: 0 },
      { start: { block: 0, within: true }, gap: 0 },
      { start: { block: 1 }, gap: 160 - 140 },
    ]);
  });

  it("lays out from a later page by its index, just as from the top", () => {
    const blocks = Array.from({ length: 80 }, (_, i) =>
      i % 9 === 4 ? heading(20, { space: 10 }) : para(2 + (i % 6), { space: 6 }),
    );
    const heights = (page: number) => (page === 0 ? 70 : page % 2 ? 100 : 90);
    const gaps = (page: number) => (page === 0 ? 90 : 60);
    const all = paginate(blocks, heights, { gap: gaps });
    expect(all.length).toBeGreaterThan(6);
    for (const k of [1, 2, 3, 5]) {
      const again = paginate(blocks, heights, { gap: gaps, from: all[k]!.start, page: k });
      expect(again.slice(1)).toEqual(all.slice(k + 1));
    }
    // The same arguments, the same pages.
    expect(paginate(blocks, heights, { gap: gaps })).toEqual(all);
  });

  it("reads a height the page couldn't give as none, and always ends", () => {
    const pages = paginate([para(30), box(50)], (page) => (page === 1 ? Number.NaN : H), {
      gap: () => Number.POSITIVE_INFINITY,
    });
    expect(pages.every((p) => Number.isFinite(p.gap) && p.gap >= 0)).toBe(true);
    expect(pages.length).toBeLessThan(40);
  });
});
