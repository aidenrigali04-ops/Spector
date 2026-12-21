import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * The table of contents (Task 17): put in by Insert > Table of contents, with page numbers or with blue links; its
 * entries the headings, following them as they change; each page number the page its heading is on; an entry jumps
 * to its heading on a click or Enter; a long one breaks between entries across pages; and in Pageless it shows no
 * numbers. Every document a test changes is made for it.
 */

const PREFIX = "Contents spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";

const text = (value: string) => ({ type: "text", text: value });
const para = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const heading = (level: 1 | 2 | 3, value: string): TestDocContent => ({
  type: "heading",
  attrs: { level },
  content: [text(value)],
});
const contents = (style: "page_numbers" | "links"): TestDocContent => ({
  type: "tableOfContents",
  attrs: { style },
});
const filler = (n: number, from = 1) =>
  Array.from({ length: n }, (_, i) => para(text(`Filler ${from + i}.`)));
const doc = (content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const sheets = (page: Page) => page.locator("[data-doc-sheet] > [data-page]");
const toc = (page: Page) => body(page).getByRole("group", { name: "Table of contents" });
const entries = (page: Page) => toc(page).locator("[data-toc-link]");

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expectLeaseSettled(page);
  await expect.poll(() => sheets(page).count()).toBeGreaterThan(0);
  await laidOut(page);
}
const laidOut = (page: Page) => expect(body(page)).toHaveAttribute("data-layout", "done");
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);

/** A click beside the first entry's link: the table of contents is selected. */
async function selectContents(page: Page) {
  const line = toc(page).locator("[data-toc-line]").first();
  const box = (await line.boundingBox())!;
  await line.click({ position: { x: box.width - 3, y: box.height / 2 } });
  await expect(toc(page)).toHaveClass(/ProseMirror-selectednode/);
}

async function insertFromMenu(page: Page, style: "With page numbers" | "With blue links") {
  await page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Insert" }).click();
  await page.getByRole("menuitem", { name: "Table of contents" }).click();
  await page.getByRole("menuitem", { name: style }).click();
}

/** The page (from 1) each element's top is on. */
const pagesOf = (page: Page, locator: Locator) =>
  locator.evaluateAll((all) => {
    const tops = [...document.querySelectorAll("[data-doc-sheet] > [data-page]")].map(
      (sheet) => sheet.getBoundingClientRect().top,
    );
    return all.map((el) => {
      const top = el.getBoundingClientRect().top;
      let at = 0;
      tops.forEach((t, i) => {
        if (t <= top) at = i;
      });
      return at + 1;
    });
  });

/** The page numbers the entries show, as numbers. */
const shownPages = (page: Page) =>
  toc(page)
    .locator("[data-toc-page]")
    .evaluateAll((all) => all.map((el) => Number(el.textContent?.replace(/\D/g, "") || NaN)));

