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
 * Headers, footers and page numbers (Task 16): typed once, on every page; page 1's own with Different
 * first page; page numbers and the page count counted per page; edited in place by a double-click or
 * from Insert, Escape or a click going back to the text; undone with the text and saved with it. One
 * taller than its margin pushes the text in. Pageless and a narrow window have none. Every document a
 * test changes is made for it.
 *
 * A page is 1056 px tall with 12 px of desk after it; a header starts 48 px from the page's edge, its
 * lines 24 px tall, the text at 96 px.
 */

const PREFIX = "Headers spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = process.platform === "darwin" ? "Control+e" : "End";
const EDGE = 48;
const LINE = 24;
const TEXT_TOP = 96;

const text = (value: string) => ({ type: "text", text: value });
const para = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const filler = (n: number) => Array.from({ length: n }, (_, i) => para(text(`Filler ${i + 1}.`)));
const doc = (content: TestDocContent[], attrs?: Record<string, unknown>): TestDocContent => ({
  type: "doc",
  content,
  ...(attrs ? { attrs } : {}),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const sheets = (page: Page) => page.locator("[data-doc-sheet] > [data-page]");
const gaps = (page: Page) => body(page).locator("[data-page-gap]");
/** The editor of a page's header or footer, while it's being edited. */
const editing = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await settled(page);
}
async function settled(page: Page) {
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expectLeaseSettled(page);
  // Before the layout starts there's none to do, which is "done" too: every document here has pages.
  await expect.poll(() => sheets(page).count()).toBeGreaterThan(1);
  await laidOut(page);
}
const laidOut = (page: Page) => expect(body(page)).toHaveAttribute("data-layout", "done");
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);

const rect = (locator: Locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });

/** What each page draws as its header or footer, its numbers as they're drawn; null for none. */
const drawn = (page: Page, kind: "header" | "footer") =>
  sheets(page).evaluateAll(
    (all, kind) =>
      all.map((sheet) => {
        const part = sheet.querySelector(`[data-page-${kind}]`);
        if (!part) return null;
        return [...part.querySelectorAll("p")]
          .map((line) => {
            const walker = document.createTreeWalker(line, NodeFilter.SHOW_ALL);
            let out = "";
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (node.nodeType === Node.TEXT_NODE) out += node.textContent;
              else if ((node as Element).matches("[data-page-field]"))
                out += getComputedStyle(node as Element, "::before").content.replaceAll('"', "");
            }
            return out;
          })
          .join("\n");
      }),
    kind,
  );

/** A double-click (or a click) in a page's top or bottom margin. */
async function clickMargin(
  page: Page,
  i: number,
  kind: "header" | "footer",
  { clicks = 2 }: { clicks?: number } = {},
) {
  await sheets(page)
    .nth(i)
    .evaluate((el, kind) => {
      const desk = el.closest<HTMLElement>("[data-doc-desk]")!;
      const r = el.getBoundingClientRect();
      const edge = kind === "header" ? r.top : r.bottom;
      desk.scrollTop += edge - desk.getBoundingClientRect().top - desk.clientHeight / 2;
    }, kind);
  const r = await rect(sheets(page).nth(i));
  const y = kind === "header" ? r.top + EDGE + 10 : r.bottom - EDGE - 10;
  await page.mouse.click((r.left + r.right) / 2, y, { clickCount: clicks });
}

const scrollTop = (page: Page) =>
  page.locator("[data-doc-desk]").evaluate((desk) => Math.round(desk.scrollTop));

/** Where page `i`'s text starts, from its top edge. */
async function textTop(page: Page, i: number) {
  const sheet = (await rect(sheets(page).nth(i))).top;
  if (i === 0) return (await rect(body(page).locator("p").first())).top - sheet;
  return (await rect(gaps(page).nth(i - 1))).bottom - sheet;
}

/**
 * Undo or redo as the system asks the browser for it: with its keys, which do it unless the page
 * takes them (Playwright's own ⌘Z on a Mac is the key alone), or from the browser's Edit menu.
 */
