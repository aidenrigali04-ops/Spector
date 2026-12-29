import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  shot,
  type TestDocContent,
} from "./docs-support";

/*
 * Spector beside a document (Slice 8): Dana opens it with its keys, asks for the summary, follows a point to the text
 * it rests on, and asks again; what was just typed is saved before it's read; and on a phone it covers the page. The
 * answers are recordings (packages/evals/fixtures/features/docs-read.json), so this is the panel and its links, not
 * what a model would say.
 */

const PREFIX = "Assistant spec:";
const t = (text: string): TestDocContent => ({ type: "text", text });
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [t(text)] });
const legal = (...texts: string[]): TestDocContent => ({
  type: "orderedList",
  attrs: { scheme: "legal", start: null, continues: false },
  content: texts.map((text) => ({ type: "listItem", content: [p(text)] })),
});
const EXIT = "Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months' notice.";
const RENT = "Base Rent is $14,800 a month, increasing by three percent on each anniversary.";
const AMENDMENT: TestDocContent = {
  type: "doc",
  content: [
    p("FIRST AMENDMENT TO LEASE"),
    p("This First Amendment to Lease is between Pier Four Holdings and Bellhaven Marine Supply."),
    legal("The Term is extended for five years.", RENT, EXIT),
    // Enough below it that the page has to move.
    ...Array.from({ length: 40 }, (_, i) => p(`Schedule line ${i + 1}.`)),
    p("Except as amended here, the Lease is unchanged and remains in full force."),
  ],
};

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });
const question = (page: Page) => page.getByRole("textbox", { name: "Ask Spector about this document" });
const selection = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

async function openDocument(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: AMENDMENT });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectLeaseSettled(page);
  return id;
}

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

test.describe("Spector beside a document", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("answers from the document, and each point goes to the words it rests on", async ({ page }) => {
    await openDocument(page, "summary");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(question(page)).toBeFocused();
    await expect(page.getByRole("button", { name: "AI: ask Spector about this document" })).toHaveAttribute("aria-pressed", "true");

    await panel(page).getByRole("button", { name: "Summarize this document" }).click();
    await expect(panel(page)).toContainText("This is a first amendment to an office lease");
    await expectAccessible(page);
    await shot(page, "docs-ai-summary");
    // From the end of the document, back to the clause: its number is the one the page draws.
    await body(page).getByText("remains in full force").scrollIntoViewIfNeeded();
    await panel(page).getByRole("button", { name: /^Go to 3\.? Tenant may end the Lease/ }).first().click();
    await expect(body(page).getByText(EXIT)).toBeInViewport();
    expect(await selection(page)).toBe(EXIT);

    await question(page).fill("How does it end?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("on nine months' written notice");
    await expect(panel(page)).toContainText("One point was left out: Spector couldn't show where the document says it.");
    await question(page).fill("Who pays for parking?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("The document doesn't say.");

    // Away with the same keys, and back as it was.
    await page.keyboard.press("ControlOrMeta+j");
    await expect(panel(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    await page.getByRole("button", { name: "AI: ask Spector about this document" }).click();
    await expect(panel(page)).toContainText("The document doesn't say.");
  });

  test("reads what was just typed", async ({ page }) => {
    const id = await openDocument(page, "unsaved");
    await body(page).getByText("FIRST AMENDMENT TO LEASE", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" (DRAFT)");
    await page.keyboard.press("ControlOrMeta+j");
    await question(page).fill("How does it end?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("on nine months' written notice");
    expect(JSON.stringify(await documentContent(id))).toContain("FIRST AMENDMENT TO LEASE (DRAFT)");
  });

  test("is in the Tools menu and the list of shortcuts, and not for a document in the trash", async ({ page }) => {
    await openDocument(page, "menu");
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await tools.click();
    await page.getByRole("menu").getByRole("menuitem", { name: /^Ask Spector/ }).click();
    await expect(question(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+/");
    await page.getByRole("searchbox", { name: "Search shortcuts" }).fill("spector");
    await expect(page.getByRole("dialog").getByText("Ask Spector")).toBeVisible();

    const trashed = await createTestDocument({ title: `${PREFIX} trashed`, matterNumber: CONTRACT.number, content: AMENDMENT, removed: true });
    await page.goto(`/docs/${trashed}`);
    await expect(page.getByRole("region", { name: "In the trash" })).toBeVisible();
    await expect(page.getByRole("button", { name: "AI: ask Spector about this document" })).toHaveCount(0);
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("it covers the page, and gives way to the words a point rests on", async ({ page }) => {
    await openDocument(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Ask Spector" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await expect(over).toBeVisible();
    await over.getByRole("button", { name: "How does it end?" }).tap();
    await expect(over).toContainText("on nine months' written notice");
    await expectAccessible(page);
    await shot(page, "docs-ai-phone");
    await over.getByRole("button", { name: /^Go to 3\.? Tenant may end the Lease/ }).first().tap();
    await expect(over).toBeHidden();
    await expect(body(page).getByText(EXIT)).toBeInViewport();
  });
});
