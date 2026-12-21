import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  createTestDocument,
  deleteDocumentsTitledLike,
  deleteFirmWords,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  firmWords,
  type TestDocContent,
} from "./docs-support";

/*
 * Spelling (Task 18): misspellings underlined in red as you type, never the legal words; a misspelling's
 * menu with suggestions (one undo puts the word back), Ignore (this document, after a reload too) and Add to
 * the firm's dictionary (then no one in the firm sees it underlined, in any document); Tools > Spelling and
 * grammar > Spell check (⌘⌥X) by keyboard; and Show spelling suggestions off and on. Every document a test
 * changes is made for it, and every word it adds is taken out again.
 */

const PREFIX = "Spelling spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
/** A surname no dictionary has, made for this run so two runs never share it. */
const FIRM_WORD = `Varnholt${"abcdefghij"[Date.now() % 10]}${"klmnopqrst"[Math.floor(Date.now() / 10) % 10]}`;

const text = (value: string) => ({ type: "text", text: value });
const para = (value: string): TestDocContent => ({ type: "paragraph", content: [text(value)] });
const doc = (...paragraphs: string[]): TestDocContent => ({
  type: "doc",
  content: paragraphs.map(para),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const misspelled = (page: Page) => body(page).locator("[data-spell]");
const misspelling = (page: Page, word: string) =>
  misspelled(page).filter({ hasText: new RegExp(`^${word}$`) });
const trigger = (page: Page, name: string) =>
  page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name, exact: true });
/** An item in whatever menu is open: a command, a toggle or a submenu. */
const item = (page: Page, name: string) => {
  const menus = page.getByRole("menu");
  return menus
    .getByRole("menuitem", { name, exact: true })
    .or(menus.getByRole("menuitemcheckbox", { name, exact: true }))
    .first();
};
/** Tools > Spelling and grammar > `name`. */
async function spellingMenu(page: Page, name: string) {
  await trigger(page, "Tools").click();
  await item(page, "Spelling and grammar").click();
  await item(page, name).click();
}

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

/** The first check loads the dictionary in a worker: a few seconds on a cold server. */
const SPELLING = { timeout: 30_000 };

test.use({ storageState: AUTH_STATE.dana });

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
  await deleteFirmWords([FIRM_WORD]);
});

