import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  memberId,
  type TestDocContent,
} from "./docs-support";

/*
 * The phone layout (Slice 4, Task 23): on a phone a document is read, commented on, and its suggestions accepted or
 * rejected, and its words changed, as Google Docs' phone view allows. The menus and the toolbar give way to the title
 * bar's Mode and More; Add comment sits at the foot of the screen; the text runs the screen's width; and a paste keeps
 * only its text. Every document a test makes is deleted for good afterwards.
 */

const PREFIX = "Phone spec:";
const PARAS = ["The Tenant shall pay rent monthly.", "The Landlord shall repair the roof."];

const text = (value: string, marks?: TestDocContent["marks"]): TestDocContent => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const doc = (...paragraphs: (string | TestDocContent[])[]): TestDocContent => ({
  type: "doc",
  content: paragraphs.map((p) => ({ type: "paragraph", content: typeof p === "string" ? [text(p)] : p })),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const more = (page: Page) => page.getByRole("button", { name: "More", exact: true });
const modeButton = (page: Page) => page.getByRole("button", { name: /^Mode: / });
const addComment = (page: Page) => page.getByRole("button", { name: "Add comment" });
const panel = (page: Page) => page.getByRole("dialog", { name: "Comments" });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(more(page));
  await expectLeaseSettled(page);
}

/** Selects `quote` in the text, as a long press would. */
async function selectText(page: Page, quote: string) {
  await body(page).evaluate((root, q) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(q) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + q.length);
      (root as HTMLElement).focus();
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    throw new Error(`"${q}" isn't in the text`);
  }, quote);
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
});

test.describe("on a phone", () => {
  test("the text runs the screen's width, and the title bar keeps Mode, comments and More in place of the menus", async ({
    page,
  }) => {
    const id = await createTestDocument({ title: `${PREFIX} layout`, matterNumber: CONTRACT.number, content: doc(...PARAS) });
    await openDocument(page, id);
    await expect(page.getByRole("menubar", { name: "Menus" })).toBeHidden();
    await expect(page.getByRole("toolbar").first()).toBeHidden();
    await expect(page.getByRole("button", { name: "Star" })).toBeHidden();
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Editing");
    await expect(page.getByRole("button", { name: /^Open comment history/ })).toBeVisible();
    await expect(addComment(page)).toBeVisible();
    await expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expectAccessible(page);

    await more(page).click();
    for (const item of ["Undo", "Redo", "Add comment", "Review suggested edits", "Find in document", "Word count", "Share", "Download as Word", "Download as PDF", "Version history"])
      await expect(page.getByRole("menuitem", { name: item })).toBeVisible();
    await page.getByRole("menuitem", { name: "Word count" }).click();
    const count = page.getByRole("dialog", { name: "Word count" });
    await expect(count).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(count).toHaveCount(0);

    // What an item opens keeps the keyboard: Find's field, not More.
    await more(page).click();
    await page.getByRole("menuitem", { name: "Find in document" }).click();
    const find = page.getByRole("textbox", { name: "Find" });
    await expect(find).toBeFocused();
    await page.keyboard.type("rent");
    await expect(find).toHaveValue("rent");
  });

  test("typing changes the words, and a paste keeps only its text", async ({ page }) => {
    const id = await createTestDocument({ title: `${PREFIX} typing`, matterNumber: CONTRACT.number, content: doc(...PARAS) });
    await openDocument(page, id);
    await selectText(page, "monthly");
    await page.keyboard.type("weekly");
    await body(page).evaluate((root) => {
      const data = new DataTransfer();
      data.setData("text/html", "<p><strong>in advance</strong></p><table><tr><td>cell</td></tr></table>");
      data.setData("text/plain", " in advance");
      root.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(body(page).locator("p").first()).toHaveText("The Tenant shall pay rent weekly in advance.");
    await expect(body(page).locator("strong, table")).toHaveCount(0);
    await expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved");
    await page.reload();
    await expect(body(page).locator("p").first()).toHaveText("The Tenant shall pay rent weekly in advance.");
  });

  test("Add comment comments on the words selected, and a suggestion is accepted from the comment list", async ({ page }) => {
    const priya = await memberId("priya");
    const id = await createTestDocument({
      title: `${PREFIX} comment`,
      matterNumber: CONTRACT.number,
      content: doc(PARAS[0]!, [
        text("The Landlord shall repair the roof"),
        text(" and gutters", [{ type: "insertion", attrs: { id: "s.mj0aaad.aaaaad", by: priya, name: "Priya Natarajan" } }]),
        text("."),
      ]),
    });
    await openDocument(page, id);
    await selectText(page, "pay rent");
    await addComment(page).click();
    const box = panel(page).getByRole("textbox", { name: "Comment" });
    await expect(box).toBeFocused();
    await box.fill("Which day of the month?");
    await panel(page).getByRole("button", { name: "Comment", exact: true }).click();
    const thread = panel(page).getByRole("article", { name: "Comment by Dana Okafor" });
    await expect(thread).toContainText("Which day of the month?");
    await expect(thread).toContainText("pay rent");
    await expectAccessible(page);

    const suggestion = panel(page).getByRole("article", { name: "Suggestion by Priya Natarajan" });
    await suggestion.getByRole("button", { name: "Accept" }).click();
    await expect(suggestion).toHaveCount(0);
    // The panel covers the screen: closed, the text is the page's again.
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(body(page).locator("p").nth(1)).toHaveText("The Landlord shall repair the roof and gutters.");
    await expect(body(page).locator("ins[data-suggestion]")).toHaveCount(0);
  });

  test("Viewing, from the title bar, can't be edited and has no Add comment", async ({ page }) => {
    const id = await createTestDocument({ title: `${PREFIX} viewing`, matterNumber: CONTRACT.number, content: doc(...PARAS) });
    await openDocument(page, id);
    await modeButton(page).click();
    await page.getByRole("menuitemradio", { name: "Viewing" }).click();
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Viewing");
    await expect(body(page)).toHaveAttribute("aria-readonly", "true");
    await expect(addComment(page)).toHaveCount(0);
  });
});
