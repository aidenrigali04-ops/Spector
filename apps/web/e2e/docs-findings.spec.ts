import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, expectHydrated, expectLeaseSettled, shot, type TestDocContent } from "./docs-support";

/*
 * What Spector finds in a document (Slice 8, Task 38), from three buttons in its panel: the defined terms, with what's
 * wrong with them first; the dates, one of them on its way to the calendar; and what changed since an earlier version.
 * What it finds is a recording's (packages/evals/fixtures/features/docs-findings.json). Nothing is changed or saved.
 */

const PREFIX = "Findings spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const DEPOSIT = "Tenant shall pay a deposit of $18,000 no later than April 15, 2031.";
const LEASE: TestDocContent = {
  type: "doc",
  content: [
    p(DEPOSIT),
    p("This lease is between Bellhaven Marine Supply Inc. (the “Tenant”) and Harbor Point LLC (the “Landlord”) for the ground floor of the warehouse (the “Storage Area”)."),
    ...Array.from({ length: 40 }, (_, i) => p(`Schedule line ${i + 1}.`)),
    p("Lessee shall give Landlord notice by October 31, 2035 to extend the term."),
    p("Landlord shall return the deposit within thirty days after the term ends."),
  ],
};

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });

async function openLease(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: LEASE });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  return id;
}

/** The desk's own page, ready to be typed in. */
async function onDesk(page: Page) {
  await expectHydrated(page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "File", exact: true }));
  await expectLeaseSettled(page);
}

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

test.describe("What Spector finds in a document", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("its terms and its dates, each with its place in the text, and a date opens the calendar's own page", async ({ page }) => {
    const id = await openLease(page, "terms and dates");
    await onDesk(page);
    await page.keyboard.press("ControlOrMeta+j");
    await panel(page).getByRole("button", { name: "Defined terms" }).click();
    await expect(panel(page)).toContainText("“Lessee” is used but not defined. It may stand for “Tenant”.");
    await expect(panel(page)).toContainText("“Storage Area” is defined but never used.");
    await expect(panel(page)).toContainText("Used twice");
    await expectAccessible(page);
    await shot(page, "docs-findings-terms");
    await panel(page).getByRole("button", { name: /^Go to Lessee shall give/ }).click();
    await expect(body(page).getByText("Lessee shall give Landlord notice")).toBeInViewport();

    await panel(page).getByRole("button", { name: "Dates", exact: true }).click();
    await expect(panel(page)).toContainText("within thirty days after the term ends: Landlord must return the deposit.");
    await expectAccessible(page);
    await shot(page, "docs-findings-dates");
    const opened = page.waitForEvent("popup");
    await panel(page).getByRole("link", { name: "Add to calendar: by October 31, 2035" }).click();
    const calendar = await opened;
    await expect(calendar.getByLabel("Title")).toHaveValue("Tenant must give Landlord notice to extend the term");
    await calendar.close();
    expect(await documentContent(id)).toEqual(LEASE);
  });

  test("what changed since an earlier version, picked from the list", async ({ page }) => {
    await openLease(page, "changes");
    await onDesk(page);
    await body(page).getByText(DEPOSIT).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" It is held in trust.");
    await expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved", { timeout: 15_000 });
    await page.keyboard.press("ControlOrMeta+j");
    await panel(page).getByRole("button", { name: "What changed" }).press("Enter");
    const versions = page.getByRole("menuitem");
    // The list comes in once the menu is open, so the keyboard isn't on a line of it yet.
    await expect(versions).toHaveCount(1);
    await expect(versions).toBeEnabled();
    await page.keyboard.press("ArrowDown");
    await expect(versions).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("The $18,000 deposit is now to be held in trust.");
    await expect(panel(page).getByRole("button", { name: /^Go to Changed: Tenant shall pay a deposit/ })).toBeVisible();
    await expectAccessible(page);
    await shot(page, "docs-findings-changes");
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the list covers the page and gives way to the place in the text", async ({ page }) => {
    await openLease(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Ask Spector" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await over.getByRole("button", { name: "Defined terms" }).tap();
    await expect(over).toContainText("“Lessee” is used but not defined.");
    await expectAccessible(page);
    await shot(page, "docs-findings-phone");
    await over.getByRole("button", { name: /^Go to Lessee shall give/ }).tap();
    await expect(over).toBeHidden();
    await expect(body(page).getByText("Lessee shall give Landlord notice")).toBeInViewport();
  });
});
