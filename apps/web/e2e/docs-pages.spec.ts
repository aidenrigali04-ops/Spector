import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * Real pages (Task 16): on the paged view the text is laid out on separate sheets with the desk
 * between them, as Google Docs' print layout. A paragraph that crosses a page's end splits between
 * lines with two at least on each side; a heading at a page's foot goes on with its paragraph; a page
 * break starts a page; a table that crosses one splits between rows and draws its header row again.
 * The gaps are decorations: the caret and find cross them as if they weren't there, typing near one
 * and undoing it puts every page back, and Pageless has none. Every document a test changes is made
 * for it.
 *
 * Letter with 1-inch margins: a page is 1056 px tall with 864 px of text, 12 px of desk between two
 * pages. Normal text is 16 px on 24 px lines with 12 px after a paragraph, so a one-line paragraph
 * takes 36 px and 24 of them fill a page.
 */

const PREFIX = "Pages spec:";
const MAC = process.platform === "darwin";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = MAC ? "Control+e" : "End";
const PAGE_H = 1056;
const TEXT_TOP = 96;
const TEXT_H = 864;
const GAP = 12;
const LINE = 24;

const text = (value: string) => ({ type: "text", text: value });
const para = (value: string): TestDocContent => ({ type: "paragraph", content: [text(value)] });
/** A paragraph of `n` lines exactly, each ended by a line break. */
const lined = (label: string, n: number): TestDocContent => ({
  type: "paragraph",
  content: Array.from({ length: n }, (_, i) => [
    ...(i > 0 ? [{ type: "hardBreak" }] : []),
    text(`${label} line ${i + 1}`),
  ]).flat(),
});
/** `n` one-line paragraphs. */
const filler = (n: number, label = "Filler") =>
  Array.from({ length: n }, (_, i) => para(`${label} ${i + 1}.`));
const doc = (...content: TestDocContent[]): TestDocContent => ({ type: "doc", content });
/** A long paragraph of numbered words, so a phrase across any line's end is unique. */
const words = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `word${from + i}`).join(" ");

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
const sheets = (page: Page) => page.locator("[data-doc-sheet] > [data-page]");
const gaps = (page: Page) => body(page).locator("[data-page-gap]");
const findBox = (page: Page) => page.getByRole("search", { name: "Find" });
const findInput = (page: Page) => findBox(page).getByRole("textbox", { name: "Find in document" });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expectLeaseSettled(page);
  await laidOut(page);
}

/** The layout is done: every page laid out after the last change. */
async function laidOut(page: Page) {
  await expect(body(page)).toHaveAttribute("data-layout", "done");
}

/** Scrolled to the middle of the window, so the mouse can reach it. */
const centre = (locator: Locator) =>
  locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

const rect = (locator: Locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });

/** Where page `i`'s text starts, on the screen. */
const textTopOf = async (page: Page, i: number) => (await rect(sheets(page).nth(i))).top + TEXT_TOP;

/** The page a point is on, by the sheets' places, or -1 on the desk between them. */
async function pageAt(page: Page, y: number): Promise<number> {
  const boxes = await sheets(page).evaluateAll((all) =>
    all.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    }),
  );
  return boxes.findIndex((b) => y >= b.top - 0.5 && y <= b.bottom + 0.5);
}

/** Where each gap is in the document and how tall, and the text: the same text gives the same pages. */
const pagesOf = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[aria-label="Document text"]') as HTMLElement & {
      editor?: { view: { posAtDOM: (node: Node, offset: number) => number } };
    };
    const view = el.editor!.view;
    return {
      gaps: [...el.querySelectorAll<HTMLElement>("[data-page-gap]")].map((gap) => ({
        at: view.posAtDOM(gap, 0),
        height: Math.round(gap.getBoundingClientRect().height),
      })),
      sheets: document.querySelectorAll("[data-doc-sheet] > [data-page]").length,
      text: el.innerText,
    };
  });

/** Each page after the first has one gap before it: a block, a line in a paragraph, or a table row. */
async function expectOneGapAPage(page: Page) {
  const { gaps, sheets } = await pagesOf(page);
  expect(gaps.length).toBe(sheets - 1);
}

