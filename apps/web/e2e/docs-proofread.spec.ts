import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, expectHydrated, expectLeaseSettled, shot, type TestDocContent } from "./docs-support";

/*
 * Proofread (Slice 8, Task 43): from Tools > Spelling and grammar, or asked for in the panel, Spector lists each slip
 * with what it should be. Dana fixes them one at a time or together, looks at the ones that could change the meaning by
 * themselves, and undoes one. The slips are a recording's (packages/evals/fixtures/features/docs-proofread.json).
 */

const PREFIX = "Proofread spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const LETTER: TestDocContent = {
  type: "doc",
  content: [
    p("We will send you a invoice each month, and you agree to pay it within 30 days of reciept."),
    p("The firm represents you in the the lease dispute."),
    ...Array.from({ length: 30 }, (_, i) => p(`Schedule line ${i + 1}.`)),
    p("Either you nor the firm may assign this letter."),
    p("We write for Belhaven in this matter."),
  ],
};

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const saved = async (id: string) => JSON.stringify(await documentContent(id));

async function openLetter(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: LETTER });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectLeaseSettled(page);
  return id;
}

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

test.describe("Proofreading a document", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });

  test("lists the slips, fixes the plain ones together and the others one by one, and undo brings them back", async ({ page }) => {
    const id = await openLetter(page, "together");
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await tools.click();
    await page.getByRole("menuitem", { name: "Spelling and grammar" }).click();
    await page.getByRole("menuitem", { name: "Proofread with AI" }).click();
    await expect(panel(page)).toContainText("5 slips found.");
    await expect(body(page)).toContainText("a invoice");
    await expectAccessible(page);
    await shot(page, "docs-proofread");

    const first = panel(page).getByRole("region", { name: "Look at these first" });
    await expect(first).toContainText("This could change what it says.");
    await expect(first).toContainText("This may be a name or a defined term.");
    await panel(page).getByRole("button", { name: "Fix all 3" }).press("Enter");
    await expect(body(page)).toContainText("We will send you an invoice each month, and you agree to pay it within 30 days of receipt.");
    await expect(body(page)).toContainText("represents you in the lease dispute.");
    await expect(body(page)).toContainText("Either you nor the firm");
    // The keyboard goes on to the first that's left.
    await expect(first.getByRole("button", { name: "Fix “Either”" })).toBeFocused();

    // Shown where it is, near the end of the document.
    await first.getByRole("button", { name: "Go to “Either”" }).click();
    await expect(body(page).getByText("Either you nor")).toBeInViewport();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("Either");
    await first.getByRole("button", { name: "Fix “Either”" }).click();
    await expect(body(page)).toContainText("Neither you nor the firm may assign this letter.");
    await first.getByRole("button", { name: "Leave “Belhaven”" }).click();
    await expect(first).toContainText("Left as it is");
    await expect(panel(page)).toContainText("4 fixed.");
    await expect.poll(() => saved(id)).toContain("Neither you nor");
    expect(await saved(id)).toContain("Belhaven");

    await body(page).press("ControlOrMeta+z");
    await body(page).press("ControlOrMeta+z");
    await expect(body(page)).toContainText("of reciept");
    await expect(panel(page).getByRole("button", { name: "Fix all 3" })).toBeEnabled();
  });

  test("asked for in one's own words while suggesting, a fix goes in as a suggestion", async ({ page }) => {
    await openLetter(page, "suggesting");
    await page.getByRole("button", { name: /^Mode:/ }).click();
    await page.getByRole("menuitemradio", { name: /^Suggesting/ }).click();
    await page.keyboard.press("ControlOrMeta+j");
    const question = page.getByRole("textbox", { name: "Ask Spector about this document" });
    await question.fill("Can you fix the typos?");
    await question.press("Enter");
    await panel(page).getByRole("button", { name: "Fix “reciept.”" }).or(panel(page).getByRole("button", { name: "Fix “reciept”" })).click();
    await expect(body(page).locator("del")).toContainText("reciept");
    await expect(body(page).locator("ins")).toContainText("receipt");
    await expect(panel(page)).toContainText("1 fixed.");
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the list covers the page, a fix is made from it, and it gives way to the place in the text", async ({ page }) => {
    await openLetter(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Proofread with AI" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await expect(over).toContainText("5 slips found.");
    await expectAccessible(page);
    await shot(page, "docs-proofread-phone");
    await over.getByRole("button", { name: "Fix “the the”" }).tap();
    await expect(over).toContainText("1 fixed.");
    await over.getByRole("button", { name: "Go to “Either”" }).tap();
    await expect(over).toBeHidden();
    await expect(body(page).getByText("Either you nor")).toBeInViewport();
    await expect(body(page)).toContainText("represents you in the lease dispute.");
  });
});
