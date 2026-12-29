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
 * Google Docs' toolbar over the page, in Google Docs' order: undo, redo, print, paint format, zoom;
 * styles; font; font size; bold, italic, underline, text color, highlight; link; align, line spacing;
 * checklist, bullets, numbers, indent; clear formatting. One tab stop, arrows inside, Escape back to
 * the text; each control does what Google Docs' does, by mouse and by its shortcut, and what it does
 * is saved. Every document a test changes is made for it.
 */

const PREFIX = "Toolbar spec:";
const MAC = process.platform === "darwin";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = MAC ? "Control+e" : "End";

const lines = (...text: string[]): TestDocContent => ({
  type: "doc",
  content: text.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Formatting" });
/** A toolbar control by its name; one that shows a value (Styles: Normal text) by the name's start. */
const tool = (page: Page, name: string) =>
  toolbar(page).getByRole("button", { name: new RegExp(`^${escape(name)}(:|$)`) });
const menu = (page: Page) => page.getByRole("menu");
/** A block of the document (paragraph, heading or list item's paragraph) by some of its text. */
const block = (page: Page, text: string) =>
  body(page).locator(":is(p, h1, h2, h3)", { hasText: text }).first();

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expect(toolbar(page)).toBeVisible();
  await expectHydrated(tool(page, "Undo"));
  await expectLeaseSettled(page);
}

/** Selects a whole paragraph with a triple click, as in Google Docs, and waits until the editor has it. */
async function selectLine(page: Page, text: string) {
  await block(page, text).click({ clickCount: 3 });
  await editorSelects(page, text);
}

/**
 * Selects a paragraph from the keyboard: a click at its start, then Shift held down across it. The
 * editor hears where a selection went a moment after the browser moves it; a person lets go of Shift
 * later than that, so the test waits for it too.
 */
async function selectLineByKeys(page: Page, text: string) {
  const line = block(page, text);
  const box = (await line.boundingBox())!;
  await line.click({ position: { x: 1, y: box.height / 2 } });
  const length = (await line.textContent())!.length;
  await page.keyboard.down("Shift");
  for (let i = 0; i < length; i++) await page.keyboard.press("ArrowRight");
  await editorSelects(page, text);
  await page.keyboard.up("Shift");
}

type EditorDom = HTMLElement & {
  editor?: {
    state: {
      selection: { from: number; to: number; $from: { parent: { textContent: string } } };
      doc: { textBetween: (from: number, to: number) => string };
    };
  };
};

/** Waits until the editor itself (Tiptap keeps it on its element) has the whole line with this text selected. */
async function editorSelects(page: Page, text: string) {
  await page.waitForFunction((want) => {
    const state = document.querySelector<EditorDom>('[aria-label="Document text"]')?.editor?.state;
    if (!state) return false;
    const selected = state.doc.textBetween(state.selection.from, state.selection.to);
    return selected.includes(want) && selected === state.selection.$from.parent.textContent;
  }, text);
}

/** Drags across a line with the mouse, from its first letter to past its end. */
async function dragAcross(page: Page, text: string) {
  const box = (await block(page, text).boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
}

/** Bold, italic and underlined, however the marks nest. */
async function expectMarked(page: Page, text: string) {
  for (const tag of ["strong", "em", "u"])
    await expect(body(page).locator(tag, { hasText: text })).toHaveText(text);
}

/** A checklist item's text, without its box's label. */
const checklistItems = (page: Page) => body(page).locator('ul[data-type="taskList"] li > div');

/**
 * Moves along the toolbar or a menu by a key, one item at a time. Radix moves the focus a moment
 * after the key, so each press waits for it, as a person's next press would.
 */
async function rove(page: Page, key: string, times = 1) {
  type Marked = Window & { roveFrom?: Element | null };
  for (let i = 0; i < times; i++) {
    await page.evaluate(() => void ((window as Marked).roveFrom = document.activeElement));
    await page.keyboard.press(key);
    await page.waitForFunction(() => document.activeElement !== (window as Marked).roveFrom);
  }
}

/** A pause, as when someone stops to think: the next change is its own undo step. */
async function pause(page: Page) {
  await page.waitForTimeout(600);
}

async function saved(page: Page) {
  await expect(status(page)).toHaveText("Saved");
}

/** The stored content's block that holds this text. */
async function storedBlock(
  id: string,
  text: string,
): Promise<TestDocContent & { marks?: unknown }> {
  const found: TestDocContent[] = [];
  const visit = (node: TestDocContent) => {
    if (
      (node.type === "paragraph" || node.type === "heading") &&
      JSON.stringify(node).includes(text)
    )
      found.push(node);
    for (const child of node.content ?? []) visit(child);
  };
  visit((await documentContent(id)) as TestDocContent);
  if (!found[0]) throw new Error(`No block with "${text}" stored`);
  return found[0];
}

/** The marks on the stored text run that holds this text. */
async function storedMarks(
  id: string,
  text: string,
): Promise<{ type: string; attrs?: Record<string, unknown> }[]> {
  const run = ((await storedBlock(id, text)).content ?? []).find((n) => n.text?.includes(text)) as
    { marks?: { type: string; attrs?: Record<string, unknown> }[] } | undefined;
  return run?.marks ?? [];
}

test.describe("the toolbar, as Dana Okafor", () => {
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

  test("each control by mouse changes the text as Google Docs does, and it's saved", async ({
    page,
  }) => {
    const id = await make(
      "by mouse",
      lines(
        "Make this bold, italic and underlined.",
        "Paint this red on yellow.",
        "Set this in Georgia.",
        "Make this a title.",
        "Make this heading two.",
        "Center and double-space this.",
        "First task",
        "First bullet",
        "First number",
        "Indent this twice.",
        "Link this.",
        "Clear this formatting.",
      ),
    );
    await openDocument(page, id);

    // Bold, italic and underline: each is pressed while the text has it.
    await selectLine(page, "Make this bold");
    await tool(page, "Bold").click();
    await tool(page, "Italic").click();
    await pause(page);
    await tool(page, "Underline").click();
    for (const name of ["Bold", "Italic", "Underline"])
      await expect(tool(page, name)).toHaveAttribute("aria-pressed", "true");
    await expectMarked(page, "Make this bold, italic and underlined.");
    // Undo takes the underline off, Redo puts it back.
    await tool(page, "Undo").click();
    await expect(body(page).locator("u")).toHaveCount(0);
    await tool(page, "Redo").click();
    await expect(body(page).locator("u")).toHaveText("Make this bold, italic and underlined.");

    // Text color and highlight, from Google Docs' palette.
    await selectLine(page, "Paint this red");
    await tool(page, "Text color").click();
    await page
      .getByRole("dialog", { name: "Text color" })
      .getByRole("button", { name: "Red", exact: true })
      .click();
    await tool(page, "Highlight color").click();
    await page
      .getByRole("dialog", { name: "Highlight color" })
      .getByRole("button", { name: "Yellow", exact: true })
      .click();
    await expect(
      body(page).locator("span", { hasText: "Paint this red on yellow." }).first(),
    ).toHaveCSS("color", "rgb(255, 0, 0)");
    await expect(body(page).locator("mark")).toHaveCSS("background-color", "rgb(255, 255, 0)");

    // Font, then the size: typed, then − and +.
    await selectLine(page, "Set this in Georgia.");
    await tool(page, "Font").click();
    await menu(page).getByRole("menuitemradio", { name: "Georgia" }).click();
    await expect(tool(page, "Font")).toHaveAccessibleName("Font: Georgia");
    await tool(page, "Font size").click();
    const size = page.getByRole("textbox", { name: "Font size" });
    await expect(size).toBeFocused();
    await size.fill("18");
    await size.press("Enter");
    await expect(tool(page, "Font size")).toHaveAccessibleName("Font size: 18");
    await tool(page, "Increase font size").click();
    await tool(page, "Increase font size").click();
    await tool(page, "Decrease font size").click();
    await expect(tool(page, "Font size")).toHaveAccessibleName("Font size: 19");
    const georgia = body(page).locator("span", { hasText: "Set this in Georgia." }).last();
    await expect(georgia).toHaveCSS("font-family", "Georgia");
    // 19pt is 25⅓px.
    await expect(georgia).toHaveCSS("font-size", /^25\.33/);

    // Styles: Title, and Heading 2; the size box shows the style's size.
    await block(page, "Make this a title.").click();
    await tool(page, "Styles").click();
    await menu(page).getByRole("menuitemradio", { name: "Title", exact: true }).click();
    await expect(body(page).locator('p[data-named-style="title"]')).toHaveText(
      "Make this a title.",
    );
    await expect(tool(page, "Styles")).toHaveAccessibleName("Styles: Title");
    await expect(tool(page, "Font size")).toHaveAccessibleName("Font size: 26");
    await block(page, "Make this heading two.").click();
    await tool(page, "Styles").click();
    await menu(page).getByRole("menuitemradio", { name: "Heading 2" }).click();
    await expect(body(page).getByRole("heading", { level: 2 })).toHaveText(
      "Make this heading two.",
    );

    // Align, and line spacing.
    await block(page, "Center and double-space").click();
    await tool(page, "Align").click();
    await menu(page).getByRole("menuitemradio", { name: "Center align" }).click();
    await tool(page, "Line & paragraph spacing").click();
    await menu(page).getByRole("menuitemradio", { name: "Double" }).click();
    await expect(block(page, "Center and double-space")).toHaveCSS("text-align", "center");
    await expect(block(page, "Center and double-space")).toHaveAttribute(
      "style",
      /line-height: 2\b/,
    );

    // Checklist, bullets and numbers.
    await block(page, "First task").click();
    await tool(page, "Checklist").click();
    await expect(checklistItems(page)).toHaveText("First task");
    await expect(tool(page, "Checklist")).toHaveAttribute("aria-pressed", "true");
    await block(page, "First bullet").click();
    await tool(page, "Bulleted list").click();
    await expect(body(page).locator("ul:not([data-type]) > li")).toHaveText("First bullet");
    await block(page, "First number").click();
    await tool(page, "Numbered list").click();
    await expect(body(page).locator("ol > li")).toHaveText("First number");

    // Indent: twice in, once out, by half an inch each.
    await block(page, "Indent this twice.").click();
    await tool(page, "Increase indent").click();
    await tool(page, "Increase indent").click();
    await tool(page, "Increase indent").click();
    await tool(page, "Decrease indent").click();
    await expect(block(page, "Indent this twice.")).toHaveCSS("margin-left", "96px");

    // A link, from the toolbar: the link box opens at the text.
    await selectLine(page, "Link this.");
    await tool(page, "Insert link").click();
    const linkBox = page.getByRole("dialog", { name: "Insert link" });
    await expect(linkBox.getByRole("textbox", { name: "Text" })).toHaveValue("Link this.");
    await linkBox.getByRole("textbox", { name: "Link" }).fill("example.com/terms");
    await linkBox.getByRole("button", { name: "Apply" }).click();
    await expect(body(page).getByRole("link", { name: "Link this." })).toHaveAttribute(
      "href",
      "https://example.com/terms",
    );

    // Clear formatting takes off what was set on the text, and the paragraph's alignment and indent.
    await selectLine(page, "Clear this formatting.");
    await tool(page, "Bold").click();
    await tool(page, "Text color").click();
    await page
      .getByRole("dialog", { name: "Text color" })
      .getByRole("button", { name: "Blue", exact: true })
      .click();
    await tool(page, "Increase indent").click();
    await selectLine(page, "Clear this formatting.");
    await tool(page, "Clear formatting").click();
    await expect(block(page, "Clear this formatting.").locator("strong, span")).toHaveCount(0);
    await expect(block(page, "Clear this formatting.")).toHaveCSS("margin-left", "0px");

    // Print opens the browser's print dialog.
    await page.evaluate(() => {
      (window as unknown as { printed: number }).printed = 0;
      window.print = () => void ((window as unknown as { printed: number }).printed += 1);
    });
    await tool(page, "Print").click();
    expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

    // All of it is saved, and comes back after a reload.
    await saved(page);
    expect(await storedMarks(id, "Make this bold")).toEqual([
      { type: "bold" },
      { type: "italic" },
      { type: "underline" },
    ]);
    expect(await storedMarks(id, "Paint this red")).toEqual(
      expect.arrayContaining([
        { type: "textStyle", attrs: expect.objectContaining({ color: "#ff0000" }) },
        { type: "highlight", attrs: { color: "#ffff00" } },
      ]),
    );
    expect(await storedMarks(id, "Set this in Georgia.")).toEqual([
      {
        type: "textStyle",
        attrs: expect.objectContaining({ fontFamily: "Georgia", fontSize: "19pt" }),
      },
    ]);
    expect((await storedBlock(id, "Make this a title.")).attrs).toMatchObject({
      namedStyle: "title",
    });
    expect(await storedBlock(id, "Make this heading two.")).toMatchObject({
      type: "heading",
      attrs: { level: 2 },
    });
    expect((await storedBlock(id, "Center and double-space")).attrs).toMatchObject({
      textAlign: "center",
      lineHeight: "2",
    });
    expect((await storedBlock(id, "Indent this twice.")).attrs).toMatchObject({ indentLeft: 1 });
    expect(await storedMarks(id, "Link this.")).toEqual([
      { type: "link", attrs: expect.objectContaining({ href: "https://example.com/terms" }) },
    ]);
    expect(await storedMarks(id, "Clear this formatting.")).toEqual([]);

    await page.reload();
    await expectMarked(page, "Make this bold, italic and underlined.");
    await expect(body(page).locator("mark")).toHaveCSS("background-color", "rgb(255, 255, 0)");
    await expect(body(page).locator("span", { hasText: "Set this in Georgia." }).last()).toHaveCSS(
      "font-family",
      "Georgia",
    );
    await expect(body(page).locator('p[data-named-style="title"]')).toHaveText(
      "Make this a title.",
    );
    await expect(body(page).getByRole("heading", { level: 2 })).toHaveText(
      "Make this heading two.",
    );
    await expect(block(page, "Center and double-space")).toHaveCSS("text-align", "center");
    await expect(checklistItems(page)).toHaveText("First task");
    await expect(body(page).locator("ul:not([data-type]) > li")).toHaveText("First bullet");
    await expect(body(page).locator("ol > li")).toHaveText("First number");
    await expect(block(page, "Indent this twice.")).toHaveCSS("margin-left", "96px");
    await expect(body(page).getByRole("link", { name: "Link this." })).toHaveAttribute(
      "href",
      "https://example.com/terms",
    );
  });

  test("each shortcut does what its control does, and it's saved", async ({ page }) => {
    const id = await make(
      "by shortcut",
      lines(
        "Bold italic underline.",
        "A heading by keys.",
        "Back to normal.",
        "Centered by keys.",
        "Numbered by keys.",
        "Bulleted by keys.",
        "Checked by keys.",
        "Indented by keys.",
        "Linked by keys.",
        "Bigger by keys.",
        "Cleared by keys.",
      ),
    );
    await openDocument(page, id);

    await selectLine(page, "Bold italic underline.");
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.press("ControlOrMeta+i");
    await page.keyboard.press("ControlOrMeta+u");
    await expectMarked(page, "Bold italic underline.");
    await expect(tool(page, "Bold")).toHaveAttribute("aria-pressed", "true");

    await block(page, "A heading by keys.").click();
    await page.keyboard.press("ControlOrMeta+Alt+2");
    await expect(body(page).getByRole("heading", { level: 2 })).toHaveText("A heading by keys.");
    await block(page, "Back to normal.").click();
    await page.keyboard.press("ControlOrMeta+Alt+1");
    await page.keyboard.press("ControlOrMeta+Alt+0");
    await expect(block(page, "Back to normal.")).toHaveJSProperty("tagName", "P");

    await block(page, "Centered by keys.").click();
    await page.keyboard.press("ControlOrMeta+Shift+e");
    await expect(block(page, "Centered by keys.")).toHaveCSS("text-align", "center");

    await block(page, "Numbered by keys.").click();
    await page.keyboard.press("ControlOrMeta+Shift+7");
    await block(page, "Bulleted by keys.").click();
    await page.keyboard.press("ControlOrMeta+Shift+8");
    await block(page, "Checked by keys.").click();
    await page.keyboard.press("ControlOrMeta+Shift+9");
    await expect(body(page).locator("ol > li")).toHaveText("Numbered by keys.");
    await expect(body(page).locator("ul:not([data-type]) > li")).toHaveText("Bulleted by keys.");
    await expect(checklistItems(page)).toHaveText("Checked by keys.");

    await block(page, "Indented by keys.").click();
    await page.keyboard.press("ControlOrMeta+BracketRight");
    await page.keyboard.press("ControlOrMeta+BracketRight");
    await page.keyboard.press("ControlOrMeta+BracketLeft");
    await expect(block(page, "Indented by keys.")).toHaveCSS("margin-left", "48px");

    // ⌘K in the document is a link, not the app's search.
    await selectLine(page, "Linked by keys.");
    await page.keyboard.press("ControlOrMeta+k");
    const linkBox = page.getByRole("dialog", { name: "Insert link" });
    const link = linkBox.getByRole("textbox", { name: "Link" });
    await expect(link).toBeFocused();
    await expect(page.getByRole("dialog", { name: "Search Spector" })).toHaveCount(0);
    await link.fill("https://example.com/keys");
    await link.press("Enter");
    await expect(linkBox).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect(body(page).getByRole("link", { name: "Linked by keys." })).toHaveAttribute(
      "href",
      "https://example.com/keys",
    );

    await selectLine(page, "Bigger by keys.");
    await page.keyboard.press("ControlOrMeta+Shift+Period");
    await page.keyboard.press("ControlOrMeta+Shift+Period");
    await expect(tool(page, "Font size")).toHaveAccessibleName("Font size: 14");

    await selectLine(page, "Cleared by keys.");
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.press("ControlOrMeta+Shift+r");
    await pause(page);
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(block(page, "Cleared by keys.").locator("strong")).toHaveCount(0);
    await expect(block(page, "Cleared by keys.")).toHaveCSS("text-align", "start");

    // Undo and redo by keys; ⌘P prints.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(block(page, "Cleared by keys.").locator("strong")).toHaveText("Cleared by keys.");
    await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");
    await expect(block(page, "Cleared by keys.").locator("strong")).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { printed: number }).printed = 0;
      window.print = () => void ((window as unknown as { printed: number }).printed += 1);
    });
    await page.keyboard.press("ControlOrMeta+p");
    expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

    await saved(page);
    await page.reload();
    await expectMarked(page, "Bold italic underline.");
    await expect(body(page).getByRole("heading", { level: 2 })).toHaveText("A heading by keys.");
    await expect(block(page, "Centered by keys.")).toHaveCSS("text-align", "center");
    await expect(body(page).locator("ol > li")).toHaveText("Numbered by keys.");
    await expect(checklistItems(page)).toHaveText("Checked by keys.");
    await expect(block(page, "Indented by keys.")).toHaveCSS("margin-left", "48px");
    await expect(body(page).getByRole("link", { name: "Linked by keys." })).toHaveAttribute(
      "href",
      "https://example.com/keys",
    );
    expect(await storedMarks(id, "Bigger by keys.")).toEqual([
      { type: "textStyle", attrs: expect.objectContaining({ fontSize: "14pt" }) },
    ]);
  });

  test("the toolbar by keyboard alone: one tab stop, arrows, menus, Escape back to the text", async ({
    page,
  }) => {
    const id = await make(
      "by keyboard",
      lines("Typed and styled by keyboard.", "Colored by keyboard."),
    );
    await openDocument(page, id);

    // From the text, Shift+Tab reaches the toolbar; Tab from the toolbar goes back to the text.
    await selectLine(page, "Typed and styled by keyboard.");
    await page.keyboard.press("Shift+Tab");
    await expect(tool(page, "Undo")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(body(page)).toBeFocused();
    // One tab stop: from the matter chip in the title bar, Tab passes the version and comment history buttons, AI
    // and Share at the title bar's end and lands on the menus (docs-menus.spec.ts), then on the toolbar, then on the text.
    await page.getByRole("button", { name: CONTRACT.label }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "See version history" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^Open comment history/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "AI: ask Spector about this document" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Share", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("menubar").getByRole("menuitem", { name: "File" })).toBeFocused();
    // The mode switch ends the menus' row.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Mode: Editing" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(tool(page, "Undo")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(body(page)).toBeFocused();

    // Arrows move along it, Home and End to its ends; Enter presses; Escape goes back to the text.
    await selectLine(page, "Typed and styled by keyboard.");
    await page.keyboard.press("Shift+Tab");
    await expect(tool(page, "Undo")).toBeFocused();
    await rove(page, "End");
    await expect(tool(page, "Clear formatting")).toBeFocused();
    await rove(page, "Home");
    await expect(tool(page, "Undo")).toBeFocused();
    await rove(page, "ArrowRight", 10);
    await expect(tool(page, "Bold")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tool(page, "Bold")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();
    await expect(body(page).locator("strong")).toHaveText("Typed and styled by keyboard.");

    // A menu: Styles opens with Enter, arrows choose, Enter applies and the text has the keyboard again.
    await page.keyboard.press("Shift+Tab");
    await expect(tool(page, "Bold")).toBeFocused();
    await rove(page, "ArrowLeft", 5);
    await expect(tool(page, "Styles")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu(page).getByRole("menuitemradio", { name: "Normal text" })).toBeFocused();
    await rove(page, "ArrowDown", 3);
    await expect(menu(page).getByRole("menuitemradio", { name: "Heading 1" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(body(page).getByRole("heading", { level: 1 })).toHaveText(
      "Typed and styled by keyboard.",
    );
    await expect(body(page)).toBeFocused();

    // The size box: Enter, type, Enter.
    await page.keyboard.press("Shift+Tab");
    await expect(tool(page, "Styles")).toBeFocused();
    await rove(page, "ArrowRight", 3);
    await expect(tool(page, "Font size")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.type("24");
    await page.keyboard.press("Enter");
    await expect(body(page)).toBeFocused();
    await expect(tool(page, "Font size")).toHaveAccessibleName("Font size: 24");

    // A color by arrows: the palette's first swatch is black; Right moves to the next.
    await selectLine(page, "Colored by keyboard.");
    await page.keyboard.press("Shift+Tab");
    await expect(tool(page, "Font size")).toBeFocused();
    await rove(page, "ArrowRight", 5);
    await expect(tool(page, "Text color")).toBeFocused();
    await page.keyboard.press("Enter");
    const palette = page.getByRole("dialog", { name: "Text color" });
    await expect(palette.getByRole("button", { name: "Black", exact: true })).toBeFocused();
    // Down a row to the bright colors, then along to blue.
    await rove(page, "ArrowDown");
    await expect(palette.getByRole("button", { name: "Red berry", exact: true })).toBeFocused();
    await rove(page, "ArrowRight", 7);
    await expect(palette.getByRole("button", { name: "Blue", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect(body(page).locator("span", { hasText: "Colored by keyboard." })).toHaveCSS(
      "color",
      "rgb(0, 0, 255)",
    );

    // Escape in a menu closes it and leaves the keyboard on its button.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Text color" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Text color" })).toHaveCount(0);
    await expect(tool(page, "Text color")).toBeFocused();

    await saved(page);
    await page.reload();
    await expect(body(page).getByRole("heading", { level: 1 })).toHaveText(
      "Typed and styled by keyboard.",
    );
    await expect(body(page).locator("span", { hasText: "Colored by keyboard." })).toHaveCSS(
      "color",
      "rgb(0, 0, 255)",
    );
  });

  test("every control names itself and its shortcut in a tooltip", async ({ page }) => {
    const id = await make("tooltips", lines("Hover the controls."));
    await openDocument(page, id);
    const tips: [string, string | null][] = [
      ["Undo", MAC ? "⌘Z" : "Ctrl+Z"],
      ["Bold", MAC ? "⌘B" : "Ctrl+B"],
      ["Numbered list", MAC ? "⌘⇧7" : "Ctrl+Shift+7"],
      ["Clear formatting", MAC ? "⌘\\" : "Ctrl+\\"],
      ["Paint format", null],
    ];
    for (const [name, keys] of tips) {
      await tool(page, name).hover();
      const tip = page.getByRole("tooltip");
      await expect(tip).toContainText(name);
      if (keys) await expect(tip).toContainText(keys);
      // Away in steps, as a hand moves: the tooltip lets the pointer cross to it, so it closes on
      // the move after the pointer has left.
      await page.mouse.move(0, 0, { steps: 4 });
      await expect(tip).toHaveCount(0);
    }
    // Screen readers hear the shortcut too.
    await expect(tool(page, "Bold")).toHaveAttribute(
      "aria-keyshortcuts",
      MAC ? "Meta+B" : "Control+B",
    );
  });

  test("paint format copies the formatting onto the next text; a double click keeps it on until Escape", async ({
    page,
  }) => {
    const id = await make(
      "paint format",
      lines("The source.", "First target.", "Second target.", "Third target.", "Untouched."),
    );
    await openDocument(page, id);

    // The source: bold, red, centered.
    await selectLine(page, "The source.");
    await tool(page, "Bold").click();
    await tool(page, "Text color").click();
    await page
      .getByRole("dialog", { name: "Text color" })
      .getByRole("button", { name: "Red", exact: true })
      .click();
    await tool(page, "Align").click();
    await menu(page).getByRole("menuitemradio", { name: "Center align" }).click();

    // One click: on for the next selection only.
    await pause(page);
    await block(page, "The source.").click();
    await tool(page, "Paint format").click();
    await expect(tool(page, "Paint format")).toHaveAttribute("aria-pressed", "true");
    await dragAcross(page, "First target.");
    await expect(tool(page, "Paint format")).toHaveAttribute("aria-pressed", "false");
    await expect(block(page, "First target.").locator("strong")).toHaveText("First target.");
    await expect(block(page, "First target.").locator("span").first()).toHaveCSS(
      "color",
      "rgb(255, 0, 0)",
    );
    await expect(block(page, "First target.")).toHaveCSS("text-align", "center");
    // It was one step: Undo takes all of it off.
    await page.keyboard.press("ControlOrMeta+z");
    await expect(block(page, "First target.").locator("strong")).toHaveCount(0);
    await expect(block(page, "First target.")).not.toHaveCSS("text-align", "center");
    await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");

    // A double click keeps it on, for one selection after another, until Escape.
    await block(page, "The source.").click();
    await tool(page, "Paint format").dblclick();
    await expect(tool(page, "Paint format")).toHaveAttribute("aria-pressed", "true");
    await dragAcross(page, "Second target.");
    await expect(block(page, "Second target.").locator("strong")).toHaveText("Second target.");
    await expect(tool(page, "Paint format")).toHaveAttribute("aria-pressed", "true");
    // By keyboard too: a selection made with Shift and the arrows takes it when Shift is let go.
    await selectLineByKeys(page, "Third target.");
    await expect(block(page, "Third target.").locator("strong")).toHaveText("Third target.");
    await page.keyboard.press("Escape");
    await expect(tool(page, "Paint format")).toHaveAttribute("aria-pressed", "false");
    await dragAcross(page, "Untouched.");
    await expect(block(page, "Untouched.").locator("strong")).toHaveCount(0);

    // Escape cancels before anything's painted.
    await block(page, "The source.").click();
    await tool(page, "Paint format").click();
    await page.keyboard.press("Escape");
    await expect(tool(page, "Paint format")).toHaveAttribute("aria-pressed", "false");
    await dragAcross(page, "Untouched.");
    await expect(block(page, "Untouched.").locator("strong")).toHaveCount(0);

    await saved(page);
    expect(await storedMarks(id, "Second target.")).toEqual(
      expect.arrayContaining([
        { type: "bold" },
        { type: "textStyle", attrs: expect.objectContaining({ color: "#ff0000" }) },
      ]),
    );
    expect((await storedBlock(id, "Third target.")).attrs).toMatchObject({ textAlign: "center" });
  });

  test("zoom scales the page and is remembered for the person", async ({ page }) => {
    const id = await make("zoom", lines("Zoomed text."));
    const other = await make("zoom elsewhere", lines("Another document."));
    await openDocument(page, id);
    const width = async () => (await body(page).boundingBox())!.width;
    expect(await width()).toBe(624);

    await tool(page, "Zoom").click();
    await menu(page).getByRole("menuitemradio", { name: "150%", exact: true }).click();
    await expect(tool(page, "Zoom")).toHaveAccessibleName("Zoom: 150%");
    await expect.poll(width).toBe(936);
    // The page still takes clicks and typing where they land.
    await block(page, "Zoomed text.").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" More.");
    await expect(block(page, "Zoomed text.")).toHaveText("Zoomed text. More.");

    // Remembered after a reload, and on another document.
    await page.reload();
    await expect(tool(page, "Zoom")).toHaveAccessibleName("Zoom: 150%");
    await expect.poll(width).toBe(936);
    await openDocument(page, other);
    await expect(tool(page, "Zoom")).toHaveAccessibleName("Zoom: 150%");
    await expect.poll(width).toBe(936);

    // Fit: the page as wide as the window allows.
    await tool(page, "Zoom").click();
    await menu(page).getByRole("menuitemradio", { name: "Fit" }).click();
    await expect(tool(page, "Zoom")).toHaveAccessibleName("Zoom: Fit");
    const sheet = body(page).locator("xpath=../..");
    await expect.poll(async () => (await sheet.boundingBox())!.width).toBeGreaterThan(816);
    const viewport = page.viewportSize()!;
    const box = (await sheet.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);

    // 50% back down.
    await tool(page, "Zoom").click();
    await menu(page).getByRole("menuitemradio", { name: "50%", exact: true }).click();
    await expect.poll(width).toBe(312);
  });

  test("in a narrow window the controls that don't fit are under More", async ({ page }) => {
    const id = await make("narrow", lines("Narrow window text."));
    await page.setViewportSize({ width: 820, height: 800 });
    await openDocument(page, id);
    const more = toolbar(page).getByRole("button", { name: "More", exact: true });
    await expect(more).toBeVisible();
    await expect(tool(page, "Clear formatting")).toHaveCount(0);
    const box = (await toolbar(page).boundingBox())!;
    // One row.
    expect(box.height).toBeLessThan(48);

    await selectLine(page, "Narrow window text.");
    await more.click();
    const extra = page.getByRole("toolbar", { name: "More formatting" });
    await expect(extra.getByRole("button", { name: "Clear formatting" })).toBeVisible();
    await extra.getByRole("button", { name: "Increase indent" }).click();
    await expect(block(page, "Narrow window text.")).toHaveCSS("margin-left", "48px");
    await expectAccessible(page);

    // Wider again, everything is back in the row.
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1600, height: 800 });
    await expect(tool(page, "Clear formatting")).toBeVisible();
    await expect(toolbar(page).getByRole("button", { name: "More", exact: true })).toHaveCount(0);
  });

  test("a document in the trash keeps only what doesn't change it", async ({ page }) => {
    const id = await createTestDocument({
      title: `${PREFIX} in the trash`,
      matterNumber: CONTRACT.number,
      content: lines("In the trash."),
      removed: true,
    });
    made.push(id);
    await page.goto(`/docs/${id}`);
    await expect(page.getByRole("region", { name: "In the trash" })).toBeVisible();
    await expect(tool(page, "Bold")).toBeDisabled();
    await expect(tool(page, "Styles")).toBeDisabled();
    await expect(tool(page, "Zoom")).toBeEnabled();
    await expect(tool(page, "Print")).toBeEnabled();
  });

  test("axe finds no violations in the toolbar and its menus", async ({ page }) => {
    const id = await make("axe", lines("Checked by axe.", "Second line."));
    await openDocument(page, id);
    await expectAccessible(page);

    await selectLine(page, "Checked by axe.");
    const opened: [string, Locator][] = [
      ["Zoom", menu(page)],
      ["Styles", menu(page)],
      ["Font", menu(page)],
      ["Align", menu(page)],
      ["Line & paragraph spacing", menu(page)],
      ["Text color", page.getByRole("dialog", { name: "Text color" })],
      ["Highlight color", page.getByRole("dialog", { name: "Highlight color" })],
      ["Font size", page.getByRole("dialog", { name: "Font size" })],
      ["Insert link", page.getByRole("dialog", { name: "Insert link" })],
    ];
    for (const [name, panel] of opened) {
      await tool(page, name).click();
      await expect(panel).toBeVisible();
      await expectAccessible(page);
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
    }
    // A checklist's boxes are named by their text.
    await block(page, "Second line.").click();
    await tool(page, "Checklist").click();
    await expect(body(page).getByRole("checkbox", { name: "Second line." })).toBeVisible();
    await expectAccessible(page);
  });
});
