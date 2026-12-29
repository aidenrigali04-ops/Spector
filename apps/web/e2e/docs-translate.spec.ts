import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, expectHydrated, shot, type TestDocContent } from "./docs-support";

/*
 * Translate document (Slice 8), from the Tools menu and by asking Spector: a new document beside this one, in the
 * language picked, marked as unread with what to check against the original. The words are a recording's
 * (packages/evals/fixtures/features/docs-translate.json), one amount wrong on purpose.
 */

const PREFIX = "Translate spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const LEASE: TestDocContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Rent" }] },
    p("Tenant shall pay Landlord $14,200 each month."),
    p("Landlord may enter the Premises after giving Tenant 24 hours' notice."),
    p("The deposit of $5,000 is due by January 8, 2027."),
  ],
};
const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Translate document" });
const band = (page: Page) => page.getByRole("region", { name: "Spector's draft" });

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

async function openLease(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: LEASE });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  return id;
}

test.describe("Translate document", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("makes a Spanish document beside this one, marked as unread, and leaves this one alone", async ({ page }) => {
    const id = await openLease(page, "dock lease");
    const before = JSON.stringify(await documentContent(id));
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await tools.click();
    await page.getByRole("menuitem", { name: "Translate document" }).click();
    await expect(dialog(page).getByLabel("Name of the new document")).toHaveValue(`${PREFIX} dock lease (Spanish)`);
    await expect(dialog(page)).toContainText("Have someone who knows both languages read it");
    await expectAccessible(page);
    await shot(page, "docs-translate");

    await dialog(page).getByRole("button", { name: "Translate", exact: true }).click();
    await expect(page).not.toHaveURL(new RegExp(id));
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}/);
    await expect(body(page)).toContainText("El Arrendatario pagará al Arrendador $14,200 cada mes.");
    await expect(body(page)).toHaveAttribute("lang", "es");
    await expect(band(page)).toContainText("Spector translated 4 paragraphs here that nobody has read yet. One has something to check.");
    await body(page).getByText("El depósito de $500").click();
    await expect(band(page)).toContainText("against the original. Spector translated this, and the two don't match there.");
    await expectAccessible(page);
    await shot(page, "docs-translate-made");
    expect(JSON.stringify(await documentContent(id))).toBe(before);
  });

  test("asked of Spector in their own words, it opens with the language they named", async ({ page }) => {
    await openLease(page, "asked");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    const ask = page.getByRole("textbox", { name: "Ask Spector about this document" });
    await expect(ask).toBeFocused();
    await ask.fill("Translate this into Vietnamese for the client");
    await ask.press("Enter");
    await expect(dialog(page).getByLabel("Name of the new document")).toHaveValue(`${PREFIX} asked (Vietnamese)`);
    await expect(dialog(page)).toContainText("download it as Word");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toBeHidden();
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("it's in the More menu, and fits", async ({ page }) => {
    await openLease(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Translate document" }).tap();
    await expect(dialog(page).getByRole("button", { name: "Translate", exact: true })).toBeInViewport();
    await expectAccessible(page);
    await shot(page, "docs-translate-phone");
  });
});
