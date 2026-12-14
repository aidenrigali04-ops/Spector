import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  clearFirmStyleDefaults,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentContent,
  expectHydrated,
  expectLeaseSettled,
  firmStyleDefaults,
  signInAs,
  type TestDocContent,
} from "./docs-support";

/*
 * Paragraph styles (Task 15): Update "Heading 1" to match restyles every Heading 1 from the selection's
 * look and keeps it over a reload; Dana (an owner) saves the document's styles as the firm's defaults, a
 * new document starts with them and an older one keeps its own until "Use the firm's default styles";
 * Sam (an attorney) has no Save. A style lives on the document (its attrs), so every paragraph in it
 * changes at once; the firm's defaults are a copy made when a document is created. Every document a test
 * changes is made for it, and the firm's defaults are cleared after each test.
 */

const PREFIX = "Styles spec:";

const para = (text: string): TestDocContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const heading = (text: string): TestDocContent => ({
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text }],
});
const doc = (...content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Formatting" });
const tool = (page: Page, name: string) =>
  toolbar(page).getByRole("button", { name: new RegExp(`^${name}(:|$)`) });
const menubar = (page: Page) => page.getByRole("menubar", { name: "Menus" });
const trigger = (page: Page, name: string) =>
  menubar(page).getByRole("menuitem", { name, exact: true });
/** An item in whatever menu is open, by its name: a command or a submenu. */
const item = (page: Page, name: string) =>
  page.getByRole("menu").getByRole("menuitem", { name, exact: true }).first();
const toast = (page: Page) => page.getByRole("status", { name: "Notifications" });
const h1 = (page: Page, text: string) =>
  body(page).getByRole("heading", { level: 1, name: text, exact: true });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expect(toolbar(page)).toBeVisible();
  await expectHydrated(trigger(page, "Format"));
  await expectLeaseSettled(page);
}