async function browsers(page: Page, command: "undo" | "redo", from: "keys" | "menu") {
  const devtools = await page.context().newCDPSession(page);
  const mac = process.platform === "darwin";
  const key = {
    ...(from === "menu"
      ? { key: "F13", code: "F13", windowsVirtualKeyCode: 124 }
      : { key: "z", code: "KeyZ", windowsVirtualKeyCode: 90 }),
    modifiers: from === "menu" ? 0 : (mac ? 4 : 2) + (command === "redo" ? 8 : 0),
  };
  await devtools.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    commands: [command],
    ...key,
  });
  await devtools.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  await devtools.detach();
}

/** An item of the page's Edit menu. */
async function edit(page: Page, item: string) {
  await page
    .getByRole("menubar", { name: "Menus" })
    .getByRole("menuitem", { name: "Edit" })
    .click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** Insert > a submenu > an item. */
async function insert(page: Page, submenu: string, item: string) {
  await page
    .getByRole("menubar", { name: "Menus" })
    .getByRole("menuitem", { name: "Insert" })
    .click();
  await page.getByRole("menuitem", { name: submenu }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

const command = (page: Page, id: string) =>
  page.evaluate(
    (id) => window.dispatchEvent(new CustomEvent("spector:docs-command", { detail: { id } })),
    id,
  );

test.describe("headers and footers, as Dana Okafor", () => {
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

  test("a header typed once is on every page, is undone with the text, and is there after a reload", async ({
    page,
  }) => {
    const id = await make("typed once", doc(filler(60)));
    await openDocument(page, id);
    await expect(sheets(page)).toHaveCount(3);
    await clickMargin(page, 1, "header");
    const header = editing(page, "Header, page 2");
    await expect(header).toBeFocused();
    // It's where it will be drawn: half an inch from the page's edge.
    expect((await rect(header)).top - (await rect(sheets(page).nth(1))).top).toBeCloseTo(EDGE, 0);
    await expectAccessible(page);

    await page.keyboard.type("Marrow & Lisle LLP");
    const all = ["Marrow & Lisle LLP", null, "Marrow & Lisle LLP"];
    await expect.poll(() => drawn(page, "header")).toEqual(all);
    // The arrows stay in it.
    for (let i = 0; i < 4; i += 1) await page.keyboard.press("ArrowDown");
    await expect(header).toBeFocused();

    // Escape goes back to the text, on the page that was being edited.
    await page.keyboard.press("Escape");
    await expect(header).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect.poll(() => drawn(page, "header")).toEqual(Array(3).fill("Marrow & Lisle LLP"));
    await expect(body(page)).not.toContainText("Marrow");
    expect(await drawn(page, "footer")).toEqual([null, null, null]);

    // One undo from the text takes the header's typing back; redo brings it.
    await page.keyboard.press(`${MOD}+z`);
    await expect.poll(() => drawn(page, "header")).toEqual([null, null, null]);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await expect.poll(() => drawn(page, "header")).toEqual(Array(3).fill("Marrow & Lisle LLP"));
    await saved(page);

    await page.reload();
    await settled(page);
    await expect.poll(() => drawn(page, "header")).toEqual(Array(3).fill("Marrow & Lisle LLP"));
    const after = (await documentContent(id)) as TestDocContent;
    expect(after.content?.map((block) => block.content?.[0]?.text)).toEqual(
      Array.from({ length: 60 }, (_, i) => `Filler ${i + 1}.`),
    );
    await expectAccessible(page);
  });

  test("undo in a header undoes it there, and a click in another page's goes to that one", async ({
    page,
  }) => {
    const id = await make("undo", doc(filler(60)));
    await openDocument(page, id);
    await clickMargin(page, 0, "footer");
    const footer = editing(page, "Footer, page 1");
    await expect(footer).toBeFocused();
    await page.keyboard.type("Draft");
    await page.waitForTimeout(700);
    await page.keyboard.type(" for review");
    await expect(footer).toHaveText("Draft for review");
    const scrolled = await page.locator("[data-doc-desk]").evaluate((desk) => desk.scrollTop);
    await page.keyboard.press(`${MOD}+z`);
    await expect(footer).toHaveText("Draft");
    await expect(footer).toBeFocused();
    expect(await page.locator("[data-doc-desk]").evaluate((desk) => desk.scrollTop)).toBe(scrolled);
    await expect.poll(() => drawn(page, "footer")).toEqual([null, "Draft", "Draft"]);

    await clickMargin(page, 1, "header", { clicks: 1 });
    await expect(editing(page, "Header, page 2")).toBeFocused();
    await expect(footer).toHaveCount(0);

    // The toolbar's bold is the header's; what a header can't have is off.
    const toolbar = page.getByRole("toolbar", { name: "Formatting" });
    await toolbar.getByRole("button", { name: /^Bold/ }).click();
    await expect(toolbar.getByRole("button", { name: /^Bold/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(toolbar.getByRole("button", { name: /^Text color/ })).toBeDisabled();
    await page.keyboard.type("Privileged");
    await expect(editing(page, "Header, page 2").locator("strong")).toHaveText("Privileged");

    // A click in the text goes back to it.
    await body(page).locator("p", { hasText: "Filler 30." }).click();
    await expect(body(page)).toBeFocused();
    await expect(editing(page, "Header, page 2")).toHaveCount(0);
    await expect(sheets(page).nth(2).locator("[data-page-header] strong")).toHaveText("Privileged");
    await expect(toolbar.getByRole("button", { name: /^Bold/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("Different first page gives page 1 its own header, and Remove takes one off", async ({
    page,
  }) => {
    const id = await make(
      "first page",
      doc(filler(60), { header: doc([para(text("Engagement letter"))]) }),
    );
    await openDocument(page, id);
    await expect.poll(() => drawn(page, "header")).toEqual(Array(3).fill("Engagement letter"));

    // From the menu: the caret's page's.
    await insert(page, "Headers & footers", "Header");
    await expect(editing(page, "Header, page 1")).toBeFocused();
    await page.getByRole("checkbox", { name: "Different first page" }).click();
    const first = editing(page, "First page header, page 1");
    await expect(first).toHaveText("");
    await first.click();
    await page.keyboard.type("Letterhead");
    await page.keyboard.press("Escape");
    await expect
      .poll(() => drawn(page, "header"))
      .toEqual(["Letterhead", "Engagement letter", "Engagement letter"]);

    await clickMargin(page, 2, "header");
    await page.getByRole("button", { name: "Remove header" }).click();
    await expect(body(page)).toBeFocused();
    await expect.poll(() => drawn(page, "header")).toEqual(["Letterhead", null, null]);
    await saved(page);
    expect(((await documentContent(id)) as TestDocContent).attrs).toMatchObject({
      header: null,
      differentFirstPage: true,
    });
  });

  test("page numbers count per page, with the page count beside them", async ({ page }) => {
    const id = await make("numbers", doc(filler(60)));
    await openDocument(page, id);
    await insert(page, "Page numbers", "Bottom right, every page");
    await expect.poll(() => drawn(page, "footer")).toEqual(["1", "2", "3"]);
    const number = sheets(page).nth(1).locator("[data-page-footer] p");
    await expect(number).toHaveCSS("text-align", "right");

    await clickMargin(page, 1, "footer");
    await expect(editing(page, "Footer, page 2")).toBeFocused();
    // The click is left of the number: the caret goes before it, and an arrow takes it past.
    await page.keyboard.type("Page ");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type(" of ");
    await insert(page, "Page numbers", "Page count");
    await expect(editing(page, "Footer, page 2")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect
      .poll(() => drawn(page, "footer"))
      .toEqual(["Page 1 of 3", "Page 2 of 3", "Page 3 of 3"]);

    // A page more counts everywhere.
    await body(page).locator("p", { hasText: "Filler 60." }).click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.press(`${MOD}+Enter`);
    await expect(sheets(page)).toHaveCount(4);
    await expect
      .poll(() => drawn(page, "footer"))
      .toEqual(["Page 1 of 4", "Page 2 of 4", "Page 3 of 4", "Page 4 of 4"]);
  });

  test("typing in the text redraws no page's header or footer", async ({ page }) => {
    const number = para(text("Page "), { type: "pageNumber" }, text(" of "), { type: "pageCount" });
    const id = await make(
      "no redraw",
      doc(filler(60), { header: doc([para(text("Confidential"))]), footer: doc([number]) }),
    );
    await openDocument(page, id);
    await expect
      .poll(() => drawn(page, "footer"))
      .toEqual(["Page 1 of 3", "Page 2 of 3", "Page 3 of 3"]);
    await body(page).locator("p", { hasText: "Filler 12." }).click();
    await page.evaluate(() => {
      const seen = { changes: 0 };
      (window as unknown as { __sheets: typeof seen }).__sheets = seen;
      const observer = new MutationObserver((list) => (seen.changes += list.length));
      for (const sheet of document.querySelectorAll("[data-doc-sheet] > [data-page]"))
        observer.observe(sheet, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
    });
    await page.keyboard.type(" More words, then another line of them.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("A paragraph more.");
    await laidOut(page);
    await saved(page);
    expect(
      await page.evaluate(
        () => (window as unknown as { __sheets: { changes: number } }).__sheets.changes,
      ),
    ).toBe(0);
  });

  test("page numbers from page 2 leave page 1 without one", async ({ page }) => {
    const id = await make("from page 2", doc(filler(60)));
    await openDocument(page, id);
    await insert(page, "Page numbers", "Top right, from page 2");
    await expect.poll(() => drawn(page, "header")).toEqual([null, "2", "3"]);
  });

  test("a header taller than its margin pushes the text down on the pages it's on", async ({
    page,
  }) => {
    const lines = ["Marrow & Lisle LLP", "400 Harbor Street", "Suite 12", "Portland, Maine"];
    const id = await make(
      "tall",
      doc(filler(60), {
        header: doc(lines.map((line) => para(text(line)))),
        firstHeader: doc([para(text("Short"))]),
        differentFirstPage: true,
      }),
    );
    await openDocument(page, id);
    expect(await textTop(page, 0)).toBeCloseTo(TEXT_TOP, 0);
    expect(await textTop(page, 1)).toBeCloseTo(EDGE + lines.length * LINE, 0);
    expect(await textTop(page, 2)).toBeCloseTo(EDGE + lines.length * LINE, 0);
    // The header is above the text, none of it behind.
    const drawnAt = await rect(sheets(page).nth(1).locator("[data-page-header]"));
    expect(drawnAt.bottom).toBeLessThanOrEqual((await rect(gaps(page).first())).bottom + 0.5);

    // Edited back to fit its margin, the text comes back up.
    await clickMargin(page, 1, "header");
    await page.getByRole("button", { name: "Remove header" }).click();
    await laidOut(page);
    await expect.poll(() => textTop(page, 1)).toBeCloseTo(TEXT_TOP, 0);
  });

  test("a header that grows leaves the page where it is, whatever was typed in the text before", async ({
    page,
  }) => {
    const id = await make("grows", doc(filler(60)));
    await openDocument(page, id);
    // Typing on page 3 that moves no page.
    await body(page).locator("p", { hasText: "Filler 55." }).click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" More");
    await saved(page);
    await laidOut(page);

    await clickMargin(page, 0, "header");
    const header = editing(page, "Header, page 1");
    await expect(header).toBeFocused();
    await page.keyboard.type("Marrow & Lisle LLP");
    await page.keyboard.press("Enter");
    await page.keyboard.type("400 Harbor Street");
    const before = await scrollTop(page);
    await page.keyboard.press("Enter");
    await expect.poll(() => textTop(page, 0)).toBeCloseTo(EDGE + 3 * LINE, 0);
    await laidOut(page);
    expect(await scrollTop(page)).toBe(before);
    await expect(header).toBeFocused();
  });

  test("undo and redo past the end change nothing in a header", async ({ page }) => {
    const acme = doc([para(text("Acme"))]);
    const id = await make("past the end", doc(filler(60), { header: acme }));
    await openDocument(page, id);
    await clickMargin(page, 0, "header");
    const header = editing(page, "Header, page 1");
    await expect(header).toBeFocused();
    await page.keyboard.press(LINE_END);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("x");
    await expect(header).toHaveText("Acxme");
    // Each way of asking for it, at and past each end.
    const steps = [
      ["undo", "keys", "Acme"],
      ["undo", "keys", "Acme"],
      ["undo", "menu", "Acme"],
      ["redo", "keys", "Acxme"],
      ["redo", "keys", "Acxme"],
      ["redo", "menu", "Acxme"],
      ["undo", "menu", "Acme"],
      ["undo", "menu", "Acme"],
      // (The browser offers Redo in its menu only after an undo of its own.)
      ["redo", "keys", "Acxme"],
      ["undo", "keys", "Acme"],
    ] as const;
    for (const [i, [command, from, left]] of steps.entries()) {
      await browsers(page, command, from);
      await page.waitForTimeout(100);
      expect(await header.textContent(), `${i + 1}: ${command} from the ${from}`).toBe(left);
    }
    await expect(header).toBeFocused();
    await saved(page);
    expect(((await documentContent(id)) as TestDocContent).attrs?.header).toEqual(acme);
  });

  test("undo from a header goes to the text once it's the text it changes", async ({ page }) => {
    const id = await make("undo to the text", doc(filler(60)));
    await openDocument(page, id);
    const clause = body(page).locator("p", { hasText: "Filler 55." });
    await clause.click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" A sentence.");
    await expect(clause).toHaveText("Filler 55. A sentence.");

    await clickMargin(page, 0, "header");
    const header = editing(page, "Header, page 1");
    await expect(header).toBeFocused();
    await page.keyboard.type("Draft");
    await page.keyboard.press(`${MOD}+z`);
    await expect(header).toHaveText("");
    await expect(header).toBeFocused();
    await expect(clause).not.toBeInViewport();

    await page.keyboard.press(`${MOD}+z`);
    await expect(clause).toHaveText("Filler 55.");
    await expect(header).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect(clause).toBeInViewport();

    // So from the menu, and for Redo.
    await clickMargin(page, 0, "header");
    await expect(header).toBeFocused();
    await expect(clause).not.toBeInViewport();
    await edit(page, "Redo");
    await expect(clause).toHaveText("Filler 55. A sentence.");
    await expect(header).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect(clause).toBeInViewport();
    await page.keyboard.press(`${MOD}+z`);
    await expect(clause).toHaveText("Filler 55.");
    await page.keyboard.type(" Kept.");
    await expect(clause).toHaveText("Filler 55. Kept.");
  });

  test("Edit's items act on the header being edited, not on the text", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const id = await make(
      "edit menu",
      doc(filler(60), { header: doc([para(text("Marrow & Lisle"))]) }),
    );
    await openDocument(page, id);
    const first = body(page).locator("p").first();
    await first.click({ clickCount: 3 });
    await clickMargin(page, 0, "header");
    const header = editing(page, "Header, page 1");
    await expect(header).toBeFocused();

    await edit(page, "Select all");
    await expect(header).toBeFocused();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe("Marrow & Lisle");
    await edit(page, "Cut");
    await expect(header).toHaveText("");
    await expect.poll(() => drawn(page, "header")).toEqual([null, null, null]);
    await edit(page, "Paste");
    await expect(header).toHaveText("Marrow & Lisle");
    await expect(header).toBeFocused();
    await page.keyboard.type(" LLP");
    await expect
      .poll(() => drawn(page, "header"))
      .toEqual([null, "Marrow & Lisle LLP", "Marrow & Lisle LLP"]);
    await expect(first).toHaveText("Filler 1.");
  });

  test("a header longer than its page is cut to its room, and all of it is reached to edit", async ({
    page,
  }) => {
    const long = (name: string) =>
      doc(Array.from({ length: 60 }, (_, i) => para(text(`${name} ${i + 1}.`))));
    const id = await make(
      "longer than a page",
      doc(filler(12), {
        firstHeader: long("Head"),
        footer: long("Foot"),
        differentFirstPage: true,
      }),
    );
    await openDocument(page, id);
    const inch = 96;
    const sheet = await rect(sheets(page).first());
    const head = sheets(page).first().locator("[data-page-header]");
    // Down to the inch of text page 1 keeps above its foot, and no more of it drawn than a page holds.
    expect((await rect(head)).bottom).toBeCloseTo(sheet.bottom - 2 * inch, 0);
    expect(await head.locator("p").count()).toBeLessThanOrEqual((sheet.bottom - sheet.top) / LINE);
    await expect(head).toContainText("Head 1.");
    const last = sheets(page).last();
    const foot = last.locator("[data-page-footer]");
    expect((await rect(foot)).top).toBeCloseTo((await rect(last)).top + 2 * inch, 0);
    await expect(foot).toContainText("Foot 1.");

    // Edited, it keeps to its room too, and scrolls in it.
    await clickMargin(page, 0, "header");
    const header = editing(page, "First page header, page 1");
    await expect(header).toBeFocused();
    await expect(header.locator("p")).toHaveCount(60);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
    await page.keyboard.type(" End");
    const end = header.locator("p").last();
    await expect(end).toHaveText("Head 60. End");
    await expect(end).toBeInViewport();
    const foreground = await rect(sheets(page).first());
    expect((await rect(end)).bottom).toBeLessThanOrEqual(foreground.bottom - 2 * inch + 1);
    // The text is kept whole.
    await expect
      .poll(async () => {
        const stored = (await documentContent(id)) as TestDocContent;
        return (stored.attrs?.firstHeader as TestDocContent).content?.map(
          (line) => line.content?.[0]?.text,
        );
      })
      .toEqual(Array.from({ length: 60 }, (_, i) => `Head ${i + 1}.${i === 59 ? " End" : ""}`));
  });

  test("editing one keeps to it: keys while it opens, the ruler, its tick box, a web address, and what's cut", async ({
    page,
  }) => {
    const id = await make(
      "keeps to it",
      doc(filler(60), { header: doc([para(text("Engagement letter"))]) }),
    );
    await openDocument(page, id);
    // Read out once for a screen reader, after the text: what the sheets draw says nothing.
    const read = page.getByRole("region", { name: "Headers and footers" });
    await expect(read.getByRole("group", { name: "Header" })).toHaveText("Engagement letter");
    const indents = page.locator("[data-doc-ruler]").getByRole("slider");
    await expect(indents.first()).not.toHaveAttribute("aria-disabled", "true");

    // Keys right after the double-click never land in the text.
    await body(page).locator("p").first().click();
    const before = await body(page).innerText();
    await clickMargin(page, 0, "header");
    await page.keyboard.type("q");
    const header = editing(page, "Header, page 1");
    await expect(header).toBeFocused();
    expect(await body(page).innerText()).toBe(before);
    await expect(read).toHaveCount(0);
    // The ruler is the text's: nothing on it moves while a header has the keyboard.
    await expect(indents.first()).toHaveAttribute("aria-disabled", "true");

    // A tick with the pointer gives the keyboard to the header it turns to.
    await page.getByRole("checkbox", { name: "Different first page" }).click();
    const first = editing(page, "First page header, page 1");
    await expect(first).toBeFocused();
    // A web address is a link once it's typed, and can be text again.
    await page.keyboard.type("See https://spector.example now");
    await expect(first.locator("a")).toHaveText("https://spector.example");
    await expect(page.getByRole("button", { name: "Remove link" })).toHaveCount(0);
    await first.locator("a").click();
    await page.getByRole("button", { name: "Remove link" }).click();
    await expect(first.locator("a")).toHaveCount(0);
    await expect(first).toHaveText("See https://spector.example now");
    await expect(first).toBeFocused();

    // Longer than the page has room for: the bar says it's cut.
    const cut = page.getByText("Too long for the page: the end of this header isn’t shown.");
    await expect(cut).toHaveCount(0);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
    for (let i = 0; i < 36; i++) await page.keyboard.press("Enter");
    await expect(cut).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();
    await expect(indents.first()).not.toHaveAttribute("aria-disabled", "true");
    await expect(read.getByRole("group", { name: "First page header" })).toContainText(
      "See https://spector.example now",
    );
  });

  test("Pageless and a narrow window have none, and Insert says so", async ({ page }) => {
    const id = await make(
      "pageless",
      doc(filler(60), { header: doc([para(text("Confidential"))]) }),
    );
    await openDocument(page, id);
    await expect.poll(() => drawn(page, "header")).toEqual(Array(3).fill("Confidential"));
    await command(page, "page_setup");
    const dialog = page.getByRole("dialog", { name: "Page setup" });
    await dialog.getByRole("tab", { name: "Pageless" }).click();
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(sheets(page)).toHaveCount(0);
    await expect(page.getByText("Confidential")).toHaveCount(0);
    await page
      .getByRole("menubar", { name: "Menus" })
      .getByRole("menuitem", { name: "Insert" })
      .click();
    await page.getByRole("menuitem", { name: "Headers & footers" }).click();
    const item = page.getByRole("menuitem", { name: "Header", exact: true });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toContainText("Not shown without pages");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    await command(page, "page_setup");
    await dialog.getByRole("tab", { name: "Pages" }).click();
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect.poll(() => drawn(page, "header")).toEqual(Array(3).fill("Confidential"));
    await page.setViewportSize({ width: 700, height: 800 });
    await expect(page.locator("[data-page-header]")).toHaveCount(0);
  });
});
