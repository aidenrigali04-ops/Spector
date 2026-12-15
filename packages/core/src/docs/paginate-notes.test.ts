import { describe, expect, it } from "vitest";
import {
  NOTE_SPACE,
  NOTES_HEAD,
  paginate,
  type LaidOutPage,
  type PageBlock,
  type PageNote,
} from "./paginate";

/*
 * Footnotes in the paged view's layout: each note at the foot of its reference's page, taking room from the text.
 * As in paginate.test.ts a page's text is 100 px tall, 60 px from the next page's, and a line of text is 10 px; a
 * note's lines are 5. The first note on a page takes NOTES_HEAD above it (the rule and its space), the next NOTE_SPACE.
 */

const H = 100;
const GAP = 60;
const LINE = 10;
const NOTE_LINE = 5;

/** A note of `n` lines whose reference is on line `on` (from 0) of a paragraph, or `at` px down its block. */
const note = (n: number, on = 0, at = on * LINE + LINE / 2): PageNote => ({
  at,
  lines: Array.from({ length: n }, (_, i) => (i + 1) * NOTE_LINE),
});
const para = (n: number, notes: PageNote[] = [], more: Partial<PageBlock> = {}): PageBlock => ({
  height: n * LINE,
  lines: Array.from({ length: n }, (_, i) => (i + 1) * LINE),
  notes,
  ...more,
});
const box = (height: number, more: Partial<PageBlock> = {}): PageBlock => ({ height, ...more });
const table = (heights: number[], headerRows: number, notes: PageNote[]): PageBlock => ({
  height: heights.reduce((a, b) => a + b, 0),
  rows: { heights, headerRows },
  notes,
});
/** What `n` notes of these many lines take at a page's foot. */
const area = (...lines: number[]) =>
  lines.reduce((sum, n, i) => sum + (i ? NOTE_SPACE : NOTES_HEAD) + n * NOTE_LINE, 0);

const layout = (blocks: PageBlock[], options = {}) => paginate(blocks, H, { gap: GAP, ...options });
const starts = (pages: LaidOutPage[]) => pages.map((p) => p.start);
/** Each page's notes as [the note's place in `notes`, its first line, past its last]. */
const placed = (pages: LaidOutPage[], notes: PageNote[]) =>
  pages.map((p) =>
    (p.notes ?? []).map((part) => [notes.indexOf(part.note), part.from, part.to] as const),
  );

