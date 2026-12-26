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
  memberId,
  tabTo,
  type TestDocContent,
} from "./docs-support";

/*
 * Google Docs' document outline and word count. The outline lists the Title and Heading 1 to 3 at
 * the left of the page, indented by level and following the text; a click or Enter jumps to one, the
 * heading at the top of the page and the cursor in it. It folds to an icon, remembered for the
 * person; with no room beside the page, the icon opens it over the page. Word count (⌘⇧C) counts the
 * document or the selection, the pages too unless it's Pageless, and can stay on the page while
 * typing, remembered for the person. Every document a test changes is made for it.
 */

const PREFIX = "Outline spec:";
const MAC = process.platform === "darwin";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = MAC ? "Control+e" : "End";

const text = (line: string): TestDocContent => ({
  type: "paragraph",
  content: [{ type: "text", text: line }],
});
const heading = (level: 1 | 2 | 3, line: string): TestDocContent => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text: line }],
});
const titled = (line: string): TestDocContent => ({
  ...text(line),
  attrs: { namedStyle: "title" },
});
/** Enough paragraphs to push the next heading well below the window. */
const clauses = (section: string) =>
  Array.from({ length: 24 }, (_, i) => text(`${section}, clause ${i + 1} of the agreement.`));

const AGREEMENT: TestDocContent = {
  type: "doc",
  content: [
    titled("Services agreement"),
    heading(1, "Definitions"),
    ...clauses("Definitions"),
    heading(2, "Confidential information"),
    ...clauses("Confidential information"),
    heading(1, "Term and termination"),
    ...clauses("Term"),
    heading(3, "Notice of breach"),
    ...clauses("Notice"),
  ],
};
const HEADINGS = [
  "Services agreement",
  "Definitions",
  "Confidential information",
  "Term and termination",
  "Notice of breach",
];

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
const desk = (page: Page) => page.locator("[data-doc-desk]");
const outline = (page: Page) => page.getByRole("navigation", { name: "Outline" });
const entries = (within: Locator) => within.getByRole("listitem").getByRole("button");
const entry = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });
const counts = (page: Page) => page.getByRole("dialog", { name: "Word count" });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await expectLeaseSettled(page);
}

/** File > Page setup to Pageless. The File menu arrives with the menus; until then the editor's own command. */
async function makePageless(page: Page) {
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("spector:docs-command", { detail: { id: "page_setup" } })),
  );
  const dialog = page.getByRole("dialog", { name: "Page setup" });
  await dialog.getByRole("tab", { name: "Pageless" }).click();
  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(dialog).toHaveCount(0);
}

/** How far a heading of the text sits below the ruler over the top of the desk, in pixels. */
async function belowRuler(page: Page, name: string) {
  const ruler = (await desk(page).locator("[data-doc-ruler]").boundingBox())!;
  const top = ruler.y + ruler.height;
  return (await body(page).getByRole("heading", { name }).boundingBox())!.y - top;
}

/** The word count's rows, as [what, how many]. */
const countRows = (page: Page) =>
  counts(page)
    .locator("dl > div")
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector("dt")?.textContent ?? "",
        row.querySelector("dd")?.textContent ?? "",
      ]),
    );

type EditorDom = HTMLElement & {
  editor?: { state: { selection: { $from: { parent: { textContent: string } } } } };
};

/** The text of the block the cursor is in. */
const cursorBlock = (page: Page) =>
  page.evaluate(
    () =>
      document.querySelector<EditorDom>('[aria-label="Document text"]')?.editor?.state.selection
        .$from.parent.textContent,
  );