test.describe("spelling", () => {
  test("underlines a misspelling, never a legal word, and a suggestion goes back with one undo", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} suggestion`,
      content: doc(
        "The Licensor shall indemnfy the Licensee.",
        "The champerty claim fails under Twombly; see 12 F. Supp. 2d 345 and the LLC's res judicata defense.",
      ),
    });
    await openDocument(page, id);
    await expect(misspelling(page, "indemnfy")).toBeVisible(SPELLING);
    // Latin, terms of art, case names, a citation and an acronym: none underlined.
    await expect(misspelled(page)).toHaveCount(1);
    const line = await misspelling(page, "indemnfy").evaluate(
      (el) => getComputedStyle(el).textDecorationStyle,
    );
    expect(line).toBe("wavy");

    await misspelling(page, "indemnfy").click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "Ignore" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "indemnify", exact: true })).toBeVisible();
    await expectAccessible(page);
    await menu.getByRole("menuitem", { name: "indemnify", exact: true }).click();
    await expect(menu).toBeHidden();
    await expect(body(page)).toContainText("The Licensor shall indemnify the Licensee.");
    await expect(misspelled(page)).toHaveCount(0);
    // The text has the keyboard back, and one undo puts the word back.
    await expect(body(page)).toBeFocused();
    await page.keyboard.press(`${MOD}+z`);
    await expect(body(page)).toContainText("The Licensor shall indemnfy the Licensee.");
    await expect(misspelling(page, "indemnfy")).toBeVisible(SPELLING);
  });

  test("underlines a word once it's typed, and Ignore leaves it in this document, after a reload too", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} ignore`,
      content: doc("Our client signed."),
    });
    await openDocument(page, id);
    await body(page).getByText("Our client signed.").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Brightwatr");
    // Not while the word is being typed…
    await page.waitForTimeout(800);
    await expect(misspelled(page)).toHaveCount(0);
    // …but once a space ends it.
    await page.keyboard.type(" agreed.");
    await expect(misspelling(page, "Brightwatr")).toBeVisible(SPELLING);

    await misspelling(page, "Brightwatr").click();
    await page.getByRole("menuitem", { name: "Ignore" }).click();
    await expect(misspelled(page)).toHaveCount(0);
    await expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);
    await page.reload();
    await openDocument(page, id);
    await expect(body(page)).toContainText("Brightwatr agreed.");
    await page.waitForTimeout(1_500);
    await expect(misspelled(page)).toHaveCount(0);
  });

  test("a word added to the firm's dictionary isn't underlined for anyone, in any document", async ({
    page,
    browser,
  }) => {
    await deleteFirmWords([FIRM_WORD]);
    const mine = await createTestDocument({
      title: `${PREFIX} firm word`,
      content: doc(`We met ${FIRM_WORD} on Monday.`),
    });
    const sams = await createTestDocument({
      title: `${PREFIX} Sam's notes`,
      owner: "sam",
      content: doc(`Call ${FIRM_WORD} abuot the lease.`),
    });
    await openDocument(page, mine);
    await expect(misspelling(page, FIRM_WORD)).toBeVisible(SPELLING);
    await misspelling(page, FIRM_WORD).click();
    await page.getByRole("menuitem", { name: "Add to the firm's dictionary" }).click();
    await expect(page.getByText(`"${FIRM_WORD}" added to the firm's dictionary`)).toBeVisible();
    await expect(misspelled(page)).toHaveCount(0);
    expect(await firmWords()).toContain(FIRM_WORD);

    // Priya, opening Sam's document: the firm's word is right, the typo isn't.
    const priyas = await browser.newContext({ storageState: AUTH_STATE.priya });
    const priya = await priyas.newPage();
    await openDocument(priya, sams);
    await expect(misspelling(priya, "abuot")).toBeVisible(SPELLING);
    await expect(misspelled(priya)).toHaveCount(1);

    // Tools > Spelling and grammar > Firm dictionary lists it; Priya, a paralegal, can't remove it.
    await spellingMenu(priya, "Firm dictionary");
    const dictionary = priya.getByRole("dialog", { name: "Firm dictionary" });
    await expect(dictionary.getByRole("list", { name: "The firm's words" })).toContainText(
      FIRM_WORD,
    );
    await expect(dictionary.getByRole("button", { name: `Remove ${FIRM_WORD}` })).toHaveCount(0);
    await expectAccessible(priya);
    await priyas.close();

    // Dana, the owner, removes it: it's underlined again.
    await spellingMenu(page, "Firm dictionary");
    await page
      .getByRole("dialog", { name: "Firm dictionary" })
      .getByRole("button", { name: `Remove ${FIRM_WORD}` })
      .click();
    await expect(page.getByText(`"${FIRM_WORD}" removed from the firm's dictionary`)).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(misspelling(page, FIRM_WORD)).toBeVisible(SPELLING);
    expect(await firmWords()).not.toContain(FIRM_WORD);
  });

  test("Spell check steps through the misspellings by keyboard", async ({ page }) => {
    const id = await createTestDocument({
      title: `${PREFIX} spell check`,
      content: doc("We recieve the notice.", "The jurisdicton clause stands."),
    });
    await openDocument(page, id);
    await expect(misspelled(page)).toHaveCount(2, SPELLING);
    // The check starts at the caret: put it at the start (Home scrolls the page on a Mac and leaves the caret).
    await body(page)
      .getByText("We recieve the notice.")
      .click({ position: { x: 1, y: 4 } });
    await page.keyboard.press(`${MOD}+ArrowUp`);
    await page.keyboard.press(`${MOD}+Alt+KeyX`);
    const dialog = page.getByRole("dialog", { name: "Spell check" });
    await expect(dialog).toContainText("recieve");
    await expect(dialog).toContainText("1 of 2");
    await expect(dialog.getByRole("radio", { name: "receive" })).toBeChecked();
    await expect(body(page).locator("[data-spell-current]")).toHaveText("recieve");
    await expectAccessible(page);
    // The keyboard starts on Change.
    await expect(dialog.getByRole("button", { name: "Change" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toContainText("jurisdicton");
    await expect(dialog.getByRole("radio", { name: "jurisdiction" })).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(dialog).toContainText("That was the last misspelling.");
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(body(page)).toContainText("We receive the notice.");
    await expect(body(page)).toContainText("The jurisdiction clause stands.");
    await expect(misspelled(page)).toHaveCount(0);
    await expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);
    expect(JSON.stringify(await documentContent(id))).toContain("We receive the notice.");
  });

  test("Show spelling suggestions turns the underlines off and on", async ({ page }) => {
    const id = await createTestDocument({
      title: `${PREFIX} show`,
      content: doc("A defualt notice."),
    });
    await openDocument(page, id);
    await expect(misspelling(page, "defualt")).toBeVisible(SPELLING);
    const toggle = () => spellingMenu(page, "Show spelling suggestions");
    await toggle();
    await expect(misspelled(page)).toHaveCount(0);
    // The person's setting: off after a reload too.
    await page.reload();
    await openDocument(page, id);
    await page.waitForTimeout(1_500);
    await expect(misspelled(page)).toHaveCount(0);
    await toggle();
    await expect(misspelling(page, "defualt")).toBeVisible(SPELLING);
  });
});