describe("paginate, with footnotes", () => {
  it("puts a note at the foot of its reference's page, and the text stops above it", () => {
    const a = note(2);
    const room = H - area(2);
    const pages = layout([para(3, [a]), box(room - 30), para(1)]);
    expect(pages).toEqual([
      { start: { block: 0 }, gap: 0, notes: [{ note: a, from: 0, to: 2 }] },
      { start: { block: 2 }, gap: 160 - room },
    ]);
    // Without the note it all fits.
    expect(layout([para(3), box(room - 30), para(1)])).toHaveLength(1);
  });

  it("takes a line to the next page when its note doesn't fit above the page's other notes", () => {
    // The paragraph's nine lines fit from 10 down; its last line's note doesn't.
    const a = note(1);
    const b = note(3, 8);
    const pages = layout([para(1, [a]), para(6), para(3, [note(3, 2)])]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 2 }]);
    const split = layout([para(1, [a]), para(9, [b])]);
    const fit = Math.floor((H - area(1) - 10) / LINE);
    expect(fit).toBeLessThan(8);
    expect(starts(split)).toEqual([{ block: 0 }, { block: 1, line: Math.min(fit, 7) }]);
    expect(placed(split, [a, b])).toEqual([[[0, 0, 1]], [[1, 0, 3]]]);
  });

  it("keeps two lines of text on each side of a split a note made", () => {
    // Line 2 of 6 has the note: the first two lines go with it, or none.
    const b = note(3, 1);
    const pages = layout([box(62), para(6, [b])]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1 }]);
    const roomy = layout([box(40), para(6, [b])]);
    expect(starts(roomy)).toEqual([{ block: 0 }, { block: 1, line: 2 }]);
  });

  it("puts two references on one line in their order, the first note whole, and the second may run on", () => {
    const a = note(2, 1);
    const b = note(8, 1);
    const notes = [a, b];
    const text = H - area(2, 4) - 20;
    const pages = layout([box(text), para(2, notes), para(4)]);
    expect(placed(pages, notes)).toEqual([
      [
        [0, 0, 2],
        [1, 0, 4],
      ],
      [[1, 4, 8]],
    ]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 2 }]);
    expect(pages[1]!.carried).toEqual([{ note: b, from: 4 }]);
    // No room for the first whole and two lines of the second: the line goes on, and both with it.
    const none = layout([box(H - area(2, 1) - 20), para(2, notes)]);
    expect(placed(none, notes)).toEqual([
      [],
      [
        [0, 0, 2],
        [1, 0, 8],
      ],
    ]);
  });

  it("runs a long note on at the foot of the next page, before that page's own notes", () => {
    const a = note(12);
    const b = note(2);
    const pages = layout([box(40), para(1, [a]), para(2, [b]), para(1)]);
    const first = Math.floor((H - 50 - NOTES_HEAD) / NOTE_LINE);
    expect(placed(pages, [a, b])).toEqual([
      [[0, 0, first]],
      [
        [0, first, 12],
        [1, 0, 2],
      ],
    ]);
    // Nothing goes on a page after the line whose note ran on.
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 2 }]);
    expect(pages[1]!.gap).toBe(160 - 50);
  });

  it("leaves two lines of a note at least on each side, and never splits one of three or fewer", () => {
    const four = note(4);
    // Room for three lines of four: two stay.
    const at = H - NOTES_HEAD - 3 * NOTE_LINE - LINE;
    expect(placed(layout([box(at), para(1, [four])]), [four])).toEqual([[[0, 0, 2]], [[0, 2, 4]]]);
    const three = note(3);
    const fits = H - NOTES_HEAD - 2 * NOTE_LINE - LINE;
    const pages = layout([box(fits), para(1, [three])]);
    expect(placed(pages, [three])).toEqual([[], [[0, 0, 3]]]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1 }]);
  });

  it("gives pages of its own to a note longer than a page, and the text goes on after it", () => {
    const a = note(50);
    const pages = layout([para(1, [a]), para(2)]);
    const perPage = Math.floor((H - NOTES_HEAD) / NOTE_LINE);
    const first = Math.floor((H - NOTES_HEAD - LINE) / NOTE_LINE);
    expect(placed(pages, [a]).flat()).toEqual([
      [0, 0, first],
      [0, first, first + perPage],
      [0, first + perPage, first + 2 * perPage],
      [0, first + 2 * perPage, 50],
    ]);
    // The text starts each of them at the same place, and is on the last, above the end of the note.
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1 }, { block: 1 }, { block: 1 }]);
    expect(pages.map((p) => p.gap)).toEqual([0, 160 - 10, 160, 160]);
  });

  it("puts what's left of the last note on pages after the text ends", () => {
    const a = note(30);
    const pages = layout([para(1, [a])]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1 }]);
    expect(placed(pages, [a]).flat().at(-1)![2]).toBe(30);
  });

  it("puts a table's notes on their row's page, and a row goes on with its note", () => {
    const a = note(1, 0, 10);
    const b = note(2, 0, 50);
    const c = note(1, 0, 70);
    const notes = [a, b, c];
    // Rows of 20: the header (a), one, two (b), three (c).
    const pages = layout([box(20), table([20, 20, 20, 20], 1, notes)]);
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 1, row: 2 }]);
    expect(placed(pages, notes)).toEqual([
      [[0, 0, 1]],
      [
        [1, 0, 2],
        [2, 0, 1],
      ],
    ]);
    // The header row is drawn again on page 2, and its note isn't: it's at the foot of the first.
    const header = layout([box(60), table([20, 20, 20], 1, [a])]);
    expect(placed(header, notes)).toEqual([[], [[0, 0, 1]]]);
  });

  it("takes a heading to the next page with the paragraph whose note doesn't fit", () => {
    const heading = box(20, { keepWithNext: true });
    const b = note(3);
    expect(starts(layout([box(50), heading, para(2, [b])]))).toEqual([{ block: 0 }, { block: 1 }]);
    expect(starts(layout([box(50), heading, para(2)]))).toEqual([{ block: 0 }]);
  });

  it("keeps a page break on the page a note closed", () => {
    const a = note(20);
    const pages = layout([para(2, [a]), box(0), para(2, [], { breakBefore: true })]);
    // Not a page for the break, then another for the text after it.
    expect(starts(pages)).toEqual([{ block: 0 }, { block: 2 }]);
  });

  it("puts the notes of a block taller than a page on the page it ends on", () => {
    const a = note(2, 0, 10);
    const pages = layout([box(220, { notes: [a] }), para(1)]);
    expect(placed(pages, [a])).toEqual([[], [[0, 0, 2]]]);
    // Ending in the gap between two pages, there's no room: they run on.
    const gap = layout([box(130, { notes: [a] }), para(1)]);
    expect(placed(gap, [a])).toEqual([[], [[0, 0, 2]]]);
    expect(starts(gap)).toEqual([{ block: 0 }, { block: 1 }]);
  });

  it("lays out from a page with a note carried over just as from the top, and says what it carries", () => {
    const notes: PageNote[] = [];
    const blocks = Array.from({ length: 60 }, (_, i) => {
      const own = i % 5 === 2 ? [note(1 + ((i * 7) % 23), i % 2)] : [];
      notes.push(...own);
      return para(2 + (i % 6), own, { space: 6, keepWithNext: i % 11 === 4 });
    });
    const all = layout(blocks);
    expect(all.filter((p) => p.carried).length).toBeGreaterThan(3);
    all.forEach((page, k) => {
      // The text stops above the notes (the gap runs from past the space before the next block).
      const next = all[k + 1];
      const foot = (page.notes ?? []).reduce(
        (sum, part, n) => sum + (n ? NOTE_SPACE : NOTES_HEAD) + (part.to - part.from) * NOTE_LINE,
        0,
      );
      if (next) expect(H + GAP - next.gap + foot).toBeLessThanOrEqual(H + 6.5);
      // A note starts on the page its reference's line is on, two lines of it at least.
      for (const part of page.notes ?? []) {
        if (part.from > 0) continue;
        expect(part.to).toBeGreaterThanOrEqual(Math.min(2, part.note.lines.length));
        const block = blocks.findIndex((b) => b.notes?.includes(part.note));
        const line = Math.floor((part.note.at as number) / LINE);
        const before = (s: LaidOutPage["start"]) =>
          s.block < block || (s.block === block && (s.line ?? 0) <= line);
        expect(before(page.start)).toBe(true);
        if (next) expect(next.start.block > block || !before(next.start)).toBe(true);
      }
    });
    all.forEach((page, k) => {
      const again = layout(blocks, { from: page.start, page: k, carried: page.carried });
      expect(again.slice(1)).toEqual(all.slice(k + 1));
      expect(again[0]!.notes).toEqual(page.notes);
    });
    // Asked after each page is added, it knows what that page carries.
    const carrying = layout(blocks, { until: (page: LaidOutPage) => Boolean(page.carried) });
    expect(carrying).toHaveLength(all.findIndex((p) => p.carried) + 1);
  });

  /** Numbers the same every run. */
  const random = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  it("always ends, with every line of every note once and in order, whatever the document and the heights", () => {
    const odd = [Number.NaN, 0, -5, Number.POSITIVE_INFINITY, 400];
    for (let seed = 1; seed <= 400; seed++) {
      const rand = random(seed);
      const pick = (n: number) => Math.floor(rand() * n);
      const strange = seed % 4 === 0;
      const size = (v: number) => (strange && pick(6) === 0 ? odd[pick(odd.length)]! : v);
      const notes: PageNote[] = [];
      const notesFor = (height: number) => {
        const own = Array.from({ length: pick(4) ? 0 : 1 + pick(4) }, () => ({
          at: size(rand() * height),
          lines: Array.from({ length: pick(9) ? 1 + pick(6) : pick(70) }, (_, i) =>
            size((i + 1) * NOTE_LINE),
          ),
        })).sort((a, b) => a.at - b.at);
        notes.push(...own);
        return own;
      };
      const blocks = Array.from({ length: 1 + pick(25) }, (): PageBlock => {
        const kind = pick(8);
        const more = { space: size(pick(3) * 4), breakBefore: pick(15) === 0 };
        if (kind === 0) {
          const heights = Array.from({ length: 1 + pick(9) }, () => size(10 + pick(4) * 12));
          const height = heights.reduce((a, b) => a + (b > 0 && b < 1e6 ? b : 0), 0);
          const rows = { heights, headerRows: pick(3) };
          return { height, rows, notes: notesFor(height), ...more };
        }
        if (kind === 1)
          return box(size(pick(5) ? pick(40) : 80 + pick(250)), { notes: notesFor(20) });
        const n = 1 + pick(kind === 2 ? 30 : 8);
        return {
          ...para(n, notesFor(n * LINE), { keepWithNext: kind === 3, ...more }),
          height: size(n * LINE),
        };
      });
      const pages = layout(blocks);
      const lines = notes.reduce((sum, n) => sum + (n.lines as number[]).length, 0);
      expect(pages.length).toBeLessThan(40 + blocks.length * 40 + lines);
      expect(pages.every((p) => Number.isFinite(p.gap) && p.gap >= 0)).toBe(true);
      // Every note in order, each from its first line to its last with none twice.
      const next = new Map<PageNote, number>();
      const order: PageNote[] = [];
      for (const part of pages.flatMap((p) => p.notes ?? [])) {
        if (!next.has(part.note)) order.push(part.note);
        expect(part.from).toBe(next.get(part.note) ?? 0);
        expect(part.to).toBeGreaterThan(part.from);
        next.set(part.note, part.to);
      }
      expect(order).toEqual(notes);
      for (const n of notes) expect(next.get(n)).toBe(Math.max(1, (n.lines as number[]).length));
      expect(layout(blocks)).toEqual(pages);
      if (strange) continue;
      // From any page the rest is the same (but one within a block, or that a block before it ran down to).
      pages.forEach((page, k) => {
        if (page.start.within || (k > 0 && page.gap === 0)) return;
        const again = layout(blocks, { from: page.start, page: k, carried: page.carried });
        expect(starts(again.slice(1))).toEqual(starts(pages.slice(k + 1)));
      });
    }
  });
});
