import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, addRecords, AUTH_STATE, deleteReviewTables, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Fill with Spector in a review table, on local mode's seeded firm and from recordings: Dana asks one question of two
 * records, finds a suggestion beside its passage for one and "not found" for the other, accepts it, clears it, asks again
 * and accepts it changed. Then she asks a second question of one document from its own menu, and of the rest with the
 * table's button. A suggestion is never counted as an answer.
 */

const PREFIX = "RF spec:";
const TABLE = `${PREFIX} fill`;
const [WITH, WITHOUT] = [`${PREFIX} supply agreement.pdf`, `${PREFIX} cover letter.pdf`];
const QUESTION = "What is the governing law?";
const NOTICE = "What is the notice period, in days?";
const PASSAGE = "This Agreement is governed by the laws of the State of Delaware";

const cell = (page: Page, document: string) => page.getByRole("button", { name: new RegExp(`^What is the governing law\\?, ${document}: `) });
const suggestion = (page: Page, document: string) => page.getByRole("group", { name: `Spector suggests: ${QUESTION}, ${document}` });
const fillColumn = async (page: Page) => {
  await page.getByRole("button", { name: `Actions for the question: ${QUESTION}` }).click();
  await page.getByRole("menuitem", { name: "Fill with Spector" }).click();
};

test.describe("filling a review table with Spector, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });
  test.beforeAll(async () => {
    await deleteReviewTables(PREFIX);
    await addRecords(ACQUISITION.number, [WITH], `Supply agreement between Ridgeway and Bluefin. ${PASSAGE}, and any claim is heard there. Either party may leave on sixty (60) days' written notice.`, true);
    await addRecords(ACQUISITION.number, [WITHOUT], "Please find the signed copies enclosed.", true);
  });
  test.afterAll(async () => {
    await deleteReviewTables(PREFIX);
  });

  test("suggests an answer beside its passage, for a person to accept", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto("/review-tables");
    const make = page.getByRole("button", { name: "New table" });
    await expectHydrated(make);
    await make.click();
    const dialog = page.getByRole("dialog", { name: "New review table" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: ACQUISITION.label }).click();
    await dialog.getByRole("textbox", { name: "Name" }).fill(TABLE);
    await dialog.getByRole("button", { name: "Make table" }).click();
    await expect(page).toHaveURL(/\/review-tables\/[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Add question" }).click();
    const ask = page.getByRole("dialog", { name: "Add a question" });
    await ask.getByRole("textbox", { name: "Question" }).fill(QUESTION);
    await ask.getByRole("button", { name: "Add question" }).click();
    await expect(ask).toBeHidden();
    await page.getByRole("button", { name: "Add documents" }).click();
    const add = page.getByRole("dialog", { name: "Add documents" });
    for (const name of [WITH, WITHOUT]) await add.getByRole("checkbox", { name }).click();
    await add.getByRole("button", { name: "Add 2 documents" }).click();
    await expect(add).toBeHidden();

    await fillColumn(page);
    await expect(page.getByText("Spector read 2 documents: 1 suggestion to check, 1 not found.")).toBeVisible();
    await expect(suggestion(page, WITH)).toContainText("Delaware");
    await expect(suggestion(page, WITH)).toContainText(PASSAGE);
    await expect(page.getByText("Not found in the one page Spector read.")).toBeVisible();
    await expect(page.getByText("0 answered · 1 suggestion to check")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "review-fill");
    await page.setViewportSize({ width: 390, height: 844 });
    await expectAccessible(page);
    await shot(page, "review-fill-phone");
    await page.setViewportSize({ width: 1400, height: 900 });

    // Another press has nothing left to ask, and a reload keeps what was found.
    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await page.getByRole("button", { name: `Actions for the question: ${QUESTION}` }).click();
    await expect(page.getByRole("menuitem", { name: "Nothing left to fill" })).toBeDisabled();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: `Accept: ${QUESTION}, ${WITH}` }).click();
    await expect(cell(page, WITH)).toContainText("Answered by Dana Okafor");
    await expect(cell(page, WITH)).toContainText("Started as Spector's suggestion");
    await expect(cell(page, WITH)).toBeFocused();
    await expect(page.getByText("1 answered", { exact: false })).toBeVisible();

    // Cleared, it's a cell like any other again: a press leaves it, and it can be asked for on its own.
    await cell(page, WITH).click();
    await page.getByRole("textbox", { name: `${QUESTION}, ${WITH}` }).fill("");
    await page.keyboard.press("Enter");
    await expect(cell(page, WITH)).toContainText("Add answer");
    await fillColumn(page);
    await expect(page.getByText("1 cell was left as it is", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: `Ask Spector again: ${QUESTION}, ${WITH}` }).click();
    await page.getByRole("button", { name: `Change: ${QUESTION}, ${WITH}` }).click();
    const box = page.getByRole("textbox", { name: `${QUESTION}, ${WITH}` });
    await expect(box).toHaveValue("Delaware");
    await box.fill("State of Delaware");
    await page.keyboard.press("Enter");
    await expect(cell(page, WITH)).toContainText("State of Delaware");
    await expect(cell(page, WITH)).toContainText("Started as Spector's suggestion: Delaware");

    // Another question: the document's own menu asks it of one document, and the button of the rest.
    await page.getByRole("button", { name: "Add question" }).click();
    await ask.getByRole("textbox", { name: "Question" }).fill(NOTICE);
    await ask.getByRole("button", { name: "Add question" }).click();
    await expect(ask).toBeHidden();
    await page.getByRole("button", { name: `Actions for ${WITH}` }).click();
    await page.getByRole("menuitem", { name: "Fill with Spector" }).click();
    await expect(page.getByText("Spector read 1 document: 1 suggestion to check.")).toBeVisible();
    await expect(page.getByRole("group", { name: `Spector suggests: ${NOTICE}, ${WITH}` })).toContainText("60");
    await page.getByRole("button", { name: "Fill empty cells" }).click();
    await expect(page.getByText("Spector read 1 document: 1 not found.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Fill empty cells" })).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "review-fill-row");

    // Its source opens on the passage.
    await page.getByRole("link", { name: "Source p. 1" }).first().click();
    await expect(page).toHaveURL(/\/records\/.*p=1/);
    await expect(page.locator("mark").first()).toContainText("governed by the laws");
  });
});