test.describe("the outline and word count, as Dana Okafor", () => {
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

  test("beside the page: the headings by level, a jump by mouse or keyboard, and the heading the cursor is under", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const id = await make("beside", AGREEMENT);
    await openDocument(page, id);

    await expect(outline(page)).toBeVisible();
    await expect(entries(outline(page))).toHaveText(HEADINGS);
    // Indented by level: the Title at the left, then Heading 1, 2 and 3 a step in each.
    expect(
      await entries(outline(page)).evaluateAll((buttons) =>
        buttons.map((b) => getComputedStyle(b).paddingLeft),
      ),
    ).toEqual(["8px", "20px", "32px", "20px", "44px"]);
    // At the left of the page, which keeps its size.
    const nav = (await outline(page).boundingBox())!;
    const sheet = (await body(page).locator("xpath=../..").boundingBox())!;
    expect(nav.x + nav.width).toBeLessThanOrEqual(sheet.x);
    expect(Math.round(sheet.width)).toBe(816);
    // The cursor starts in the Title.
    await expect(entry(outline(page), "Services agreement")).toHaveAttribute(
      "aria-current",
      "location",
    );

    // A click: the heading at the top of the desk, under the ruler, the cursor in it, and the outline marks it.
    await entry(outline(page), "Term and termination").click();
    await expect(body(page)).toBeFocused();
    expect(await cursorBlock(page)).toBe("Term and termination");
    expect(Math.abs((await belowRuler(page, "Term and termination")) - 16)).toBeLessThan(3);
    await expect(entry(outline(page), "Term and termination")).toHaveAttribute(
      "aria-current",
      "location",
    );
    await expect(outline(page).locator('[aria-current="location"]')).toHaveCount(1);

    // The keyboard: Tab from the text passes the ruler and lands on the outline, on the heading the
    // cursor is under; the arrows move along it; Enter jumps.
    await tabTo(page, entry(outline(page), "Term and termination"));
    await page.keyboard.press("ArrowUp");
    await expect(entry(outline(page), "Confidential information")).toBeFocused();
    await page.keyboard.press("Home");
    await expect(entry(outline(page), "Services agreement")).toBeFocused();
    await page.keyboard.press("End");
    await expect(entry(outline(page), "Notice of breach")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(entry(outline(page), "Confidential information")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(body(page)).toBeFocused();
    expect(await cursorBlock(page)).toBe("Confidential information");
    expect(Math.abs((await belowRuler(page, "Confidential information")) - 16)).toBeLessThan(3);

    // A heading typed into the text joins the outline in its place, and the cursor is under it.
    await body(page).getByText("Definitions, clause 24 of the agreement.").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.press("Enter");
    await page.keyboard.type("## Fees and payment");
    await expect(entries(outline(page))).toHaveText([
      "Services agreement",
      "Definitions",
      "Fees and payment",
      "Confidential information",
      "Term and termination",
      "Notice of breach",
    ]);
    await expect(entry(outline(page), "Fees and payment")).toHaveAttribute(
      "aria-current",
      "location",
    );
    // An emptied heading leaves it.
    for (let i = 0; i < "Fees and payment".length; i++) await page.keyboard.press("Backspace");
    await expect(entries(outline(page))).toHaveText(HEADINGS);
    await expect(status(page)).toHaveText("Saved");
    // Back in the outline, Tab lands on the heading the cursor is under now, not the one last used.
    await expect(entry(outline(page), "Definitions")).toHaveAttribute("aria-current", "location");
    await tabTo(page, entry(outline(page), "Definitions"));

    await expectAccessible(page);
  });

  test("hidden to an icon and shown again, remembered for the person across a reload and other documents", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const first = await make("collapse one", AGREEMENT);
    const second = await make("collapse two", { type: "doc", content: [text("No headings.")] });
    await openDocument(page, first);

    await outline(page).getByRole("button", { name: "Hide outline" }).click();
    await expect(outline(page)).toHaveCount(0);
    const show = page.getByRole("button", { name: "Show outline" });
    await expect(show).toBeVisible();
    // Kept for Dana, whatever the document.
    const dana = await memberId("dana");
    expect(
      await page.evaluate((key) => localStorage.getItem(key), `spector:docs:outline:${dana}`),
    ).toBe("collapsed");
    await expectAccessible(page);

    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect(show).toBeVisible();
    await expect(outline(page)).toHaveCount(0);
    await openDocument(page, second);
    await expect(show).toBeVisible();
    await expect(outline(page)).toHaveCount(0);

    // Shown again, in a document with no headings yet: it says where they'll come from.
    await show.click();
    await expect(outline(page)).toBeVisible();
    await expect(outline(page)).toContainText("Headings you add to the document will appear here.");
    await page.reload();
    await expect(outline(page)).toBeVisible();
  });

  test("with no room beside the page, the icon opens the outline over it; in a narrow window it's hidden", async ({
    page,
  }) => {
    // 1280 wide: the page and the outline don't both fit beside the 244-pixel rail.
    await page.setViewportSize({ width: 1280, height: 800 });
    const id = await make("over", AGREEMENT);
    await openDocument(page, id);
    await expect(outline(page)).toHaveCount(0);
    expect(Math.round((await body(page).locator("xpath=../..").boundingBox())!.width)).toBe(816);

    const show = page.getByRole("button", { name: "Show outline" });
    const over = page.getByRole("dialog", { name: "Outline" });
    await show.click();
    await expect(over).toBeVisible();
    await expect(entries(over)).toHaveText(HEADINGS);
    await expectAccessible(page);
    await entry(over, "Notice of breach").click();
    await expect(over).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    expect(await cursorBlock(page)).toBe("Notice of breach");

    // By keyboard: Tab from the text to the icon, Enter opens it on the current heading, the arrows
    // and Enter jump, and the text has the keyboard again.
    await tabTo(page, show);
    await page.keyboard.press("Enter");
    await expect(entry(over, "Notice of breach")).toBeFocused();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    await expect(entry(over, "Definitions")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(over).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    expect(await cursorBlock(page)).toBe("Definitions");
    expect(Math.abs((await belowRuler(page, "Definitions")) - 16)).toBeLessThan(3);
    // Escape closes it, back on the icon.
    await show.click();
    await expect(over).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(over).toHaveCount(0);
    await expect(show).toBeFocused();

    // Too narrow for the whole page: no outline at all, as there's no ruler.
    await page.setViewportSize({ width: 700, height: 800 });
    await expect(show).toHaveCount(0);
    await expect(outline(page)).toHaveCount(0);
  });

  test("word count: the document, the selection, the pages, and the count while typing, remembered", async ({
    page,
  }) => {
    const id = await make("count", {
      type: "doc",
      content: [text("One two three four five."), text("Six seven eight.")],
    });
    await openDocument(page, id);
    await expect(body(page)).toBeFocused();

    // ⌘⇧C: Pages, Words, Characters and Characters excluding spaces; OK has the keyboard.
    await page.keyboard.press("ControlOrMeta+Shift+c");
    await expect(counts(page)).toBeVisible();
    expect(await countRows(page)).toEqual([
      ["Pages", "1"],
      ["Words", "8"],
      ["Characters", "40"],
      ["Characters excluding spaces", "34"],
    ]);
    await expect(counts(page).getByRole("button", { name: "OK" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Enter");
    await expect(counts(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();

    // A selection: its counts of the document's.
    await body(page).getByText("Six seven eight.").click({ clickCount: 3 });
    await page.keyboard.press("ControlOrMeta+Shift+c");
    expect(await countRows(page)).toEqual([
      ["Pages", "1"],
      ["Words", "3 of 8"],
      ["Characters", "16 of 40"],
      ["Characters excluding spaces", "14 of 34"],
    ]);

    // Shown while typing, at the bottom left of the desk, following the selection and the text.
    await counts(page)
      .getByRole("checkbox", { name: "Display word count while typing" })
      .press("Space");
    await page.keyboard.press("Escape");
    await expect(counts(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    const chip = page.getByRole("button", { name: /words?$/ });
    await expect(chip).toHaveText("3 of 8 words");
    await page.keyboard.press("ArrowRight");
    await expect(chip).toHaveText("8 words");
    await page.keyboard.type(" Nine.");
    await expect(chip).toHaveText("9 words");
    await expect(status(page)).toHaveText("Saved");
    await expectAccessible(page);

    // Remembered for Dana: there after a reload; its click opens the counts.
    await page.reload();
    await expect(chip).toHaveText("9 words");
    await chip.click();
    await expect(counts(page)).toBeVisible();
    await counts(page).getByRole("checkbox", { name: "Display word count while typing" }).click();
    await counts(page).getByRole("button", { name: "OK" }).click();
    await expect(chip).toHaveCount(0);

    // Pageless has no pages to count.
    await makePageless(page);
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+Shift+c");
    expect(await countRows(page)).toEqual([
      ["Words", "9"],
      ["Characters", "46"],
      ["Characters excluding spaces", "39"],
    ]);
  });
});
