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
 * The page as Google Docs draws it: the paper and margins from File > Page setup (Letter, Legal or
 * A4, portrait or landscape, margins in inches, or Pageless), each page its own sheet with the desk between them, and the
 * ruler above the page with the paragraph's left, first line and right indents, which move by
 * dragging or by the arrow keys, an eighth of an inch at a time. Every document a test changes is
 * made for it.
 */

const PREFIX = "Page spec:";
const MAC = process.platform === "darwin";

const lines = (...text: string[]): TestDocContent => ({
  type: "doc",
  content: text.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});
/** Enough paragraphs for a few pages. */
const longText = (count: number) =>
  lines(...Array.from({ length: count }, (_, i) => `Clause ${i + 1} of the long agreement.`));

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
/** The page: the text's editor sits in it. */
const sheet = (page: Page) => body(page).locator("xpath=../..");
/** Each page's sheet, behind the text. */
const pages = (page: Page) => sheet(page).locator("[data-page]");
const dialog = (page: Page) => page.getByRole("dialog", { name: "Page setup" });
const slider = (page: Page, name: string) => page.getByRole("slider", { name, exact: true });
const block = (page: Page, text: string) => body(page).locator("p", { hasText: text }).first();

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await expectLeaseSettled(page);
}

/** File > Page setup. The File menu arrives with the menus; until then the editor's own command opens it. */
async function openPageSetup(page: Page) {
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("spector:docs-command", { detail: { id: "page_setup" } })),
  );
  await expect(dialog(page)).toBeVisible();
}

const size = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return { width: Math.round(box.width), height: Math.round(box.height) };
};

/** Where an element sits from the top of the page, at 100%. */
const offsetTop = (locator: Locator) => locator.evaluate((el) => (el as HTMLElement).offsetTop);

/** The stored content's paragraph that holds this text, and its attributes. */
async function storedAttrs(id: string, text: string): Promise<Record<string, unknown>> {
  const doc = (await documentContent(id)) as TestDocContent;
  const found = doc.content?.find((n) => JSON.stringify(n).includes(text));
  if (!found) throw new Error(`No paragraph with "${text}" stored`);
  return (found as { attrs?: Record<string, unknown> }).attrs ?? {};
}

