import { expect, test, type Page } from "@playwright/test";
import { longAgreement } from "@spector/core/docs";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * A long agreement stays quick to write in: longAgreement(300), a 300-page master services agreement
 * with numbered articles, sections and clauses, opens with its first page drawn within a second of
 * the editor loading, and typing on page 150 keeps each key under a frame (16 ms) at the 95th
 * percentile, as do Enter and Backspace in the clause where page 150 ends, which add and take away a
 * numbered item across the page's end. Run alone, never with the other Docs specs: `pnpm
 * e2e:docs:perf` (its own Playwright project, docs-perf). It measures the dev server's build, so what
 * it asserts is a floor, not a production figure; it prints what it measured.
 *
 * Keys: the browser's Event Timing entries (`PerformanceObserver`, type `event`, `durationThreshold:
 * 16`, buffered), whose duration runs from the key's arrival to the next frame painted after it. Only
 * events of 16 ms or more are reported, so a keydown with no entry took less than that.
 *
 * Page 1: from the editor loading to page 1 drawn. An init script notes when Tiptap makes the editor's
 * view (it sets `editor` on the view's element) and when that element joins the page. The time runs
 * from the start of the long animation frame (`long-animation-frame` entries) in which the view was
 * made, or from its making when that frame wasn't long, to the end of the long animation frame in
 * which the element joined the page, whose rendering laid the text out and painted page 1; when that
 * frame wasn't long, to the timestamp of the second `requestAnimationFrame` after it joined, which
 * starts only once the frame that drew page 1 has ended. The pages after the first few are laid out
 * while the editor is idle; it prints how long after page 1 the last one was.
 */

const PREFIX = "Performance spec:";
const PAGES = 300;
/** `SPECTOR_PERF_FOOTNOTES=0` measures the agreement without its footnotes, to compare with a build before them. */
const FOOTNOTES = process.env.SPECTOR_PERF_FOOTNOTES !== "0";
const TYPED = "The Provider shall give the Client notice in writing of any change to the Services";
/** 100 characters to type. */
const KEYS = `${TYPED}${" in good time".repeat(2)}`.slice(0, 100);

const MAC = process.platform === "darwin";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = MAC ? "Control+e" : "End";
/** Enter then Backspace, this many times: a numbered item made and taken away again. */
const ENTERS = 10;

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });

type Timing = { name: string; start: number; duration: number };
type Perf = {
  /** When Tiptap made each editor view, by the order it made them. */
  views: number[];
  /** The view that joined the page first: when it was made, and the second frame after it joined. */
  shown: { made: number; joined: number; painted: number } | null;
  frames: { start: number; end: number }[];
  events: Timing[];
};

/**
 * Before the page's own scripts: notes when Tiptap makes an editor view (it sets `editor` on the
 * view's element), when that element joins the page and the second animation frame after, and every
 * long animation frame and slow event the browser reports.
 */
function watchTheEditor() {
  const perf: Perf = { views: [], shown: null, frames: [], events: [] };
  (window as unknown as { __docsPerf: Perf }).__docsPerf = perf;
  const made = new Map<HTMLElement, number>();
  Object.defineProperty(HTMLElement.prototype, "editor", {
    configurable: true,
    set(this: HTMLElement, value: unknown) {
      Object.defineProperty(this, "editor", {
        value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      const at = performance.now();
      perf.views.push(at);
      made.set(this, at);
    },
  });
  new MutationObserver((_, observer) => {
    for (const [dom, at] of made) {
      if (!dom.isConnected) continue;
      observer.disconnect();
      const joined = performance.now();
      requestAnimationFrame(() =>
        requestAnimationFrame((painted) => {
          perf.shown = { made: at, joined, painted };
        }),
      );
      return;
    }
  }).observe(document, { childList: true, subtree: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      perf.frames.push({ start: e.startTime, end: e.startTime + e.duration });
  }).observe({ type: "long-animation-frame", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      perf.events.push({ name: e.name, start: e.startTime, duration: e.duration });
  }).observe({ type: "event", durationThreshold: 16, buffered: true } as PerformanceObserverInit);
}

const perfOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { __docsPerf: Perf }).__docsPerf);

/** How long each keydown since `from` took, of those the browser reported (16 ms or more). */
const keydownsSince = (perf: Perf, from: number) =>
  perf.events.filter((e) => e.name === "keydown" && e.start >= from).map((e) => e.duration);

/** The p-th percentile of n keys, `slow` being the durations the browser reported (the rest under 16 ms). */
function percentile(slow: number[], n: number, p: number): number {
  const all = [...slow, ...Array<number>(Math.max(0, n - slow.length)).fill(0)].sort(
    (a, b) => a - b,
  );
  return all[Math.ceil((p / 100) * all.length) - 1] ?? 0;
}

// No trace: recording one snapshots the whole page before each key, in the page's own thread.
test.use({ trace: "off" });

test.describe("a 300-page agreement, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  test.afterEach(() => deleteDocumentsTitledLike(PREFIX));

  test("the first page shows within a second, and typing, Enter and Backspace on page 150 keep up", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const id = await createTestDocument({
      title: `${PREFIX} Master services agreement`,
      matterNumber: CONTRACT.number,
      content: longAgreement(PAGES, 1, { footnotes: FOOTNOTES }) as TestDocContent,
    });
    await page.addInitScript(watchTheEditor);
    await page.goto(`/docs/${id}`);
    await expect(body(page)).toBeVisible({ timeout: 60_000 });
    await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
    await expectLeaseSettled(page);
    await expect.poll(async () => (await perfOf(page)).shown, { timeout: 30_000 }).not.toBeNull();

    // Page 1: from the start of the frame that made the view to the end of the one that drew it.
    const loaded = await perfOf(page);
    const shown = loaded.shown!;
    const frameAt = (t: number) => loaded.frames.find((f) => f.start <= t && t <= f.end);
    const from = frameAt(shown.made)?.start ?? shown.made;
    const firstPage = (frameAt(shown.joined)?.end ?? shown.painted) - from;

    // The text is laid out on pages after the first frame, a few at a time while the editor is idle:
    // a sheet for each.
    const layoutFrom = Date.now();
    await expect(body(page)).toHaveAttribute("data-layout", "done", { timeout: 120_000 });
    const layoutMs = Date.now() - layoutFrom;
    const sheets = "[data-doc-sheet] > [data-page]";
    const pages = await page.locator(sheets).count();
    console.log(
      `[spector] docs performance: ${pages} pages, page 1 in ${Math.round(firstPage)} ms, all pages laid out ${layoutMs} ms later`,
    );

    // The caret in a paragraph on page 150: the first one below page 149's sheet.
    const blocks = body(page).locator("xpath=./p");
    const target = await blocks.evaluateAll((all, sheets) => {
      const ends = [...document.querySelectorAll<HTMLElement>(sheets)];
      const line = ends[148]?.getBoundingClientRect().bottom ?? Infinity;
      return all.findIndex((p) => p.getBoundingClientRect().top > line);
    }, sheets);
    expect(target, "a paragraph on page 150").toBeGreaterThanOrEqual(0);
    const paragraph = blocks.nth(target);
    await paragraph.scrollIntoViewIfNeeded();
    await paragraph.click();
    await expect(status(page)).toHaveText("Saved");

    const start = await page.evaluate(() => performance.now());
    await page.keyboard.type(KEYS, { delay: 20 });
    await expect(paragraph).toContainText(KEYS);
    await expect(status(page)).toHaveText("Saved", { timeout: 30_000 });

    const keys = keydownsSince(await perfOf(page), start);
    const p95 = percentile(keys, KEYS.length, 95);

    // Enter and Backspace at the end of the last clause that starts on page 150: a new numbered item
    // there runs across the page's end, and Backspace takes it away. Each renumbers the list.
    const clauses = body(page).locator("xpath=.//li/p");
    const clause = await clauses.evaluateAll((all, sheets) => {
      const ends = [...document.querySelectorAll<HTMLElement>(sheets)];
      const line = ends[149]?.getBoundingClientRect().bottom ?? -Infinity;
      return all.findLastIndex((p) => p.getBoundingClientRect().top < line);
    }, sheets);
    expect(clause, "a clause on page 150").toBeGreaterThanOrEqual(0);
    const last = clauses.nth(clause);
    await last.scrollIntoViewIfNeeded();
    const box = (await last.boundingBox())!;
    await last.click({ position: { x: box.width - 2, y: box.height - 4 } });
    await page.keyboard.press(LINE_END);
    const items = await body(page).locator("li").count();
    const pressed = await page.evaluate(() => performance.now());
    for (let i = 0; i < ENTERS; i++) {
      await page.keyboard.press("Enter", { delay: 20 });
      await page.keyboard.press("Backspace", { delay: 20 });
    }
    await expect(body(page).locator("li")).toHaveCount(items);
    await expect(status(page)).toHaveText("Saved", { timeout: 30_000 });
    const pressedKeys = keydownsSince(await perfOf(page), pressed);
    const enterP95 = percentile(pressedKeys, ENTERS * 2, 95);

    const measured = {
      pages,
      firstPageMs: Math.round(firstPage),
      viewToPaintMs: Math.round(shown.painted - shown.made),
      viewsMade: loaded.views.length,
      allPagesLaidOutMs: layoutMs,
      keydownP95Ms: p95,
      keydownsOver16Ms: keys.length,
      slowestKeydownMs: Math.max(0, ...keys),
      enterBackspaceP95Ms: enterP95,
      enterBackspaceOver16Ms: pressedKeys.length,
      slowestEnterBackspaceMs: Math.max(0, ...pressedKeys),
    };
    console.log(`[spector] docs performance: ${JSON.stringify(measured)}`);
    test.info().annotations.push({ type: "measured", description: JSON.stringify(measured) });

    // Each budget is checked, and all of them reported.
    expect.soft(firstPage, "page 1 drawn within 1 s of the editor loading").toBeLessThan(1000);
    expect.soft(p95, "95th percentile of keydown durations, typing").toBeLessThan(16);
    expect
      .soft(enterP95, "95th percentile of keydown durations, Enter and Backspace")
      .toBeLessThan(16);
  });

  test("measures typing in the text and in the header, with a header and Page N of M on every page", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const line = (...content: TestDocContent[]): TestDocContent => ({
      type: "doc",
      content: [{ type: "paragraph", content }],
    });
    const words = (value: string) => ({ type: "text", text: value });
    const agreement = longAgreement(PAGES, 1, { footnotes: FOOTNOTES }) as TestDocContent;
    const id = await createTestDocument({
      title: `${PREFIX} With headers`,
      matterNumber: CONTRACT.number,
      content: {
        ...agreement,
        attrs: {
          ...agreement.attrs,
          header: line(words("Master services agreement")),
          footer: line(words("Page "), { type: "pageNumber" }, words(" of "), {
            type: "pageCount",
          }),
        },
      },
    });
    await page.addInitScript(watchTheEditor);
    await page.goto(`/docs/${id}`);
    await expect(body(page)).toBeVisible({ timeout: 60_000 });
    await expectLeaseSettled(page);
    // Before the layout starts (in idle time after page 1 is drawn) there's none to do, which is "done" too.
    const sheets = page.locator("[data-doc-sheet] > [data-page]");
    await expect.poll(() => sheets.count(), { timeout: 60_000 }).toBeGreaterThan(1);
    await expect(body(page)).toHaveAttribute("data-layout", "done", { timeout: 120_000 });
    const pages = await sheets.count();
    await expect(page.locator("[data-page-footer]")).toHaveCount(pages);

    /** Types KEYS where the caret is, and gives the keydowns' 95th percentile and slowest. */
    const typed = async () => {
      const start = await page.evaluate(() => performance.now());
      await page.keyboard.type(KEYS, { delay: 20 });
      await expect(status(page)).toHaveText("Saved", { timeout: 30_000 });
      const keys = keydownsSince(await perfOf(page), start);
      return { p95Ms: percentile(keys, KEYS.length, 95), slowestMs: Math.max(0, ...keys) };
    };

    const sheet = sheets.nth(149);
    await sheet.evaluate((el) => {
      const desk = el.closest<HTMLElement>("[data-doc-desk]")!;
      desk.scrollTop += el.getBoundingClientRect().top - desk.getBoundingClientRect().top - 40;
    });
    const box = (await sheet.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + 250);
    await expect(body(page)).toBeFocused();
    const text = await typed();

    await page.mouse.click(box.x + box.width / 2, box.y + 60, { clickCount: 2 });
    const header = page.getByRole("textbox", { name: "Header, page 150" });
    await expect(header).toBeFocused();
    const inHeader = await typed();
    await expect(header).toContainText(KEYS);

    const measured = { pages, typingInText: text, typingInHeader: inHeader };
    console.log(`[spector] docs performance, with headers: ${JSON.stringify(measured)}`);
    test.info().annotations.push({ type: "measured", description: JSON.stringify(measured) });
  });
});
