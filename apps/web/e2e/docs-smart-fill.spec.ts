import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, expectHydrated, shot, type TestDocContent } from "./docs-support";

/*
 * Smart fill (Slice 8), from the Tools menu and Spector's panel: each blank with what the client's page or a record
 * says, filled together, picked where the records differ, and undone in one step. The seeded firm's own records are
 * read; which record answers which blank is a recording's (packages/evals/fixtures/features/docs-fill.json).
 */

const PREFIX = "Smart fill spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const LETTER: TestDocContent = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "mergeField", attrs: { key: "Client.Name" } }] },
    p("[Client address]"),
    p("Dear [Contact name]:"),
    p("Our time is billed at $____ per hour, and [Amount still owed] is still owed."),
    p("A copy goes to [Opposing counsel]."),
    p("Signature: ____________________"),
  ],
};
const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });
const words = (doc: unknown) => JSON.stringify(doc);

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

async function openLetter(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: LETTER });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  return id;
}

test.describe("Smart fill", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("fills what the records answer, has the person pick where they differ, and leaves the signature", async ({ page }) => {
    const id = await openLetter(page, "fee letter");
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await tools.click();
    await page.getByRole("menuitem", { name: "Fill in the blanks with AI" }).click();
    await expect(panel(page)).toContainText("6 blanks found, and the records have something for 5.");
    await expect(panel(page)).toContainText("One blank is left for whoever signs.");
    await expect(panel(page).getByRole("region", { name: "No clear answer on file" })).toContainText("Opposing counsel");
    await expectAccessible(page);
    await shot(page, "docs-smart-fill");

    await panel(page).getByRole("button", { name: "Fill all 4" }).click();
    for (const filled of ["Bellhaven Marine Supply Inc.", "410 Harbor Road, Portland, ME 04101", "Dear Marcus Hale:", "Our time is billed at $450 per hour, and"]) await expect(body(page)).toContainText(filled);
    await expect(body(page)).toContainText("Signature: ____________________");
    const pick = panel(page).getByRole("region", { name: "Look at these first" });
    await expect(pick).toContainText("There's more than one answer on file. Pick one.");
    await pick.getByRole("button", { name: "Use this: $8,635.00, for Amount still owed" }).click();
    await expect(body(page)).toContainText("and $8,635.00 is still owed.");
    await expect(panel(page)).toContainText("5 filled.");
    await expectAccessible(page);
    await shot(page, "docs-smart-fill-done");
    await expect.poll(async () => words(await documentContent(id))).toContain("$8,635.00 is still owed");

    // Each press is one step: undone, the four are blanks again, and listed to fill.
    await body(page).getByText("A copy goes to").click();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page)).toContainText("[Amount still owed] is still owed.");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page)).toContainText("Dear [Contact name]:");
    await expect(panel(page).getByRole("button", { name: "Fill all 4" })).toBeVisible();

    const [opened] = await Promise.all([page.waitForEvent("popup"), panel(page).getByRole("link", { name: /^Open Engagement letter .*, in a new tab$/ }).first().click()]);
    await expect(opened).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
    await opened.close();
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the list covers the page, and gives way to a blank in the text", async ({ page }) => {
    await openLetter(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Fill in the blanks with AI" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await expect(over).toContainText("6 blanks found");
    await expectAccessible(page);
    await shot(page, "docs-smart-fill-phone");
    await over.getByRole("button", { name: "Fill: Client address" }).tap();
    await over.getByRole("button", { name: "Show in the text: Client address" }).tap();
    await expect(over).toBeHidden();
    await expect(body(page).getByText("410 Harbor Road, Portland, ME 04101")).toBeInViewport();
  });
});