test.describe("the page and the ruler, as Dana Okafor", () => {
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

  test("Page setup to Legal landscape with 1.5-inch margins changes the pages, and survives a reload", async ({
    page,
  }) => {
    const id = await make("legal landscape", longText(48));
    await openDocument(page, id);

    // Letter, upright, 1-inch margins: pages of 816 by 1056, the second 12 pixels of desk below the first.
    expect((await size(sheet(page))).width).toBe(816);
    expect((await size(body(page))).width).toBe(624);
    await expect(pages(page).nth(1)).toBeAttached();
    expect(await size(pages(page).first())).toEqual({ width: 816, height: 1056 });
    expect(await offsetTop(pages(page).nth(1))).toBe(1056 + 12);

    await openPageSetup(page);
    await expect(dialog(page).getByRole("radio", { name: "Portrait" })).toBeChecked();
    await expect(dialog(page).getByRole("combobox", { name: "Paper size" })).toHaveText(/Letter/);
    await expect(dialog(page).getByRole("textbox", { name: "Top" })).toHaveValue("1");
    await expectAccessible(page);

    await dialog(page).getByRole("radio", { name: "Landscape" }).click();
    await dialog(page).getByRole("combobox", { name: "Paper size" }).click();
    await page.getByRole("option", { name: /^Legal/ }).click();
    for (const side of ["Top", "Bottom", "Left", "Right"])
      await dialog(page).getByRole("textbox", { name: side }).fill("1.5");
    // A margin out of range says so, and nothing changes until it's fixed.
    await dialog(page).getByRole("textbox", { name: "Left" }).fill("0.1");
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await expect(dialog(page).getByText("Enter 0.25 to 4 inches.")).toBeVisible();
    await expect(dialog(page).getByRole("textbox", { name: "Left" })).toBeFocused();
    await dialog(page).getByRole("textbox", { name: "Left" }).fill("1.5");
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();

    // Legal on its side is 14 by 8.5 inches: 1344 by 816, with 144-pixel margins around 1056 by 528
    // of text. 48 lines of 36 pixels, 14 to a page: four pages.
    const expectLegal = async () => {
      await expect.poll(async () => (await size(sheet(page))).width).toBe(1344);
      expect((await size(body(page))).width).toBe(1056);
      await expect(body(page)).toHaveAttribute("data-layout", "done");
      await expect(pages(page)).toHaveCount(4);
      expect(await size(pages(page).first())).toEqual({ width: 1344, height: 816 });
      expect(await offsetTop(pages(page).nth(1))).toBe(816 + 12);
      expect(await offsetTop(pages(page).nth(3))).toBe(3 * (816 + 12));
      // The pages are a whole number of pages tall, with the desk between them.
      expect((await size(sheet(page))).height).toBe(4 * 816 + 3 * 12);
    };
    await expectLegal();

    await page.reload();
    await expect(body(page)).toBeVisible();
    await expectLegal();
    await openPageSetup(page);
    await expect(dialog(page).getByRole("radio", { name: "Landscape" })).toBeChecked();
    await expect(dialog(page).getByRole("combobox", { name: "Paper size" })).toHaveText(/Legal/);
    await expect(dialog(page).getByRole("textbox", { name: "Right" })).toHaveValue("1.5");
    // Cancel changes nothing.
    await dialog(page).getByRole("textbox", { name: "Right" }).fill("3");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect((await size(body(page))).width).toBe(1056);
  });

  test("Pageless drops the pages and the ruler, widens the text to the window, and survives a reload", async ({
    page,
  }) => {
    const id = await make("pageless", longText(48));
    await openDocument(page, id);
    await expect(pages(page).nth(1)).toBeAttached();
    await expect(slider(page, "Left indent")).toBeVisible();

    await openPageSetup(page);
    await dialog(page).getByRole("tab", { name: "Pageless" }).click();
    await expectAccessible(page);
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await expect(dialog(page)).toHaveCount(0);

    const expectPageless = async () => {
      await expect(pages(page)).toHaveCount(0);
      await expect(slider(page, "Left indent")).toHaveCount(0);
      // Wider than Letter's 624 pixels of text, and no wider than pageless's 960.
      await expect.poll(async () => (await size(body(page))).width).toBeGreaterThan(624);
      expect((await size(body(page))).width).toBeLessThanOrEqual(960);
    };
    await expectPageless();
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expectPageless();

    // A wider window, and the text stops at 960.
    await page.setViewportSize({ width: 1800, height: 900 });
    await expect.poll(async () => (await size(body(page))).width).toBe(960);

    // Back to pages: the size and margins it had come back with them.
    await openPageSetup(page);
    await expect(dialog(page).getByRole("tab", { name: "Pageless" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await dialog(page).getByRole("tab", { name: "Pages" }).click();
    await expect(dialog(page).getByRole("textbox", { name: "Top" })).toHaveValue("1");
    await dialog(page).getByRole("button", { name: "OK" }).click();
    await expect(pages(page).nth(1)).toBeAttached();
    expect((await size(body(page))).width).toBe(624);
  });

  test("a dragged and a keyboard-moved indent marker change the paragraph's indent", async ({
    page,
  }) => {
    const id = await make(
      "ruler",
      lines(
        "Drag my left indent.",
        "Move my first line by keys.",
        "Move my right indent by keys.",
        "Both of us move.",
        "Together.",
      ),
    );
    await openDocument(page, id);

    // The ruler follows the paragraph with the caret: nothing indented yet.
    await block(page, "Drag my left indent.").click();
    const left = slider(page, "Left indent");
    await expect(left).toHaveAttribute("aria-valuenow", "0");
    await expect(slider(page, "First line indent")).toHaveAttribute("aria-valuenow", "0");
    await expect(slider(page, "Right indent")).toHaveAttribute("aria-valuenow", "6.5");
    await expectAccessible(page);

    // Dragged an inch (96 pixels at 100%) to the right: the paragraph moves in an inch, as one step.
    const box = (await left.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 48, box.y + box.height / 2, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2 + 96, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(block(page, "Drag my left indent.")).toHaveCSS("margin-left", "96px");
    await expect(left).toHaveAttribute("aria-valuenow", "1");
    // The first line went with it.
    await expect(slider(page, "First line indent")).toHaveAttribute("aria-valuenow", "1");
    // The text kept the keyboard; one undo takes the whole drag back, one redo puts it back.
    await expect(body(page)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(block(page, "Drag my left indent.")).toHaveCSS("margin-left", "0px");
    await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");
    await expect(block(page, "Drag my left indent.")).toHaveCSS("margin-left", "96px");

    // The first line, by keys: four eighths of an inch to the right.
    await block(page, "Move my first line by keys.").click();
    const first = slider(page, "First line indent");
    await expect(first).toHaveAttribute("aria-valuenow", "0");
    await first.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await expect(first).toHaveAttribute("aria-valuenow", "0.5");
    await expect(block(page, "Move my first line by keys.")).toHaveCSS("text-indent", "48px");
    await expect(block(page, "Move my first line by keys.")).toHaveCSS("margin-left", "0px");
    // Each press is its own step.
    await block(page, "Move my first line by keys.").click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(block(page, "Move my first line by keys.")).toHaveCSS("text-indent", "36px");
    await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");

    // The right indent, by keys: a whole inch in from the right margin, and Home takes it back out.
    await block(page, "Move my right indent by keys.").click();
    const right = slider(page, "Right indent");
    await right.focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft");
    await expect(right).toHaveAttribute("aria-valuenow", "5.5");
    await expect(right).toHaveAttribute("aria-valuetext", "1 inch from the right margin");
    await expect(block(page, "Move my right indent by keys.")).toHaveCSS("margin-right", "96px");

    // Every paragraph in the selection moves together.
    await block(page, "Both of us move.").click();
    await page.keyboard.press("Shift+ArrowDown");
    // The editor hears where a selection went a moment after the browser moves it: wait until it has both paragraphs.
    await page.waitForFunction(() => {
      const editor = (
        document.querySelector('[aria-label="Document text"]') as
          | (HTMLElement & {
              editor?: { state: { selection: { $to: { parent: { textContent: string } } } } };
            })
          | null
      )?.editor;
      return editor?.state.selection.$to.parent.textContent === "Together.";
    });
    await left.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(block(page, "Both of us move.")).toHaveCSS("margin-left", "24px");
    await expect(block(page, "Together.")).toHaveCSS("margin-left", "24px");

    // All of it is saved, in inches, and there after a reload.
    await expect(status(page)).toHaveText("Saved");
    expect(await storedAttrs(id, "Drag my left indent.")).toMatchObject({
      indentLeft: 1,
      indentFirstLine: 0,
      indentRight: 0,
    });
    expect(await storedAttrs(id, "Move my first line by keys.")).toMatchObject({
      indentLeft: 0,
      indentFirstLine: 0.5,
    });
    expect(await storedAttrs(id, "Move my right indent by keys.")).toMatchObject({
      indentRight: 1,
    });
    expect(await storedAttrs(id, "Together.")).toMatchObject({ indentLeft: 0.25 });
    expect(await storedAttrs(id, "Together.")).not.toHaveProperty("indent");
    await page.reload();
    await expect(block(page, "Drag my left indent.")).toHaveCSS("margin-left", "96px");
    await expect(block(page, "Move my first line by keys.")).toHaveCSS("text-indent", "48px");
    await expect(block(page, "Move my right indent by keys.")).toHaveCSS("margin-right", "96px");
  });

  test("a hanging indent: the first line dragged back to the margin", async ({ page }) => {
    const id = await make(
      "hanging",
      lines(
        "A long first line that hangs out to the left of the rest of the paragraph, as a definition does.",
      ),
    );
    await openDocument(page, id);
    await block(page, "A long first line").click();
    const left = slider(page, "Left indent");
    await left.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    const first = slider(page, "First line indent");
    await expect(first).toHaveAttribute("aria-valuenow", "0.5");
    // The first line can't go left of the margin.
    await first.focus();
    await page.keyboard.press("Home");
    await expect(first).toHaveAttribute("aria-valuenow", "0");
    await page.keyboard.press("ArrowLeft");
    await expect(first).toHaveAttribute("aria-valuenow", "0");
    await expect(block(page, "A long first line")).toHaveCSS("margin-left", "48px");
    await expect(block(page, "A long first line")).toHaveCSS("text-indent", "-48px");
    // And the left indent can't come back past it.
    await expect(left).toHaveAttribute("aria-valuemin", "0.5");
  });

  test("the ruler is hidden in a narrow window, where the page takes the width there is", async ({
    page,
  }) => {
    const id = await make("narrow", longText(48));
    await page.setViewportSize({ width: 700, height: 800 });
    await openDocument(page, id);
    await expect(slider(page, "Left indent")).toBeHidden();
    await expect(pages(page).first()).toBeHidden();
  });
});
