import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, expectAccessible, expectHydrated, shot, type TestDocContent } from "./docs-support";

/*
 * A document checked against the firm's records (Slice 8, Task 38), from a button in Spector's panel: what differs, with
 * its place in the text and the record it's in, and what's the same behind a line. The seeded firm's own records are
 * read; which values are about the same thing is a recording's (packages/evals/fixtures/features/docs-records.json).
 */

const PREFIX = "Records spec:";
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const RATE = "Our work is billed at $475 per hour, as the engagement letter to Marcus Hale says, and $8,635 is still owed on our November invoice.";
const LETTER: TestDocContent = {
  type: "doc",
  content: [p("Bellhaven Marine Supply LLC asked us where its account stands."), ...Array.from({ length: 40 }, (_, i) => p(`Schedule line ${i + 1}.`)), p(RATE)],
};
const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

async function openLetter(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: LETTER });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  return id;
}

test.describe("A document against the records", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("shows what differs beside the record it's in, and what's the same behind a line", async ({ page }) => {
    const id = await openLetter(page, "account letter");
    await expectHydrated(page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "File", exact: true }));
    await page.keyboard.press("ControlOrMeta+j");
    await panel(page).getByRole("button", { name: "Check the records" }).click();
    await expect(panel(page)).toContainText("Here: “$475 per hour”");
    await expect(panel(page)).toContainText("On file: “$450 per hour”");
    await expect(panel(page)).toContainText("On file: “Bellhaven Marine Supply Inc.”");
    await expect(panel(page).getByText("“$8,635”")).toBeHidden();
    await expectAccessible(page);
    await shot(page, "docs-records");

    await panel(page).getByRole("button", { name: /^Go to Our work is billed/ }).first().click();
    await expect(body(page).getByText(RATE)).toBeInViewport();
    await panel(page).getByText("2 the same").click();
    await expect(panel(page)).toContainText("What is still owed on the invoice: “$8,635”");
    await expectAccessible(page);
    const [opened] = await Promise.all([page.waitForEvent("popup"), panel(page).getByRole("link", { name: /^Open Engagement letter .*, in a new tab$/ }).first().click()]);
    await expect(opened).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
    await opened.close();
    expect(await documentContent(id)).toEqual(LETTER);
  });
});

test.describe("for someone who can't see billing", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("nothing is said of an invoice", async ({ page }) => {
    await openLetter(page, "without billing");
    await expectHydrated(page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "File", exact: true }));
    await page.keyboard.press("ControlOrMeta+j");
    await panel(page).getByRole("button", { name: "Check the records" }).click();
    await expect(panel(page)).toContainText("Here: “$475 per hour”");
    await expect(panel(page).getByText("1 the same")).toBeVisible();
    await expect(panel(page).getByRole("link", { name: /Invoice/ })).toHaveCount(0);
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the check covers the page, and gives way to the place in the text", async ({ page }) => {
    await openLetter(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Ask Spector" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await over.getByRole("button", { name: "Check the records" }).tap();
    await expect(over).toContainText("On file: “$450 per hour”");
    await expectAccessible(page);
    await shot(page, "docs-records-phone");
    await over.getByRole("button", { name: /^Go to Our work is billed/ }).first().tap();
    await expect(over).toBeHidden();
    await expect(body(page).getByText(RATE)).toBeInViewport();
  });
});
