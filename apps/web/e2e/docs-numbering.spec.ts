import { expect, test, type Page } from "@playwright/test";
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
 * Legal numbering (Task 14): a list numbered in a scheme from the Format menu by keyboard, Tab and
 * Shift+Tab taking an item to the scheme's next level, renumbering when an item goes and undo bringing
 * the numbers back, Restart and Continue, numbered headings with a list under them, the numbers kept
 * over a reload and shown in the outline, a pasted list numbered by the editor while pasted or typed
 * "1." stays text, and the scheme menu read by axe. The numbers are drawn beside the text and never
 * stored: what's saved is the list's scheme, start and continues, and the document's heading
 * numbering. Every document a test changes is made for it.
 */

const PREFIX = "Numbering spec:";
const MAC = process.platform === "darwin";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = MAC ? "Control+e" : "End";

const para = (text: string): TestDocContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const heading = (text: string): TestDocContent => ({
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text }],
});
const list = (attrs: Record<string, unknown>, ...items: string[]): TestDocContent => ({
  type: "orderedList",
  attrs,
  content: items.map((text) => ({ type: "listItem", content: [para(text)] })),
});
const doc = (...content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Formatting" });
const menubar = (page: Page) => page.getByRole("menubar", { name: "Menus" });
const trigger = (page: Page, name: string) =>
  menubar(page).getByRole("menuitem", { name, exact: true });
const openMenu = (page: Page, name: string) => page.getByRole("menu", { name, exact: true });
/** An item in whatever menu is open, by its name: a command, a choice or a submenu. */
const item = (page: Page, name: string) => {
  const menus = page.getByRole("menu");
  return menus
    .getByRole("menuitem", { name, exact: true })
    .or(menus.getByRole("menuitemcheckbox", { name, exact: true }))
    .or(menus.getByRole("menuitemradio", { name, exact: true }))
    .first();
};
const focused = (page: Page) => page.locator(":focus");
const block = (page: Page, text: string) =>
  body(page).locator(":is(p, h1, h2, h3)", { hasText: text }).first();
const outline = (page: Page) => page.getByRole("navigation", { name: "Outline" });
const outlineEntries = (page: Page) => outline(page).getByRole("listitem").getByRole("button");

/** The numbers drawn in the text, in order: each list item's and numbered heading's. */
const labels = (page: Page) =>
  body(page)
    .locator("[data-label]")
    .evaluateAll((all) => all.map((el) => el.getAttribute("data-label")));
/** Each list item's paragraph, in order: its text has no number in it. */
const items = (page: Page) => body(page).locator("li > p");

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expect(toolbar(page)).toBeVisible();
  await expectHydrated(trigger(page, "Format"));
  await expectLeaseSettled(page);
}

/** Moves the keyboard by a key, waiting until it moved, as a person's next press would. */
async function rove(page: Page, key: string) {
  type Marked = Window & { roveFrom?: Element | null };
  await page.evaluate(() => void ((window as Marked).roveFrom = document.activeElement));
  await page.keyboard.press(key);
  await page.waitForFunction(() => document.activeElement !== (window as Marked).roveFrom);
}

/** The caret at the end of a line of text. */
async function caretAfter(page: Page, text: string) {
  await block(page, text).click();
  await page.keyboard.press(LINE_END);
}

type Resolved = { parent: { textContent: string } };
type EditorDom = HTMLElement & {
  editor?: { state: { selection: { $from: Resolved; $to: Resolved } } };
};

/** The text of the blocks the editor's selection starts and ends in, as the editor (not the page) has it. */
const selectedBlocks = (page: Page) =>
  page.evaluate(() => {
    const editor = document.querySelector<EditorDom>('[aria-label="Document text"]')?.editor;
    if (!editor) return null;
    const { $from, $to } = editor.state.selection;
    return [$from.parent.textContent, $to.parent.textContent];
  });

