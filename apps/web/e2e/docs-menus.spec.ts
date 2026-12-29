import { MENUS, shortcut, type MenuEntry } from "@spector/core/docs";
import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentContent,
  documentRow,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * Google Docs' menus under the title (Task 8): File, Edit, View, Insert, Format, Tools and Help, every
 * item reached from the keyboard, the File items that work on the whole document, the keys the
 * document owns against the app's, the shortcut list and menu search, paste without formatting, page
 * breaks and full screen. Every document a test changes is made for it.
 */

const PREFIX = "Menus spec:";
const MAC = process.platform === "darwin";

const lines = (...text: string[]): TestDocContent => ({
  type: "doc",
  content: text.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
const menubar = (page: Page) => page.getByRole("menubar", { name: "Menus" });
const trigger = (page: Page, name: string) =>
  menubar(page).getByRole("menuitem", { name, exact: true });
/** The open menu, or its open submenu, by its name. */
const openMenu = (page: Page, name: string) => page.getByRole("menu", { name, exact: true });
/** An item in whatever menu is open, by its name: a command, a toggle or a submenu. */
const item = (page: Page, name: string) => {
  const menus = page.getByRole("menu");
  return menus
    .getByRole("menuitem", { name, exact: true })
    .or(menus.getByRole("menuitemcheckbox", { name, exact: true }))
    .first();
};
const toast = (page: Page) => page.getByRole("status", { name: "Notifications" });
const focused = (page: Page) => page.locator(":focus");
const block = (page: Page, text: string) =>
  body(page).locator(":is(p, h1, h2, h3)", { hasText: text }).first();

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

/** Moves the keyboard by a key, waiting until it moved, as a person's next press would. */
async function rove(page: Page, key: string, times = 1) {
  type Marked = Window & { roveFrom?: Element | null };
  for (let i = 0; i < times; i++) {
    await page.evaluate(() => void ((window as Marked).roveFrom = document.activeElement));
    await page.keyboard.press(key);
    await page.waitForFunction(() => document.activeElement !== (window as Marked).roveFrom);
  }
}

async function saved(page: Page) {
  await expect(status(page)).toHaveText("Saved");
}

/** The caret at the end of a line of text. */
async function caretAfter(page: Page, text: string) {
  await block(page, text).click();
  await page.keyboard.press(MAC ? "Control+e" : "End");
}

/** Every node of a stored document, depth first. */
function nodesOf(node: TestDocContent): TestDocContent[] {
  return [node, ...(node.content ?? []).flatMap(nodesOf)];
}

/**
 * Walks a menu's items with ↓ from the first, which has the keyboard: each in order, a submenu's
 * items too (→ in, ← back out). Separators are passed over.
 */
async function walk(page: Page, items: readonly MenuEntry[]) {
  const reachable = items.filter((entry) => !("separator" in entry));
  for (const [i, entry] of reachable.entries()) {
    if (i > 0) await rove(page, "ArrowDown");
    if ("command" in entry) {
      await expect(focused(page)).toHaveAccessibleName(shortcut(entry.command).label);
    } else if ("items" in entry) {
      await expect(focused(page)).toHaveAccessibleName(entry.label);
      await rove(page, "ArrowRight");
      await expect(openMenu(page, entry.label)).toBeVisible();
      await walk(page, entry.items);
      await rove(page, "ArrowLeft");
      await expect(focused(page)).toHaveAccessibleName(entry.label);
    }
  }
}

test.describe("the menus, as Dana Okafor", () => {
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
    await deleteDocumentsTitledLike(`Copy of ${PREFIX}`);
  });

  test("every item is reached by keyboard from the menubar, and Escape goes back to the text", async ({
    page,
  }) => {
    const id = await make("keyboard", lines("Walked by keyboard."));
    await openDocument(page, id);

    // One tab stop for the menus and one for the Mode switch, between the title bar and the toolbar.
    await block(page, "Walked by keyboard.").click();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("button", { name: "Mode: Editing" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(trigger(page, "File")).toBeFocused();
    await rove(page, "ArrowRight");
    await expect(trigger(page, "Edit")).toBeFocused();
    await rove(page, "ArrowLeft");

    // Enter opens File on its first item; → from inside a menu opens the next on its first item.
    for (const [i, menu] of MENUS.entries()) {
      if (i === 0) await rove(page, "Enter");
      else {
        // → on a submenu opens it: from Insert's last item (Special characters) go to its first first.
        const before = MENUS[i - 1]!.items.filter((entry) => !("separator" in entry));
        if ("items" in before.at(-1)!) await rove(page, "Home");
        await rove(page, "ArrowRight");
      }
      await expect(trigger(page, menu.label)).toHaveAttribute("aria-expanded", "true");
      await walk(page, menu.items);
    }

    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(body(page)).toBeFocused();
  });

  test("a menu opens by its letter, underlines the letters, and typing moves to an item", async ({
    page,
  }) => {
    const id = await make("letters", lines("Opened by its letter."));
    await openDocument(page, id);
    await block(page, "Opened by its letter.").click();

    await page.keyboard.press(MAC ? "Control+Alt+f" : "Alt+f");
    await expect(openMenu(page, "File")).toBeVisible();
    await expect(focused(page)).toHaveAccessibleName("New document");
    await expect(trigger(page, "Format").locator("[data-mnemonic]")).toHaveText("o");
    await expect(trigger(page, "Format").locator("[data-mnemonic]")).toHaveClass(/underline/);
    // Typing a letter goes to the next item starting with it.
    await rove(page, "m");
    await expect(focused(page)).toHaveAccessibleName("Make a copy");
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();

    // Opened with the pointer, the letters aren't underlined.
    await trigger(page, "Edit").click();
    await expect(openMenu(page, "Edit")).toBeVisible();
    await expect(trigger(page, "Edit").locator("[data-mnemonic]")).not.toHaveClass(/underline/);
    await page.keyboard.press("Escape");
  });

  test("File > Make a copy and Move to trash work from the editor", async ({ page }) => {
    const id = await make("copy and trash", lines("Copied, then trashed."));
    await openDocument(page, id);

    await trigger(page, "File").click();
    await item(page, "Make a copy").click();
    await expect(toast(page)).toContainText("Copy made");
    await expect(page).not.toHaveURL(new RegExp(`/docs/${id}$`));
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    const copy = new URL(page.url()).pathname.split("/").pop()!;
    made.push(copy);
    await expect(block(page, "Copied, then trashed.")).toBeVisible();
    expect((await documentRow(copy)).title).toBe(`Copy of ${PREFIX} copy and trash`);

    // The copy to the trash: the Docs home, with Undo.
    await expectHydrated(trigger(page, "File"));
    await trigger(page, "File").click();
    await item(page, "Move to trash").click();
    await expect(page).toHaveURL(/\/docs$/);
    await expect(toast(page)).toContainText("Document moved to trash");
    await expect.poll(async () => (await documentRow(copy)).deleted_at).not.toBeNull();
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(toast(page)).toContainText("Document restored");
    await expect.poll(async () => (await documentRow(copy)).deleted_at).toBeNull();
  });

  test("⌘K in the document makes a link; outside it, ⌘K opens the app's search", async ({
    page,
  }) => {
    const id = await make("command k", lines("Linked from the keys."));
    await openDocument(page, id);

    await block(page, "Linked from the keys.").click({ clickCount: 3 });
    await page.keyboard.press("ControlOrMeta+k");
    const linkBox = page.getByRole("dialog", { name: "Insert link" });
    await expect(linkBox.getByRole("textbox", { name: "Link" })).toBeFocused();
    await expect(page.getByRole("dialog", { name: "Search Spector" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(linkBox).toHaveCount(0);
    await expect(body(page)).toBeFocused();

    // From the menus, outside the text, ⌘K is the app's.
    await trigger(page, "File").focus();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Search Spector" })).toBeVisible();
    await expect(linkBox).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("⌘. in the document makes superscript and leaves the preview alone", async ({ page }) => {
    const id = await make("command period", lines("Raised by the keys."));
    await openDocument(page, id);
    const preview = page.getByRole("complementary", { name: "Preview" });
    await page.getByRole("button", { name: CONTRACT.label }).click();
    await expect(preview).toBeVisible();

    await block(page, "Raised by the keys.").click({ clickCount: 3 });
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(body(page).locator("sup")).toHaveText("Raised by the keys.");
    await expect(preview).toBeVisible();

    // Outside the text, ⌘. is the app's: it closes the preview.
    await trigger(page, "File").focus();
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(preview).toBeHidden();
  });

  test("the shortcut list finds both indents, from ⌘/ and from Help", async ({ page }) => {
    const id = await make("shortcut list", lines("Looking up keys."));
    await openDocument(page, id);
    await block(page, "Looking up keys.").click();

    await page.keyboard.press("ControlOrMeta+Slash");
    const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    const search = list.getByRole("searchbox", { name: "Search shortcuts" });
    await expect(search).toBeFocused();
    await expect(list.getByRole("region", { name: "Common actions" })).toBeVisible();
    await search.fill("indent");
    await expect(list.locator("[data-shortcut]")).toHaveText([
      /^Decrease indent/,
      /^Increase indent/,
    ]);
    await expect(list.getByRole("region")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();

    await trigger(page, "Help").click();
    await item(page, "Keyboard shortcuts").click();
    await expect(list.getByRole("searchbox", { name: "Search shortcuts" })).toHaveValue("");
    await page.keyboard.press("Escape");
  });

  test("menu search runs Word count", async ({ page }) => {
    const id = await make("menu search", lines("Counted from the search."));
    await openDocument(page, id);
    await block(page, "Counted from the search.").click();

    await page.keyboard.press("Alt+Slash");
    const search = page.getByRole("dialog", { name: "Search the menus" });
    const field = search.getByRole("combobox", { name: "Menu commands" });
    await expect(field).toBeFocused();
    await field.fill("word count");
    const options = search.getByRole("option");
    await expect(options).toHaveCount(2);
    await expect(options.nth(0)).toContainText("Show word count");
    await expect(options.nth(1)).toContainText("Word count");
    await expect(options.nth(1)).toContainText("Tools");
    await field.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await field.press("Enter");
    await expect(search).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Word count" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();
  });

  test("⌘⇧V pastes without the copied formatting", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const id = await make("plain paste", {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bold words", marks: [{ type: "bold" }] } as TestDocContent,
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Pasted here:" }] },
      ],
    });
    await openDocument(page, id);

    await block(page, "Bold words").click({ clickCount: 3 });
    await page.keyboard.press("ControlOrMeta+c");
    await caretAfter(page, "Pasted here:");
    await page.keyboard.type(" ");
    await page.keyboard.press("ControlOrMeta+Shift+v");
    await expect(block(page, "Pasted here:")).toHaveText("Pasted here: Bold words");
    await expect(block(page, "Pasted here:").locator("strong")).toHaveCount(0);
    await saved(page);
    const stored = nodesOf((await documentContent(id)) as TestDocContent);
    const pasted = stored.find((n) => n.text?.includes("Bold words") && n.text !== "Bold words");
    expect(pasted?.text).toBe("Pasted here: Bold words");
    expect((pasted as { marks?: unknown }).marks).toBeUndefined();
  });

  test("Edit > Copy and Edit > Paste work through the menu, formatting kept", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const id = await make("menu clipboard", {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bold words", marks: [{ type: "bold" }] } as TestDocContent,
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "Pasted here:" }] },
      ],
    });
    await openDocument(page, id);

    // Nothing selected: nothing to copy.
    await caretAfter(page, "Pasted here:");
    await trigger(page, "Edit").click();
    await expect(item(page, "Copy")).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");

    await block(page, "Bold words").click({ clickCount: 3 });
    await trigger(page, "Edit").click();
    await item(page, "Copy").click();
    await expect(openMenu(page, "Edit")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await caretAfter(page, "Pasted here:");
    await page.keyboard.type(" ");
    await trigger(page, "Edit").click();
    await item(page, "Paste").click();
    await expect(body(page).locator("strong", { hasText: "Bold words" })).toHaveCount(2);
    await saved(page);
    const stored = nodesOf((await documentContent(id)) as TestDocContent);
    const bold = stored.filter(
      (n) =>
        n.text === "Bold words" &&
        ((n as { marks?: { type: string }[] }).marks ?? []).some((m) => m.type === "bold"),
    );
    expect(bold).toHaveLength(2);
  });

  test("Insert > Smart chips types an @ and opens the chip menu", async ({ page }) => {
    const id = await make("smart chips", lines("Signed by"));
    await openDocument(page, id);

    await caretAfter(page, "Signed by");
    await trigger(page, "Insert").click();
    await item(page, "Smart chips").click();
    const chipMenu = page.getByRole("listbox", { name: "Smart chips" });
    await expect(chipMenu).toBeVisible();
    await expect(block(page, "Signed by")).toHaveText("Signed by @");
    // The text has the keyboard: typing narrows the menu, as after a typed @.
    await expect(body(page)).toBeFocused();
    await page.keyboard.type("Dana");
    await expect(chipMenu.getByRole("option", { name: /^Dana Okafor/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(chipMenu).toHaveCount(0);
  });

  test("a page break pushes the next line to the next page, and survives a reload", async ({
    page,
  }) => {
    const id = await make("page break", lines("Before the break.", "After the break."));
    await openDocument(page, id);

    await caretAfter(page, "Before the break.");
    await page.keyboard.press("ControlOrMeta+Enter");
    const pageBreak = body(page).locator("[data-page-break]");
    await expect(pageBreak).toHaveCount(1);
    await saved(page);
    await page.reload();
    await expect(pageBreak).toHaveCount(1);
    await expect(pageBreak).toHaveAttribute("role", "separator");

    // The next line starts at the top of the second page's text: its sheet's top and margin.
    const sheet = page.locator("[data-doc-desk] [data-doc-text]").locator("..");
    await expect(body(page)).toHaveAttribute("data-layout", "done");
    const second = await sheet.locator("[data-page]").nth(1).boundingBox();
    const after = await block(page, "After the break.").boundingBox();
    expect(second).not.toBeNull();
    expect(Math.abs(after!.y - (second!.y + 96))).toBeLessThan(2);

    const stored = (await documentContent(id)) as TestDocContent;
    expect(stored.content?.map((n) => n.type)).toEqual(["paragraph", "pageBreak", "paragraph"]);
    expect((await documentRow(id)).body_text).toBe("Before the break.\nAfter the break.");

    // Insert > Page break does the same.
    await caretAfter(page, "After the break.");
    await trigger(page, "Insert").click();
    await item(page, "Page break").click();
    await expect(pageBreak).toHaveCount(2);
  });

  test("View > Full screen hides the title bar, menus and toolbar, and Escape brings them back", async ({
    page,
  }) => {
    const id = await make("full screen", lines("Written full screen."));
    await openDocument(page, id);
    const toolbar = page.getByRole("toolbar", { name: "Formatting" });
    const home = page.getByRole("link", { name: "Docs home" });

    await caretAfter(page, "Written full screen.");
    await trigger(page, "View").click();
    await item(page, "Full screen").click();
    await expect(menubar(page)).toBeHidden();
    await expect(toolbar).toBeHidden();
    await expect(home).toBeHidden();
    await expect(body(page)).toBeFocused();
    // Clicked back into the text, so no tooltip under the pointer takes the Escape below first.
    await caretAfter(page, "Written full screen.");
    await page.keyboard.type(" More.");

    await page.keyboard.press("Escape");
    await expect(menubar(page)).toBeVisible();
    await expect(toolbar).toBeVisible();
    await expect(home).toBeVisible();
    await expect(block(page, "Written full screen.")).toHaveText("Written full screen. More.");
  });

  test("with the preview open, one Escape leaves full screen or closes the preview, never both", async ({
    page,
  }) => {
    const id = await make("full screen preview", lines("Written beside the preview."));
    await openDocument(page, id);
    const preview = page.getByRole("complementary", { name: "Preview" });
    const fullScreen = async () => {
      await trigger(page, "View").click();
      await item(page, "Full screen").click();
      await expect(menubar(page)).toBeHidden();
      // The pointer rests on the text, so no tooltip under it takes an Escape first.
      await block(page, "Written beside the preview.").hover();
    };
    await page.getByRole("button", { name: CONTRACT.label }).click();
    await expect(preview).toBeVisible();

    // In the text, Escape leaves full screen and the preview stays.
    await caretAfter(page, "Written beside the preview.");
    await fullScreen();
    await expect(body(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menubar(page)).toBeVisible();
    await expect(preview).toBeVisible();

    // Outside the text, the preview's Escape comes first; the next one leaves full screen.
    await fullScreen();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await expect(menubar(page)).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(menubar(page)).toBeVisible();
  });

  test("View's toggles are checked when on, and kept for the person", async ({ page }) => {
    const id = await make("view toggles", lines("Viewed."));
    await openDocument(page, id);
    const ruler = page.getByRole("group", { name: "Ruler" });

    await trigger(page, "View").click();
    await expect(item(page, "Show ruler")).toHaveAttribute("aria-checked", "true");
    await expect(item(page, "Show word count")).toHaveAttribute("aria-checked", "false");
    await item(page, "Show ruler").click();
    await expect(ruler).toHaveCount(0);
    await page.reload();
    await expectHydrated(trigger(page, "View"));
    // View's toggles work once the document can be edited.
    await expectLeaseSettled(page);
    await expect(ruler).toHaveCount(0);
    await trigger(page, "View").click();
    await expect(item(page, "Show ruler")).toHaveAttribute("aria-checked", "false");
    await item(page, "Show ruler").click();
    await expect(ruler).toBeVisible();
  });

  test("an item that can't run now is dimmed but still reached, and does nothing", async ({
    page,
  }) => {
    const id = await make("disabled", lines("Nothing to undo."));
    await openDocument(page, id);
    await block(page, "Nothing to undo.").click();

    await page.keyboard.press(MAC ? "Control+Alt+e" : "Alt+e");
    await expect(focused(page)).toHaveAccessibleName("Undo");
    await expect(focused(page)).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Enter");
    await expect(openMenu(page, "Edit")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("axe finds no violations with each menu open", async ({ page }) => {
    const id = await make("axe", lines("Checked by axe."));
    await openDocument(page, id);
    for (const menu of MENUS) {
      await trigger(page, menu.label).click();
      await expect(openMenu(page, menu.label)).toBeVisible();
      await expectAccessible(page);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
    }
    // And a submenu, menu search and the shortcut list.
    await trigger(page, "Format").click();
    await item(page, "Text").hover();
    await expect(openMenu(page, "Text")).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await block(page, "Checked by axe.").click();
    await page.keyboard.press("Alt+Slash");
    await expect(page.getByRole("dialog", { name: "Search the menus" })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+Slash");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await expectAccessible(page);
  });
});
