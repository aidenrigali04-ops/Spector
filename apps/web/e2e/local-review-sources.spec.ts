import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, addRecords, AUTH_STATE, deleteReviewTables, expectAccessible, expectHydrated, rewritePage } from "./docs-support";

/*
 * Review tables, sources and review (phase 5, slice 2), on local mode's seeded firm. Dana links a cell's answer to a
 * passage of its record, opens the link and finds the passage marked, reviews the cell, and excludes the document
 * with a reason and brings it back. When the record's page is read again with other words, the source shows as
 * changed.
 */

const PREFIX = "RS spec:";
const TABLE = `${PREFIX} sources`;
const DOC = `${PREFIX} purchase agreement.pdf`;
const QUESTION = "Who are the parties?";
const PASSAGE = "Ridgeway Holdings LLC and Bluefin Corp";
const PAGE = `The parties are ${PASSAGE}, and the closing is in March.`;

const cellButton = (page: Page) => page.getByRole("button", { name: new RegExp(`^Who are the parties\\?, ${DOC}: `) });
const cellActions = (page: Page) => page.getByRole("button", { name: `Actions for ${QUESTION}, ${DOC}` });

async function makeTable(page: Page) {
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
  await add.getByRole("checkbox", { name: DOC }).click();
  await add.getByRole("button", { name: "Add document" }).click();
  await expect(add).toBeHidden();

  await cellButton(page).click();
  await page.getByRole("textbox", { name: `${QUESTION}, ${DOC}` }).fill(PASSAGE);
  await page.keyboard.press("Enter");
  await expect(cellButton(page)).toContainText(PASSAGE);
}

test.describe.configure({ mode: "serial" });

const SHOTS = process.env.SPECTOR_E2E_SHOTS;

test.describe("sources and review, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });
  let tableUrl = "";

  test.beforeAll(async () => {
    await deleteReviewTables(PREFIX);
    await addRecords(ACQUISITION.number, [DOC], PAGE);
  });
  test.afterAll(async () => {
    await deleteReviewTables(PREFIX);
  });

  test("a linked cell opens its passage, and reviewing and excluding are kept", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await makeTable(page);
    tableUrl = new URL(page.url()).pathname;

    // Link the passage: select it on the page's text, with the keyboard.
    await cellActions(page).click();
    await page.getByRole("menuitem", { name: "Link a source…" }).click();
    const picker = page.getByRole("dialog", { name: "Link a source" });
    const text = picker.getByRole("textbox", { name: "Passage" });
    await expect(text).toHaveValue(new RegExp(PASSAGE));
    await expectAccessible(page);
    const pageText = await text.inputValue();
    const start = pageText.indexOf(PASSAGE);
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a!, b!), [start, start + PASSAGE.length - 1]);
    await page.keyboard.press("Shift+ArrowRight");
    await expect(picker.getByText(`Selected: “${PASSAGE}”`)).toBeVisible();
    await picker.getByRole("button", { name: "Link passage" }).click();
    await expect(picker).toBeHidden();
    const source = page.getByRole("link", { name: "Source p. 1" });
    await expect(source).toBeVisible();

    // Review it.
    await cellActions(page).click();
    await page.getByRole("menuitem", { name: "Mark reviewed" }).click();
    await expect(page.getByText("Reviewed", { exact: true })).toBeVisible();

    // Exclude the document with a reason; it survives a reload; bring it back.
    await page.getByRole("button", { name: `Actions for ${DOC}` }).click();
    await page.getByRole("menuitem", { name: "Exclude from review…" }).click();
    const exclude = page.getByRole("dialog", { name: "Exclude from review" });
    await exclude.getByRole("textbox", { name: "Reason" }).fill("A draft, not the signed copy");
    await exclude.getByRole("button", { name: "Exclude" }).click();
    await expect(exclude).toBeHidden();
    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(page.getByText("A draft, not the signed copy")).toBeVisible();
    await expect(page.getByText("Excluded", { exact: true })).toBeVisible();
    await expect(page.getByText("Reviewed", { exact: true })).toBeVisible();
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-sources-excluded.png`, fullPage: true });
    await page.getByRole("button", { name: `Actions for ${DOC}` }).click();
    await page.getByRole("menuitem", { name: "Bring back into review" }).click();
    await expect(page.getByText("A draft, not the signed copy")).toBeHidden();

    // The link opens the record on its page, with the passage marked.
    await page.getByRole("link", { name: "Source p. 1" }).click();
    await expect(page).toHaveURL(new RegExp(`/records/[0-9a-f-]{36}\\?p=1&s=${start}-${start + PASSAGE.length}&r=1#passage$`));
    await expect(page.locator("mark#passage")).toHaveText(PASSAGE);
  });

  test("a changed source shows as changed", async ({ page }) => {
    expect(tableUrl).not.toBe("");
    await page.goto(tableUrl);
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(page.getByText("Source changed")).toHaveCount(0);
    await rewritePage(DOC, "This page was read again and now says something else entirely.");
    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(page.getByText("Source changed")).toBeVisible();
    // The review was of the earlier passage: it no longer reads as reviewed.
    await expect(page.getByText("Review again", { exact: true })).toBeVisible();
    await expect(page.getByText("Reviewed", { exact: true })).toHaveCount(0);
    // Reviewing it again starts with its source, and the menu says so.
    await cellActions(page).click();
    await expect(page.getByRole("menuitem", { name: /^Link the source again…/ })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Mark reviewed" })).toHaveCount(0);
    // The link names no later reading, so the viewer marks nothing.
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Source p. 1" }).click();
    await expect(page.getByRole("heading", { name: "Page 1 of 1" })).toBeVisible();
    await expect(page.locator("mark#passage")).toHaveCount(0);
    await page.goBack();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-sources-changed.png`, fullPage: true });
    await expectAccessible(page);
  });
});