/** Format > Paragraph styles > `submenu` > `name`, by pointer, the way most people find it. */
async function stylesMenu(page: Page, submenu: string, name: string) {
  await trigger(page, "Format").click();
  await item(page, "Paragraph styles").click();
  await item(page, submenu).click();
  await item(page, name).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** Selects a whole line with a triple click, and waits until the editor has it. */
async function selectLine(page: Page, text: string) {
  await body(page).locator(":is(p, h1)", { hasText: text }).first().click({ clickCount: 3 });
  await page.waitForFunction((want) => {
    type Dom = HTMLElement & {
      editor?: {
        state: {
          selection: { from: number; to: number };
          doc: { textBetween: (from: number, to: number) => string };
        };
      };
    };
    const state = document.querySelector<Dom>('[aria-label="Document text"]')?.editor?.state;
    return state?.doc.textBetween(state.selection.from, state.selection.to) === want;
  }, text);
}

/** How a heading is drawn: its font size (px) and style. */
const looks = (page: Page, text: string) =>
  h1(page, text).evaluate((el) => {
    const css = getComputedStyle(el);
    return { size: css.fontSize, style: css.fontStyle };
  });

/** The stored document's styles (null when it has none of its own). */
const storedStyles = async (id: string) =>
  ((await documentContent(id)) as TestDocContent).attrs?.styles ?? null;

/** Makes the selected heading italic and 24pt, then Update "Heading 1" to match. */
async function restyleHeadingOne(page: Page, text: string) {
  await selectLine(page, text);
  await page.keyboard.press("ControlOrMeta+i");
  await tool(page, "Font size").click();
  const size = page.getByRole("textbox", { name: "Font size" });
  await size.fill("24");
  await size.press("Enter");
  await expect(tool(page, "Font size")).toHaveAccessibleName("Font size: 24");
  await stylesMenu(page, "Heading 1", 'Update "Heading 1" to match');
}

const ITALIC_24 = { size: "32px", style: "italic" }; // 24pt is 32px.
const SPECTOR_H1 = { size: "26.6667px", style: "normal" }; // 20pt.

test.describe("paragraph styles, as Dana Okafor", () => {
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
    await clearFirmStyleDefaults();
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test('Update "Heading 1" to match restyles every Heading 1, and the style survives a reload', async ({
    page,
  }) => {
    const id = await make(
      "update to match",
      doc(heading("Scope"), para("The services are set out below."), heading("Fees")),
    );
    await openDocument(page, id);
    await expect.poll(() => looks(page, "Fees")).toEqual(SPECTOR_H1);

    await restyleHeadingOne(page, "Scope");

    // Both headings take the style, and the one it came from loses the marks that now match it.
    await expect.poll(() => looks(page, "Scope")).toEqual(ITALIC_24);
    await expect.poll(() => looks(page, "Fees")).toEqual(ITALIC_24);
    await expect(body(page).locator("h1 em, h1 span[style]")).toHaveCount(0);
    // The body text keeps its own style.
    await expect(body(page).locator("p", { hasText: "The services" })).toHaveCSS(
      "font-style",
      "normal",
    );

    // Saved on the document, not on its text.
    await expect
      .poll(async () => ((await storedStyles(id)) as Record<string, unknown> | null)?.heading1)
      .toEqual({ font: null, size: 24, bold: true, italic: true, color: null });

    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect.poll(() => looks(page, "Scope")).toEqual(ITALIC_24);
    await expect.poll(() => looks(page, "Fees")).toEqual(ITALIC_24);
  });

  test("the firm's default styles: Dana saves them, a new document starts with them, and an older one keeps its own", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await clearFirmStyleDefaults();
    const older = await make("older", doc(heading("Older terms"), para("Made before.")));
    const source = await make("source", doc(heading("Recitals"), para("The parties agree.")));

    await openDocument(page, source);
    await restyleHeadingOne(page, "Recitals");
    await expect.poll(() => looks(page, "Recitals")).toEqual(ITALIC_24);
    await stylesMenu(page, "Options", "Save as the firm's default styles");
    await expect(toast(page)).toContainText("Styles saved as the firm's defaults");
    await expect
      .poll(async () => (await firmStyleDefaults())?.heading1)
      .toEqual({ font: null, size: 24, bold: true, italic: true, color: null });

    // A new document, from the Docs home's Blank document: the firm's styles are its own.
    await page.goto("/docs");
    const blank = page
      .getByRole("region", { name: "Start a new document" })
      .getByRole("button", { name: "Blank document" });
    await expectHydrated(blank);
    await blank.click();
    const dialog = page.getByRole("dialog", { name: "New document" });
    const client = dialog.getByRole("combobox", { name: "Client" });
    await client.fill("bellhaven");
    await dialog.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    const fresh = new URL(page.url()).pathname.split("/").pop()!;
    made.push(fresh);
    await expect(body(page)).toBeVisible();
    expect(((await storedStyles(fresh)) as Record<string, unknown> | null)?.heading1).toEqual({
      font: null,
      size: 24,
      bold: true,
      italic: true,
      color: null,
    });
    await expect(body(page)).toHaveAttribute("style", /--doc-style-h1-style: italic/);

    // The older document keeps Spector's until it's asked to take the firm's.
    expect(await storedStyles(older)).toBeNull();
    await openDocument(page, older);
    await expect.poll(() => looks(page, "Older terms")).toEqual(SPECTOR_H1);
    await stylesMenu(page, "Options", "Use the firm's default styles");
    await expect(toast(page)).toContainText("Firm's default styles applied");
    await expect.poll(() => looks(page, "Older terms")).toEqual(ITALIC_24);
    await expect
      .poll(async () => ((await storedStyles(older)) as Record<string, unknown> | null)?.heading1)
      .toMatchObject({ italic: true, size: 24 });
  });
});

test.describe("paragraph styles, as Sam Reyes", () => {
  const made: string[] = [];
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("an attorney uses the firm's styles and resets them, and has no Save as the firm's defaults", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} attorney`,
      matterNumber: CONTRACT.number,
      content: doc(heading("Notice"), para("Sent by post.")),
    });
    made.push(id);
    await signInAs(page, "Sam");
    await openDocument(page, id);

    await trigger(page, "Format").click();
    await item(page, "Paragraph styles").click();
    await item(page, "Options").click();
    const options = page.getByRole("menu", { name: "Options", exact: true });
    // By name; an item's keys column (empty here) is beside its name, not in it.
    await expect(options.getByRole("menuitem")).toHaveText([
      /^Use the firm's default styles/,
      /^Reset styles/,
    ]);
    await expect(page.getByRole("menuitem", { name: /Save as the firm/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
  });
});
