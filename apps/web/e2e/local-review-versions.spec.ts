import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, addRecords, AUTH_STATE, deleteReviewTables, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Review tables, versions and export (phase 5, slice 3), on local mode's seeded firm. Dana answers a question,
 * then rewords it: the new version takes the column with no answers, each document shows its earlier answer, and
 * the earlier wording is kept in the question's history. She exports the table as CSV and Excel. Priya, outside
 * the matter's wall, gets nothing of it.
 */

const PREFIX = "RV spec:";
const TABLE = `${PREFIX} versions`;
const DOC = `${PREFIX} purchase agreement.pdf`;
const FIRST = "What law governs?";
const SECOND = "Which state's law governs the agreement?";
const PAGE = "This Agreement is governed by the laws of Delaware.";
const SHOTS = process.env.SPECTOR_E2E_SHOTS;

const cellButton = (page: Page, question: string) => page.getByRole("button", { name: `${question}, ${DOC}: `, exact: false });

test.describe.configure({ mode: "serial" });

let tableUrl = "";

test.describe("versions and export, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test.beforeAll(async () => {
    await deleteReviewTables(PREFIX);
    await addRecords(ACQUISITION.number, [DOC], PAGE);
  });

  test("a reworded question keeps its earlier version and answers", async ({ page }) => {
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
    tableUrl = new URL(page.url()).pathname;

    await page.getByRole("button", { name: "Add question" }).click();
    const ask = page.getByRole("dialog", { name: "Add a question" });
    await ask.getByRole("textbox", { name: "Question" }).fill(FIRST);
    await ask.getByRole("button", { name: "Add question" }).click();
    await expect(ask).toBeHidden();
    await page.getByRole("button", { name: "Add documents" }).click();
    const add = page.getByRole("dialog", { name: "Add documents" });
    await add.getByRole("checkbox", { name: DOC }).click();
    await add.getByRole("button", { name: "Add document" }).click();
    await expect(add).toBeHidden();

    await cellButton(page, FIRST).click();
    await page.getByRole("textbox", { name: `${FIRST}, ${DOC}` }).fill("Delaware");
    await page.keyboard.press("Enter");
    await expect(cellButton(page, FIRST)).toContainText("Delaware");

    // Reword the question.
    await page.getByRole("button", { name: `Actions for the question: ${FIRST}` }).click();
    await page.getByRole("menuitem", { name: "Edit question…" }).click();
    const edit = page.getByRole("dialog", { name: "Edit question" });
    await expect(edit.getByText(/kept under its earlier version/)).toBeVisible();
    await expect(edit.getByRole("button", { name: "Save new version" })).toBeDisabled();
    await expectAccessible(page);
    await edit.getByRole("textbox", { name: "Question" }).fill(SECOND);
    await edit.getByRole("button", { name: "Save new version" }).click();
    await expect(edit).toBeHidden();

    // The new version has the column, with no answer of its own; the earlier answer shows as earlier.
    await expect(page.getByRole("columnheader", { name: new RegExp(`${SECOND}.*Version 2`) })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: FIRST })).toHaveCount(0);
    await expect(cellButton(page, SECOND)).toContainText("Add answer");
    await expect(cellButton(page, SECOND)).toContainText("Version 1 answer: Delaware (Dana Okafor)");
    await expect(page.getByText(/0 answered/)).toBeVisible();
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-versions-new-version.png`, fullPage: true });

    // Its history keeps the earlier wording and how many answers it holds.
    await page.getByRole("button", { name: `Actions for the question: ${SECOND}` }).click();
    await page.getByRole("menuitem", { name: "Earlier versions…" }).click();
    const history = page.getByRole("dialog", { name: "Earlier versions" });
    await expect(history.getByText(FIRST)).toBeVisible();
    await expect(history.getByText(/1 answer kept/)).toBeVisible();
    await expect(history.getByText("Delaware", { exact: true })).toBeVisible();
    await expect(history.getByText(/Answered by Dana Okafor, .* · Not reviewed/)).toBeVisible();
    await expect(history.getByText(/Version 2 \(asked now\)/)).toBeVisible();
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-versions-history.png`, fullPage: true });
    await page.keyboard.press("Escape");
    await expect(history).toBeHidden();

    // Opening the cell starts with the earlier answer; leaving it untouched saves nothing, Enter confirms it.
    await cellButton(page, SECOND).click();
    const editor = page.getByRole("textbox", { name: `${SECOND}, ${DOC}` });
    await expect(editor).toHaveValue("Delaware");
    await page.keyboard.press("Tab");
    await expect(cellButton(page, SECOND)).toContainText("Add answer");
    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(cellButton(page, SECOND)).toContainText("Add answer");
    await cellButton(page, SECOND).click();
    await expect(page.getByRole("textbox", { name: `${SECOND}, ${DOC}` })).toHaveValue("Delaware");
    await page.keyboard.press("Enter");
    await expect(cellButton(page, SECOND)).toContainText("Answered by Dana Okafor");
    await expect(cellButton(page, SECOND)).not.toContainText("Version 1 answer");
  });

  test("the table exports as CSV and Excel", async ({ page }) => {
    expect(tableUrl).not.toBe("");
    await page.goto(tableUrl);
    await expectHydrated(page.getByRole("button", { name: "Export" }));
    await page.getByRole("button", { name: "Export" }).click();
    const downloading = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "CSV (.csv)" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^RV spec versions – review table – \d{4}-\d{2}-\d{2}\.csv$/);

    const csv = await page.request.get(`/api${tableUrl}/export?format=csv`);
    expect(csv.status()).toBe(200);
    const lines = (await csv.text()).replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines[0]).toBe(`"Document","Document status","${SECOND} (version 2)","${SECOND} (version 2): answered by","${SECOND} (version 2): review","${SECOND} (version 2): source"`);
    expect(lines[1]).toMatch(new RegExp(`^"${DOC.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}","","Delaware","Dana Okafor, [^"]+","Not reviewed",""$`));

    const xlsx = await page.request.get(`/api${tableUrl}/export?format=xlsx`);
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()["content-type"]).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  });
});

test.describe("as Priya, outside the wall", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("the export has nothing of the walled table", async ({ page }) => {
    expect(tableUrl).not.toBe("");
    for (const format of ["csv", "xlsx"]) {
      const res = await page.request.get(`/api${tableUrl}/export?format=${format}`);
      expect(res.status()).toBe(404);
      expect(await res.text()).not.toContain("Delaware");
    }
  });

  test.afterAll(async () => {
    await deleteReviewTables(PREFIX);
  });
});