/** Every line of text, the copied header rows' included, is inside a page's text: none on the desk or in a margin. */
async function expectNoStrayLines(page: Page) {
  const stray = await page.evaluate(
    ({ top, height }) => {
      const sheets = [...document.querySelectorAll("[data-doc-sheet] > [data-page]")].map((el) =>
        el.getBoundingClientRect(),
      );
      const root = document.querySelector('[aria-label="Document text"]')!;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const out: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.height < 1) continue;
          const inside = sheets.some(
            (s) => r.top >= s.top + top - 1 && r.bottom <= s.top + top + height + 1,
          );
          if (!inside) out.push(`${node.textContent.slice(0, 24)} at ${Math.round(r.top)}`);
        }
      }
      return out;
    },
    { top: TEXT_TOP, height: TEXT_H },
  );
  expect(stray).toEqual([]);
}

/** The caret's own box on the screen, as the editor draws it. */
const caretBox = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[aria-label="Document text"]') as HTMLElement & {
      editor?: {
        view: {
          state: { selection: { head: number } };
          coordsAtPos: (pos: number) => { top: number; bottom: number };
        };
      };
    };
    const view = el.editor!.view;
    const { top, bottom } = view.coordsAtPos(view.state.selection.head);
    return { top, bottom };
  });

/** How far the desk is scrolled. */
const deskScroll = (page: Page) =>
  page.locator("[data-doc-desk]").evaluate((desk) => desk.scrollTop);

/** The caret's line on the screen. */
const caretTop = (page: Page) =>
  page.evaluate(() => {
    const range = window.getSelection()!.getRangeAt(0).cloneRange();
    const rects = range.getClientRects();
    const r = rects.length ? rects[0]! : range.getBoundingClientRect();
    return r.top;
  });