/** Every node of a stored document, depth first. */
function nodesOf(node: TestDocContent): TestDocContent[] {
  return [node, ...(node.content ?? []).flatMap(nodesOf)];
}

/** The stored document's ordered lists at its top level: what numbering keeps on each. */
async function storedLists(id: string) {
  const content = (await documentContent(id)) as TestDocContent;
  return (content.content ?? [])
    .filter((node) => node.type === "orderedList")
    .map(({ attrs }) => ({
      scheme: attrs?.scheme,
      start: attrs?.start,
      continues: attrs?.continues,
    }));
}

test.describe("legal numbering, as Dana Okafor", () => {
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

  test("a legal list from the Format menu by keyboard, and Tab and Shift+Tab change an item's level", async ({
    page,
  }) => {
    const id = await make("legal list", doc(para("Fees"), para("Late fees"), para("Costs")));
    await openDocument(page, id);

    // The three paragraphs, selected by keyboard.
    await block(page, "Fees").click({ position: { x: 1, y: 4 } });
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await expect.poll(() => selectedBlocks(page)).toEqual(["Fees", "Costs"]);

    // Format > Bullets & numbering > Numbered list > 1. 1.1 (a).
    await page.keyboard.press(MAC ? "Control+Alt+o" : "Alt+o");
    await expect(openMenu(page, "Format")).toBeVisible();
    await rove(page, "b");
    await expect(focused(page)).toHaveAccessibleName("Bullets & numbering");
    await rove(page, "ArrowRight");
    await expect(focused(page)).toHaveAccessibleName("Numbered list");
    await rove(page, "ArrowRight");
    await expect(focused(page)).toHaveAccessibleName("1. a. i.");
    await rove(page, "ArrowDown");
    await expect(focused(page)).toHaveAccessibleName("1. 1.1 (a)");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(body(page)).toBeFocused();

    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3."]);
    // Drawn beside the text, not in it.
    await expect(items(page)).toHaveText(["Fees", "Late fees", "Costs"]);
    const drawn = await block(page, "Late fees").evaluate((p) => ({
      label: getComputedStyle(p, "::before").content,
      marker: getComputedStyle(p.parentElement!).listStyleType,
    }));
    expect(drawn.label).toContain("2.");
    expect(drawn.marker).toBe("none");

    // Tab takes an item a level in, to the scheme's next level; Shift+Tab brings it back.
    await caretAfter(page, "Late fees");
    await page.keyboard.press("Tab");
    await expect.poll(() => labels(page)).toEqual(["1.", "1.1", "2."]);
    await caretAfter(page, "Costs");
    await page.keyboard.press("Tab");
    await expect.poll(() => labels(page)).toEqual(["1.", "1.1", "1.2"]);
    await page.keyboard.press("Tab");
    await expect.poll(() => labels(page)).toEqual(["1.", "1.1", "(a)"]);
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => labels(page)).toEqual(["1.", "1.1", "1.2"]);
    await expect(body(page)).toBeFocused();

    // Saved: the scheme on the list, and no number in the text.
    await expect
      .poll(() => storedLists(id))
      .toEqual([{ scheme: "legal", start: null, continues: false }]);
    const stored = nodesOf((await documentContent(id)) as TestDocContent);
    expect(stored.filter((n) => n.text).map((n) => n.text)).toEqual(["Fees", "Late fees", "Costs"]);
  });

  test("deleting an item renumbers the rest, and undo brings them back", async ({ page }) => {
    const id = await make(
      "delete item",
      doc(list({ scheme: "legal" }, "One", "Two", "Three", "Four", "Five")),
    );
    await openDocument(page, id);
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3.", "4.", "5."]);

    // From the end of item 1 to the end of item 2, then Backspace: item 2 goes.
    await caretAfter(page, "One");
    const two = block(page, "Two");
    const box = (await two.boundingBox())!;
    await two.click({ modifiers: ["Shift"], position: { x: box.width - 2, y: box.height / 2 } });
    await expect.poll(() => selectedBlocks(page)).toEqual(["One", "Two"]);
    await page.keyboard.press("Backspace");
    await expect(items(page)).toHaveText(["One", "Three", "Four", "Five"]);
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3.", "4."]);
    await expect(block(page, "Three")).toHaveAttribute("data-label", "2.");

    await page.keyboard.press("ControlOrMeta+z");
    await expect(items(page)).toHaveText(["One", "Two", "Three", "Four", "Five"]);
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3.", "4.", "5."]);
    await expect(block(page, "Three")).toHaveAttribute("data-label", "3.");
  });

  test("Restart numbering splits the list at an item, Continue previous numbering joins its numbers up, and each is one undo", async ({
    page,
  }) => {
    const id = await make("restart and continue", doc(list({}, "North", "South", "East", "West")));
    await openDocument(page, id);
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3.", "4."]);

    // Restart from the toolbar's arrow beside Numbered list.
    await block(page, "East").click();
    await toolbar(page).getByRole("button", { name: "Numbered list menu" }).click();
    await item(page, "Restart numbering").click();
    await expect(body(page)).toBeFocused();
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "1.", "2."]);
    await expect
      .poll(() => storedLists(id))
      .toEqual([
        { scheme: null, start: null, continues: false },
        { scheme: null, start: 1, continues: false },
      ]);

    // Continue from Format > Bullets & numbering.
    await trigger(page, "Format").click();
    await item(page, "Bullets & numbering").click();
    await item(page, "Continue previous numbering").click();
    await expect(body(page)).toBeFocused();
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3.", "4."]);
    await expect
      .poll(() => storedLists(id))
      .toEqual([
        { scheme: null, start: null, continues: false },
        { scheme: null, start: null, continues: true },
      ]);

    // One undo each, the numbers with them.
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "1.", "2."]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3.", "4."]);
    await expect(body(page).locator("ol")).toHaveCount(1);
  });

  test("numbered headings number the list under them, keep their numbers over a reload, and show them in the outline", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const id = await make(
      "headings",
      doc(
        heading("Terms"),
        list({ scheme: "legal" }, "Fees", "Costs"),
        heading("Termination"),
        para("Either party may end this agreement on notice."),
      ),
    );
    await openDocument(page, id);
    await expect(outlineEntries(page)).toHaveText(["Terms", "Termination"]);
    await expect.poll(() => labels(page)).toEqual(["1.", "2."]);

    await trigger(page, "Format").click();
    await item(page, "Paragraph styles").click();
    await item(page, "Heading numbering").click();
    await item(page, "1. 1.1 (a)").click();

    // The headings 1. and 2., the list under the first one level deeper.
    await expect.poll(() => labels(page)).toEqual(["1.", "1.1", "1.2", "2."]);
    await expect(block(page, "Terms")).toHaveText("Terms");
    await expect(outlineEntries(page)).toHaveText(["1. Terms", "2. Termination"]);

    // Stored on the document, and nowhere in its text.
    await expect
      .poll(async () => ((await documentContent(id)) as TestDocContent).attrs?.headingNumbering)
      .toBe("legal");
    const stored = nodesOf((await documentContent(id)) as TestDocContent);
    expect(stored.filter((n) => n.text?.includes("1."))).toEqual([]);

    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect.poll(() => labels(page)).toEqual(["1.", "1.1", "1.2", "2."]);
    await expect(outlineEntries(page)).toHaveText(["1. Terms", "2. Termination"]);
  });

  test("a pasted list is numbered by the editor, and pasted or typed text starting with 1. stays text", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const id = await make("paste", doc(para("Pasted list:"), para("Pasted text:")));
    await openDocument(page, id);

    // A list as Google Docs or Word copies it: the HTML has the list, the plain text its numbers.
    await caretAfter(page, "Pasted list:");
    await page.keyboard.press("Enter");
    await page.evaluate(() =>
      navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob(["<ol><li><p>Fees</p></li><li><p>Costs</p></li></ol>"], {
            type: "text/html",
          }),
          "text/plain": new Blob(["1. Fees\n2. Costs"], { type: "text/plain" }),
        }),
      ]),
    );
    await page.keyboard.press("ControlOrMeta+v");
    await expect(items(page)).toHaveText(["Fees", "Costs"]);
    await expect.poll(() => labels(page)).toEqual(["1.", "2."]);

    // Plain text keeps its numbers as text: no list, and no second number.
    await caretAfter(page, "Pasted text:");
    await page.keyboard.press("Enter");
    await page.evaluate(() => navigator.clipboard.writeText("1. Notice\n2. Cure"));
    await page.keyboard.press("ControlOrMeta+v");
    await expect(block(page, "1. Notice")).toHaveText("1. Notice");
    await expect(block(page, "2. Cure")).toHaveText("2. Cure");
    // Typed, a number that isn't a list's start stays text too.
    await page.keyboard.press("Enter");
    await page.keyboard.type("1.5 per cent a month");
    await expect(block(page, "per cent")).toHaveText("1.5 per cent a month");
    await expect(body(page).locator("ol")).toHaveCount(1);
    await expect.poll(() => labels(page)).toEqual(["1.", "2."]);
  });

  test("a list copied from Word is a list, with the formatting Word's stylesheet gives the text and none of its indents", async ({ page }) => {
    const id = await make("from Word", doc(para("Pasted from Word:")));
    await openDocument(page, id);
    await caretAfter(page, "Pasted from Word:");
    await page.keyboard.press("Enter");
    // As Word writes it: what a paragraph looks like is in the stylesheet, by its class.
    const typed = (n: string) => `<span style='mso-list:Ignore'>${n}<span>&nbsp;&nbsp; </span></span>`;
    const item = (n: string, text: string) => `<p class=MsoListParagraph style='text-indent:-.25in;mso-list:l0 level1 lfo1'>${typed(n)}${text}</p>`;
    const word = `<html><head><style><!--
      p.MsoTitle {text-align:center; font-weight:bold;}
      p.MsoNormal {text-align:justify;}
      p.MsoListParagraph {margin-left:.5in; text-align:justify;}
      @list l0:level1 {mso-level-text:"%1\\.";}
      --></style></head><body><p class=MsoTitle>Schedule</p><p class=MsoNormal>These are the terms.</p>${item("1.", "Rent")}${item("2.", "Fees")}
      <table><tr><td>${item("3.", "In a table")}</td></tr></table></body></html>`;
    await body(page).evaluate((el, html) => {
      const data = new DataTransfer();
      data.setData("text/html", html);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, word);
    await expect(items(page)).toHaveText(["Rent", "Fees", "In a table"]);
    await expect.poll(() => labels(page)).toEqual(["1.", "2.", "3."]);
    await expect(block(page, "These are the terms.")).toHaveCSS("text-align", "justify");
    await expect(block(page, "Schedule")).toHaveCSS("text-align", "center");
    for (const text of ["Rent", "In a table"]) {
      await expect(items(page).filter({ hasText: text })).toHaveCSS("text-align", "justify");
      await expect(items(page).filter({ hasText: text })).toHaveCSS("margin-left", "0px");
    }
  });

  test("the scheme menu on the toolbar shows the list's scheme, changes it, and passes axe", async ({
    page,
  }) => {
    const id = await make("scheme menu", doc(list({}, "Recitals", "Definitions")));
    await openDocument(page, id);

    await block(page, "Recitals").click();
    await toolbar(page).getByRole("button", { name: "Numbered list menu" }).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitemradio", { name: "1. a. i." })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expectAccessible(page);

    await menu.getByRole("menuitemradio", { name: "I. A. 1." }).click();
    await expect(menu).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect.poll(() => labels(page)).toEqual(["I.", "II."]);
    await expect
      .poll(() => storedLists(id))
      .toEqual([{ scheme: "outline", start: null, continues: false }]);
  });
});