test.describe("the table of contents, as Dana Okafor", () => {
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

  test("Insert > Table of contents > With page numbers lists the headings, each with the page it's on", async ({
    page,
  }) => {
    const id = await make(
      "page numbers",
      doc([
        para(),
        heading(1, "Definitions"),
        ...filler(45),
        heading(2, "Rent"),
        ...filler(45, 46),
        heading(1, "Notice"),
        para(text("The end.")),
      ]),
    );
    await openDocument(page, id);
    await body(page).locator("p").first().click();
    await insertFromMenu(page, "With page numbers");
    await expect(entries(page)).toHaveCount(3);
    await expect(toc(page).locator("[data-toc-text]")).toHaveText(["Definitions", "Rent", "Notice"]);
    await expect(toc(page).locator("[data-toc-entry]").nth(1)).toHaveAttribute("data-level", "2");
    // The caret went to the line after it.
    await expect(body(page)).toBeFocused();
    await laidOut(page);
    // Each number is the page its heading is on.
    await expect
      .poll(async () => shownPages(page))
      .toEqual(await pagesOf(page, body(page).locator("h1, h2")));
    expect((await shownPages(page))[2]).toBeGreaterThan(2);
    await expectAccessible(page);
    await saved(page);
    await openDocument(page, id);
    await expect(entries(page)).toHaveCount(3);
  });

  test("a new heading shows, and a renamed one changes, with nothing to refresh", async ({
    page,
  }) => {
    const id = await make(
      "follows",
      doc([contents("page_numbers"), heading(1, "Definitions"), para(text("Body text."))]),
    );
    await openDocument(page, id);
    await expect(toc(page).locator("[data-toc-text]")).toHaveText(["Definitions"]);
    // Renamed.
    await body(page).getByRole("heading", { name: "Definitions" }).click();
    await page.keyboard.press(process.platform === "darwin" ? "Control+e" : "End");
    await page.keyboard.type(" and terms");
    await expect(toc(page).locator("[data-toc-text]")).toHaveText(["Definitions and terms"]);
    // A new one: a line made Heading 2.
    await body(page).getByText("Body text.", { exact: true }).click();
    await page.keyboard.press(process.platform === "darwin" ? "Control+e" : "End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Scope");
    await page.keyboard.press(`${MOD}+Alt+2`);
    await expect(toc(page).locator("[data-toc-text]")).toHaveText(["Definitions and terms", "Scope"]);
    await expect(toc(page).locator("[data-toc-entry]").nth(1)).toHaveAttribute("data-level", "2");
  });

  test("With blue links: an entry jumps to its heading on a click, and on Enter from the keyboard", async ({
    page,
  }) => {
    const id = await make(
      "links",
      doc([para(), heading(1, "Definitions"), ...filler(60), heading(1, "Notice"), ...filler(5, 61)]),
    );
    await openDocument(page, id);
    await body(page).locator("p").first().click();
    await insertFromMenu(page, "With blue links");
    await expect(toc(page)).toHaveAttribute("data-toc", "links");
    await expect(toc(page).locator("[data-toc-page]")).toHaveCount(0);
    await expectAccessible(page);

    // A click: the heading at the top of the desk, the caret at its start.
    await entries(page).nth(1).click();
    const notice = body(page).getByRole("heading", { name: "Notice" });
    await expect(notice).toBeInViewport();
    await page.keyboard.type("Formal ");
    await expect(notice).toHaveText("Formal Notice");

    // The keyboard: select the table of contents, Enter into it, down one, Enter.
    await selectContents(page);
    await page.keyboard.press("Enter");
    await expect(entries(page).first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(entries(page).nth(1)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toc(page)).toHaveClass(/ProseMirror-selectednode/);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(body(page)).toBeFocused();
    await page.keyboard.type("Second ");
    await expect(notice).toHaveText("Second Formal Notice");

    // Selected, one Backspace takes it out, and one undo puts it back.
    await selectContents(page);
    await page.keyboard.press("Backspace");
    await expect(toc(page)).toHaveCount(0);
    await page.keyboard.press(`${MOD}+z`);
    await expect(toc(page)).toHaveCount(1);
  });

  test("a table of contents longer than a page breaks between entries", async ({ page }) => {
    const headings = Array.from({ length: 70 }, (_, i) => [
      heading(1, `Article ${i + 1}`),
      para(text(`Text of article ${i + 1}.`)),
    ]).flat();
    const id = await make(
      "long",
      doc([para(text("Cover page")), { type: "pageBreak" }, contents("page_numbers"), ...headings]),
    );
    await openDocument(page, id);
    await expect(entries(page)).toHaveCount(70);
    // One gap between each two pages: none drawn twice.
    const gaps = () => body(page).locator("[data-page-gap]").count();
    expect(await gaps()).toBe((await sheets(page).count()) - 1);
    // Some entries are on page 2, and none crosses the gap between pages: each is inside a page's text.
    const pages = await pagesOf(page, entries(page));
    expect(new Set(pages).size).toBeGreaterThan(1);
    const crossing = await entries(page).evaluateAll((all) => {
      const boxes = [...document.querySelectorAll("[data-doc-sheet] > [data-page]")].map((s) =>
        s.getBoundingClientRect(),
      );
      return all.filter((el) => {
        const r = el.getBoundingClientRect();
        return !boxes.some((b) => r.top >= b.top + 90 && r.bottom <= b.bottom - 90);
      }).length;
    });
    expect(crossing).toBe(0);
    // Each number still the page its heading is on.
    await expect
      .poll(async () => shownPages(page))
      .toEqual(await pagesOf(page, body(page).locator("h1")));

    // A line added on the cover page: the pages after it are laid out again, each gap drawn once.
    await body(page).getByText("Cover page", { exact: true }).click();
    await page.keyboard.press(process.platform === "darwin" ? "Control+e" : "End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Draft of the agreement");
    await laidOut(page);
    await expect.poll(gaps).toBe((await sheets(page).count()) - 1);
    const pagesAfter = await pagesOf(page, entries(page));
    expect(new Set(pagesAfter).size).toBeGreaterThan(2);
    await expect
      .poll(async () => shownPages(page))
      .toEqual(await pagesOf(page, body(page).locator("h1")));
  });

  test("Pageless shows no page numbers", async ({ page }) => {
    const id = await make("pageless", doc([contents("page_numbers"), heading(1, "Definitions")]));
    await openDocument(page, id);
    await expect.poll(() => shownPages(page)).toEqual([1]);
    await page.evaluate(() =>
      window.dispatchEvent(new CustomEvent("spector:docs-command", { detail: { id: "page_setup" } })),
    );
    const dialog = page.getByRole("dialog", { name: "Page setup" });
    await dialog.getByRole("tab", { name: "Pageless" }).click();
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(sheets(page)).toHaveCount(0);
    await expect(toc(page).locator("[data-toc-page]")).toHaveText([""]);
    await expect(toc(page).locator("[data-toc-text]")).toHaveText(["Definitions"]);
  });
});