test.describe("real pages, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  const make = async (title: string, content: TestDocContent) => {
    const id = await createTestDocument({
      title: `${PREFIX} ${title}`,
      matterNumber: CONTRACT.number,
      content,
    });
    made.push(id);
    return id;
  };
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("a long document is on separate pages with the desk between, and no text on the desk", async ({
    page,
  }) => {
    // 80 one-line paragraphs, 24 to a page: four pages.
    const id = await make("separate pages", doc(...filler(80)));
    await openDocument(page, id);
    await expect(sheets(page)).toHaveCount(4);
    const boxes = await sheets(page).evaluateAll((all) =>
      all.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, height: r.height, width: r.width };
      }),
    );
    for (let i = 0; i < boxes.length; i++) {
      expect(boxes[i]!.height).toBeCloseTo(PAGE_H, 0);
      expect(boxes[i]!.width).toBeCloseTo(816, 0);
      if (i > 0) expect(boxes[i]!.top - (boxes[i - 1]!.top + PAGE_H)).toBeCloseTo(GAP, 0);
    }
    // Each page's text starts at its head margin: paragraphs 1, 25, 49 and 73.
    for (const [i, n] of [
      [0, 1],
      [1, 25],
      [2, 49],
      [3, 73],
    ] as const) {
      const top = (await rect(body(page).locator("p", { hasText: `Filler ${n}.` }))).top;
      expect(Math.abs(top - (boxes[i]!.top + TEXT_TOP))).toBeLessThan(1.5);
    }
    // Every line is inside a page's text.
    const outside = await body(page)
      .locator("p")
      .evaluateAll(
        (all, { boxes, top, height }) =>
          all.filter((p) => {
            const r = p.getBoundingClientRect();
            return !boxes.some(
              (b) => r.top >= b.top + top - 1 && r.bottom <= b.top + top + height + 1,
            );
          }).length,
        { boxes, top: TEXT_TOP, height: TEXT_H },
      );
    expect(outside).toBe(0);
    // Arrow Down from page 1's last line lands on page 2's first.
    const last = body(page).locator("p", { hasText: "Filler 24." });
    await centre(last);
    await last.click();
    expect(await pageAt(page, (await caretTop(page)) + 2)).toBe(0);
    await page.keyboard.press("ArrowDown");
    const below = await caretTop(page);
    expect(Math.abs(below - (await textTopOf(page, 1)))).toBeLessThan(LINE);
    await page.keyboard.press("ArrowUp");
    expect(await pageAt(page, (await caretTop(page)) + 2)).toBe(0);
    // The gaps are drawn, not stored.
    await expect(gaps(page)).toHaveCount(3);
    const stored = (await documentContent(id)) as TestDocContent;
    expect(JSON.stringify(stored)).not.toContain("gap");
  });

  test("a paragraph across a page's end splits between lines, two at least on each side", async ({
    page,
  }) => {
    // 18 paragraphs end 636 px down, leaving room for 9 lines of the 10-line clause: it splits 8
    // and 2, not 9 and 1.
    const id = await make("split", doc(...filler(18), lined("Clause", 10), ...filler(6, "After")));
    await openDocument(page, id);
    const clause = body(page).locator("p", { hasText: "Clause line 1" });
    const gap = clause.locator("[data-page-gap]");
    await expect(gap).toHaveCount(1);
    const p = await rect(clause);
    const g = await rect(gap);
    expect(Math.round((g.top - p.top) / LINE)).toBe(8);
    expect(Math.round((p.bottom - g.bottom) / LINE)).toBe(2);
    // Line 9 is the first line of page 2, at its head margin.
    const nine = await page.evaluate(() => {
      const gap = document.querySelector('[aria-label="Document text"] p [data-page-gap]')!;
      const next = gap.nextSibling!;
      const range = document.createRange();
      range.setStart(next, 0);
      range.setEnd(next, 1);
      return { text: next.textContent, top: range.getBoundingClientRect().top };
    });
    expect(nine.text).toBe("Clause line 9");
    expect(Math.abs(nine.top - (await textTopOf(page, 1)))).toBeLessThan(LINE / 2);
    // The desk between the two pages is inside the gap: no line is drawn there.
    const [one, two] = [await rect(sheets(page).nth(0)), await rect(sheets(page).nth(1))];
    expect(g.top).toBeLessThan(one.bottom);
    expect(g.bottom).toBeGreaterThan(two.top);

    // Room for one line only: the whole paragraph goes on (no orphan).
    const orphan = await make("orphan", doc(...filler(23), lined("Orphan", 6)));
    await openDocument(page, orphan);
    const moved = body(page).locator("p", { hasText: "Orphan line 1" });
    await expect(moved.locator("[data-page-gap]")).toHaveCount(0);
    expect(await pageAt(page, (await rect(moved)).top + 2)).toBe(1);
  });

  test("a heading at a page's foot goes to the next page with its paragraph", async ({ page }) => {
    // 22 paragraphs leave room for the heading but not two lines of the paragraph after it.
    const id = await make(
      "heading",
      doc(
        ...filler(22),
        { type: "heading", attrs: { level: 2 }, content: [text("Termination")] },
        lined("Terms", 4),
      ),
    );
    await openDocument(page, id);
    const heading = page.getByRole("heading", { name: "Termination" });
    const top = (await rect(heading)).top;
    expect(await pageAt(page, top + 1)).toBe(1);
    expect(Math.abs(top - (await textTopOf(page, 1)))).toBeLessThan(1.5);
    // Its gap is before it, at the foot of page 1.
    expect(
      await heading.evaluate((el) => el.previousElementSibling?.hasAttribute("data-page-gap")),
    ).toBe(true);
    expect(
      await pageAt(page, (await rect(body(page).locator("p", { hasText: "Filler 22." }))).top),
    ).toBe(0);
  });

  test("a page break starts a page", async ({ page }) => {
    const id = await make(
      "page break",
      doc(para("Before the break."), { type: "pageBreak" }, para("After the break.")),
    );
    await openDocument(page, id);
    await expect(sheets(page)).toHaveCount(2);
    const after = await rect(body(page).locator("p", { hasText: "After the break." }));
    expect(Math.abs(after.top - (await textTopOf(page, 1)))).toBeLessThan(1.5);
    // The break itself draws nothing on the paged view.
    expect((await rect(body(page).locator("[data-page-break]"))).bottom).toBeLessThan(
      (await rect(sheets(page).first())).bottom,
    );
  });

  test("a page break after a full page starts the next, with no blank page between", async ({
    page,
  }) => {
    // 36 lines fill page 1 to its last pixel: the space after them, and the break, are past it.
    const id = await make(
      "full page",
      doc(lined("Full", 36), { type: "pageBreak" }, para("After the break.")),
    );
    await openDocument(page, id);
    await expect(sheets(page)).toHaveCount(2);
    const after = await rect(body(page).locator("p", { hasText: "After the break." }));
    expect(Math.abs(after.top - (await textTopOf(page, 1)))).toBeLessThan(1.5);
  });

  test("text after a row taller than a page stays on its pages as the row moves down", async ({
    page,
  }) => {
    const row: TestDocContent = {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              content: Array.from({ length: 80 }, (_, i) => para(`Row line ${i + 1}`)),
            },
          ],
        },
      ],
    };
    const id = await make("tall row", doc(...filler(3), row, ...filler(40, "After")));
    await openDocument(page, id);
    const before = (await pagesOf(page)).sheets;
    // Eight more paragraphs above the row, a page's third.
    await body(page).locator("p", { hasText: "Filler 1." }).click();
    await page.keyboard.press(LINE_END);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Enter");
      await page.keyboard.type(`More ${i + 1}.`);
    }
    await laidOut(page);
    const typed = await pagesOf(page);
    await expect(status(page)).toHaveText("Saved");
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect.poll(() => sheets(page).count()).toBeGreaterThanOrEqual(before);
    await laidOut(page);
    expect(await pagesOf(page)).toEqual(typed);
  });

  test("the caret's line is never left under the ruler", async ({ page }) => {
    const id = await make("ruler", doc(...filler(60)));
    await openDocument(page, id);
    const ruler = page.locator("[data-doc-ruler]");
    const line = body(page).locator("p", { hasText: "Filler 40." });
    await centre(line);
    await line.click();
    const under = async () =>
      line.evaluate((el) => {
        const desk = el.closest<HTMLElement>("[data-doc-desk]")!;
        desk.scrollTop += el.getBoundingClientRect().top - desk.getBoundingClientRect().top - 10;
      });
    const clear = async () => (await caretBox(page)).top - (await rect(ruler)).bottom;
    // Typed on, moved by the arrows, and followed as the pages move: under the ruler each time.
    await under();
    expect(await clear()).toBeLessThan(0);
    await page.keyboard.type("x");
    await expect.poll(clear).toBeGreaterThanOrEqual(0);
    await under();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowUp");
    await expect.poll(clear).toBeGreaterThanOrEqual(0);
  });

  test("a table across a page's end splits between rows and draws its header row again", async ({
    page,
  }) => {
    const rows = [
      ["Deliverable", "Due", "Fee"],
      ...Array.from({ length: 16 }, (_, i) => [`Report ${i + 1}`, `Day ${(i + 1) * 30}`, "$4,500"]),
    ];
    const table: TestDocContent = {
      type: "table",
      content: rows.map((cells, r) => ({
        type: "tableRow",
        content: cells.map((value) => ({
          type: r === 0 ? "tableHeader" : "tableCell",
          content: [para(value)],
        })),
      })),
    };
    const id = await make("table", doc(...filler(19), table, para("After the table.")));
    await openDocument(page, id);
    const grid = body(page).locator("table");
    const copy = grid.locator("tr[data-page-clone]");
    await expect(copy).toHaveCount(1);
    await expect(copy).toHaveAttribute("aria-hidden", "true");
    await expect(copy).toHaveText(/Deliverable\s*Due\s*Fee/);
    await expect(grid.locator("tr[data-page-gap]")).toHaveCount(1);
    // The copy heads page 2; the row after it is the next one, never a header row alone at page 1's foot.
    const top = (await rect(copy)).top;
    expect(await pageAt(page, top + 1)).toBe(1);
    expect(Math.abs(top - (await textTopOf(page, 1)))).toBeLessThan(2);
    const last = await grid
      .locator("tr:not([data-page-gap]):not([data-page-clone])")
      .evaluateAll((all, y) => {
        const above = all.filter((tr) => tr.getBoundingClientRect().bottom < y);
        return above[above.length - 1]?.textContent ?? "";
      }, top);
    expect(last).toMatch(/^Report \d+/);
    // The copy is drawn, not stored: the table still has its 17 rows, and find reads the header once.
    const stored = (await documentContent(id)) as TestDocContent;
    expect(stored.content?.find((n) => n.type === "table")?.content).toHaveLength(17);
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+f");
    await findInput(page).fill("Deliverable");
    await expect(findBox(page).getByRole("status")).toHaveText("1 of 1");
    await page.keyboard.press("Escape");
    await expectAccessible(page);
  });

  test("the caret and find cross a gap as if it weren't there", async ({ page }) => {
    // A long paragraph of numbered words across page 1's end.
    const id = await make("across", doc(...filler(18), para(words(1, 400))));
    await openDocument(page, id);
    const long = body(page).locator("p", { hasText: "word1 " });
    const gap = long.locator("[data-page-gap]");
    await expect(gap).toHaveCount(1);
    await centre(gap);
    const g = await rect(gap);

    // Arrow Down from the last line of page 1 lands on the first line of page 2, and Up comes back.
    const p = await rect(long);
    await page.mouse.click(p.left + 40, g.top - LINE / 2);
    await expect(body(page)).toBeFocused();
    const before = await caretTop(page);
    expect(await pageAt(page, before + 2)).toBe(0);
    await page.keyboard.press("ArrowDown");
    const below = await caretTop(page);
    expect(await pageAt(page, below + 2)).toBe(1);
    expect(Math.abs(below - (await textTopOf(page, 1)))).toBeLessThan(LINE);
    await page.keyboard.press("ArrowUp");
    expect(Math.abs((await caretTop(page)) - before)).toBeLessThan(2);

    // Find: the two words either side of the gap, one phrase across it.
    const phrase = await gap.evaluate((el) => {
      const before = (el.previousSibling?.textContent ?? "").trimEnd().split(" ").pop();
      const after = (el.nextSibling?.textContent ?? "").split(" ")[0];
      return `${before} ${after}`;
    });
    expect(phrase).toMatch(/^word\d+ word\d+$/);
    await page.keyboard.press("ControlOrMeta+f");
    await findInput(page).fill(phrase);
    await expect(findBox(page).getByRole("status")).toHaveText("1 of 1");
    // Highlighted on both pages, on either side of the gap.
    const marks = await body(page)
      .locator("[data-find]")
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top));
    expect(marks.some((y) => y < g.top)).toBe(true);
    expect(marks.some((y) => y > g.bottom)).toBe(true);
  });

  test("the caret stays in view when a new page start pushes it down, in a paragraph taller than the desk", async ({
    page,
  }) => {
    // A paragraph of numbered words over four pages, far taller than the desk.
    const id = await make("follow", doc(...filler(18), para(words(1, 1500)), ...filler(6, "Tail")));
    await openDocument(page, id);
    const long = body(page).locator("p", { hasText: "word1 " });
    const inside = long.locator("[data-page-gap]");
    expect(await inside.count()).toBeGreaterThanOrEqual(3);
    // The caret on the last line of the paragraph's third page, that line near the desk's foot.
    const gap = inside.nth(2);
    await centre(gap);
    const p = await rect(long);
    await page.mouse.click(p.left + 300, (await rect(gap)).top - LINE / 2);
    await expect(body(page)).toBeFocused();
    const onPage = await pageAt(page, (await caretBox(page)).top + 2);
    expect(onPage).toBe(2);
    await page.evaluate(
      (bottom) => {
        const desk = document.querySelector<HTMLElement>("[data-doc-desk]")!;
        desk.scrollTop += bottom - (desk.getBoundingClientRect().bottom - 40);
      },
      (await caretBox(page)).bottom,
    );
    const before = await deskScroll(page);

    // A line break before the caret: its line no longer fits on the page, which now starts at it,
    // after a new gap that pushes the caret down past the desk's foot.
    await page.keyboard.press("Shift+Enter");
    await laidOut(page);
    const caret = await caretBox(page);
    expect(await pageAt(page, caret.top + 2)).toBe(onPage + 1);
    // The desk followed the caret, down, and didn't jump back to the paragraph's top.
    const desk = await rect(page.locator("[data-doc-desk]"));
    expect(caret.top).toBeGreaterThanOrEqual(desk.top);
    expect(caret.bottom).toBeLessThanOrEqual(desk.bottom);
    expect(await deskScroll(page)).toBeGreaterThan(before);
    expect((await rect(long)).top).toBeLessThan(desk.top);
  });

  test("typing near a page's end and undoing it gives back the same pages", async ({ page }) => {
    const id = await make("typing", doc(...filler(18), para(words(1, 400)), ...filler(30, "Tail")));
    await openDocument(page, id);
    const first = await pagesOf(page);
    expect(first.gaps.length).toBeGreaterThanOrEqual(2);
    // The caret at the end of page 1's last line, ten characters typed there.
    const gap = body(page).locator("p", { hasText: "word1 " }).locator("[data-page-gap]");
    await centre(gap);
    const g = await rect(gap);
    const p = await rect(body(page).locator("p", { hasText: "word1 " }));
    await page.mouse.click(p.right - 2, g.top - LINE / 2);
    expect(await pageAt(page, (await caretTop(page)) + 2)).toBe(0);
    await page.keyboard.type(" pursuant ", { delay: 30 });
    await laidOut(page);
    const typed = await pagesOf(page);
    // Typed at the end of page 1's last line: the word goes on to page 2's first line.
    expect(typed.text).toContain("pursuant");
    expect(await pageAt(page, (await caretTop(page)) + 2)).toBe(1);
    // The same text always lays out the same: undo, redo, and the pages are as they were each time.
    for (let i = 0; i < 10; i++) await page.keyboard.press("ControlOrMeta+z");
    await laidOut(page);
    expect(await pagesOf(page)).toEqual(first);
    for (let i = 0; i < 10; i++) await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");
    await laidOut(page);
    expect(await pagesOf(page)).toEqual(typed);
    for (let i = 0; i < 10; i++) await page.keyboard.press("ControlOrMeta+z");
    await laidOut(page);
    expect(await pagesOf(page)).toEqual(first);

    // Ten characters taken away above the gap pull words up from page 2: page 1's last line is full
    // again, and the pages are the ones the same text gets when it's opened.
    await centre(gap);
    const g2 = await rect(gap);
    await page.mouse.click(p.left + 200, g2.top - LINE * 1.5);
    for (let i = 0; i < 10; i++) await page.keyboard.press("Backspace");
    await laidOut(page);
    await expect(status(page)).toHaveText("Saved");
    const shortened = await pagesOf(page);
    expect(shortened.text.length).toBe(first.text.length - 10);
    await openDocument(page, id);
    expect(await pagesOf(page)).toEqual(shortened);
  });

  test("a numbered item keeps its number on its first line when a page starts at it or inside it", async ({
    page,
  }) => {
    // Numbered clauses of one to six lines: some start a page, some split across one.
    const items = Array.from({ length: 40 }, (_, i) => ({
      type: "listItem",
      content: [lined(`Clause ${i + 1}`, 1 + (i % 6))],
    }));
    const id = await make("numbered", doc({ type: "orderedList", content: items }));
    await openDocument(page, id);
    const labelOf = (p: Locator) =>
      p.evaluate((el) => ({
        label: el.getAttribute("data-label"),
        drawn: getComputedStyle(el, "::before").content,
      }));
    // An item that starts a page: its gap is before the item, and its number is drawn.
    const before = body(page).locator("ol > [data-page-gap] + li > p").first();
    await expect(before).toBeAttached();
    const starts = await labelOf(before);
    expect(starts.label).toMatch(/^\d+\.$/);
    expect(starts.drawn).toContain(starts.label!);
    expect(
      Math.abs(
        (await rect(before)).top -
          (await textTopOf(page, await pageAt(page, (await rect(before)).top + 2))),
      ),
    ).toBeLessThan(1.5);
    // An item split across a page: its number stays on its first line, on the page before.
    const split = body(page).locator("li > p:has([data-page-gap])").first();
    await expect(split).toBeAttached();
    const splits = await labelOf(split);
    expect(splits.label).toMatch(/^\d+\.$/);
    expect(splits.drawn).toContain(splits.label!);
    const g = await rect(split.locator("[data-page-gap]"));
    expect((await rect(split)).top).toBeLessThan(g.top);
    await expectAccessible(page);
  });

  test("zoom scales the pages and leaves where they start alone", async ({ page }) => {
    const id = await make("zoom", doc(...filler(18), lined("Clause", 10), ...filler(40, "After")));
    await openDocument(page, id);
    const at100 = await pagesOf(page);
    const zoom = page
      .getByRole("toolbar", { name: "Formatting" })
      .getByRole("button", { name: /^Zoom(:|$)/ });
    await zoom.click();
    await page.getByRole("menu").getByRole("menuitemradio", { name: "150%", exact: true }).click();
    await expect(zoom).toHaveAccessibleName("Zoom: 150%");
    await expect
      .poll(
        async () =>
          (await rect(sheets(page).first())).bottom - (await rect(sheets(page).first())).top,
      )
      .toBeCloseTo(PAGE_H * 1.5, 0);
    await laidOut(page);
    const at150 = await pagesOf(page);
    expect(at150.sheets).toBe(at100.sheets);
    expect(at150.gaps.map((g) => g.at)).toEqual(at100.gaps.map((g) => g.at));
    // The second page's text starts at its head margin, scaled.
    const two = await rect(sheets(page).nth(1));
    const after = body(page).locator("p", { hasText: "Clause line 1" }).locator("[data-page-gap]");
    // Within a pixel: at 150% the browser draws on whole device pixels.
    expect(Math.abs((await rect(after)).bottom - two.top - TEXT_TOP * 1.5)).toBeLessThan(1.5);
    await zoom.click();
    await page.getByRole("menu").getByRole("menuitemradio", { name: "100%", exact: true }).click();
    await expect(zoom).toHaveAccessibleName("Zoom: 100%");
  });

  test("pages that start inside paragraphs, from page 3 on, stay right when typed on, undone and reopened", async ({
    page,
  }) => {
    // Thirty 7-line paragraphs: most pages start inside one, and the first turns on opening start
    // again from such a page.
    const id = await make(
      "lines",
      doc(...Array.from({ length: 30 }, (_, i) => lined(`P${i + 1}`, 7))),
    );
    await openDocument(page, id);
    const first = await pagesOf(page);
    expect(first.sheets).toBeGreaterThanOrEqual(6);
    await expectOneGapAPage(page);
    await expectNoStrayLines(page);

    // The first page from the 4th on whose page before starts inside a paragraph: typed on there, the
    // layout starts again from that page, at its line.
    const target = await page.evaluate(() => {
      const gaps = [...document.querySelectorAll('[aria-label="Document text"] [data-page-gap]')];
      for (let j = 3; j <= gaps.length; j++)
        if (gaps[j - 2]?.parentElement?.tagName === "P") return j;
      return -1;
    });
    expect(target).toBeGreaterThanOrEqual(3);
    const sheet = await rect(sheets(page).nth(target));
    await page.evaluate((y) => {
      const desk = document.querySelector<HTMLElement>("[data-doc-desk]")!;
      desk.scrollTop += y - desk.getBoundingClientRect().top - 200;
    }, sheet.top);
    const at = await rect(sheets(page).nth(target));
    const left = (await rect(body(page))).left;
    await page.mouse.click(left + 560, at.top + TEXT_TOP + LINE * 2.5);
    await expect(body(page)).toBeFocused();
    expect(await pageAt(page, (await caretTop(page)) + 2)).toBe(target);
    // Long enough to wrap its line: every page after it moves by a line.
    await page.keyboard.type(
      " and the words typed here run on past the end of the line, onto one more",
      {
        delay: 10,
      },
    );
    await laidOut(page);
    const typed = await pagesOf(page);
    expect(typed.gaps).not.toEqual(first.gaps);
    await expectOneGapAPage(page);
    await expectNoStrayLines(page);

    // Undone, the pages are as they were; redone, as typed.
    for (let i = 0; i < 5; i++) await page.keyboard.press("ControlOrMeta+z");
    await laidOut(page);
    expect(await pagesOf(page)).toEqual(first);
    for (let i = 0; i < 5; i++) await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");
    await laidOut(page);
    expect(await pagesOf(page)).toEqual(typed);
    await expectNoStrayLines(page);
    // The pages the same text gets when it's opened.
    await expect(status(page)).toHaveText("Saved");
    await openDocument(page, id);
    expect(await pagesOf(page)).toEqual(typed);
  });

  test("a table across three pages keeps its header copies and pages right when its rows and header change", async ({
    page,
  }) => {
    const rows = [
      ["Item", "Due", "Fee"],
      ...Array.from({ length: 75 }, (_, i) => [`Report ${i + 1}`, `Day ${(i + 1) * 30}`, "$4,500"]),
    ];
    const table: TestDocContent = {
      type: "table",
      content: rows.map((cells, r) => ({
        type: "tableRow",
        content: cells.map((value) => ({
          type: r === 0 ? "tableHeader" : "tableCell",
          content: [para(value)],
        })),
      })),
    };
    const id = await make("long table", doc(...filler(10), table, ...filler(10, "After")));
    await openDocument(page, id);
    const grid = body(page).locator("table");
    const copies = grid.locator("tr[data-page-clone]");
    const rowGaps = await grid.locator("tr[data-page-gap]").count();
    expect(rowGaps).toBeGreaterThanOrEqual(3);
    await expect(copies).toHaveCount(rowGaps);
    await expectOneGapAPage(page);
    await expectNoStrayLines(page);

    // A row on the third page or later gets a line longer: the rows after it move down.
    const pageOf = async (locator: Locator) => pageAt(page, (await rect(locator)).top + 2);
    const cells = grid.locator("tr:not([data-page-gap]):not([data-page-clone]) td");
    let cell = -1;
    for (let r = 40; r < 75 && cell < 0; r++)
      if ((await pageOf(cells.nth(r * 3))) >= 2) cell = r * 3;
    expect(cell).toBeGreaterThan(0);
    const report = cells.nth(cell).locator("p");
    await centre(report);
    await report.click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(
      " delivered with its appendices, schedules and the signed certificate",
      {
        delay: 5,
      },
    );
    await laidOut(page);
    await expectOneGapAPage(page);
    await expectNoStrayLines(page);
    await expect(copies).toHaveCount(await grid.locator("tr[data-page-gap]").count());
    const typed = await pagesOf(page);
    await expect(status(page)).toHaveText("Saved");
    await openDocument(page, id);
    expect(await pagesOf(page)).toEqual(typed);

    // The header changes, as tall: every copy of it changes too.
    const header = grid.locator("th").first().locator("p");
    await centre(header);
    await header.click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" name", { delay: 10 });
    await laidOut(page);
    for (const text of await copies.allTextContents())
      expect(text).toMatch(/^Item name\s*Due\s*Fee$/);
    // Then taller, by a line: every copy as tall, and every page's text still inside it.
    await page.keyboard.type(" and its full description as the schedule lists it", { delay: 5 });
    await laidOut(page);
    const height =
      (await rect(grid.locator("tr").first())).bottom -
      (await rect(grid.locator("tr").first())).top;
    for (const copy of await copies.all()) {
      const r = await rect(copy);
      expect(Math.abs(r.bottom - r.top - height)).toBeLessThan(1);
      expect(await copy.textContent()).toContain("its full description");
    }
    await expectOneGapAPage(page);
    await expectNoStrayLines(page);
    const retitled = await pagesOf(page);
    await expect(status(page)).toHaveText("Saved");
    await openDocument(page, id);
    expect(await pagesOf(page)).toEqual(retitled);
  });

  test("Pageless and a narrow window have no pages or gaps", async ({ page }) => {
    const id = await make("pageless", doc(...filler(60)));
    await openDocument(page, id);
    await expect(gaps(page)).toHaveCount(2);
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent("spector:docs-command", { detail: { id: "page_setup" } }),
      ),
    );
    const dialog = page.getByRole("dialog", { name: "Page setup" });
    await dialog.getByRole("tab", { name: "Pageless" }).click();
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(gaps(page)).toHaveCount(0);
    await expect(sheets(page)).toHaveCount(0);

    // Back to pages, then a window too narrow for a whole page: no gaps there either.
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent("spector:docs-command", { detail: { id: "page_setup" } }),
      ),
    );
    await dialog.getByRole("tab", { name: "Pages" }).click();
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(gaps(page)).toHaveCount(2);
    await page.setViewportSize({ width: 700, height: 800 });
    await expect(gaps(page)).toHaveCount(0);
    await expect(sheets(page).first()).toBeHidden();
  });
});
