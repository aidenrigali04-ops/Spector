import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, addRecords, AUTH_STATE, deleteReviewTables, expectAccessible, expectHydrated, LEASE, rewritePage, tabTo } from "./docs-support";

/*
 * Review tables, acceptance (phase 5, slice 4): the done-when lists of slices 1 to 3 as one piece of work by three
 * people on local mode's seeded firm, on the walled Ridgeway acquisition review.
 *
 *   Slice 1  four cells are filled by hand and survive a reload            (Dana, two of them by keyboard alone)
 *   Slice 2  a linked cell opens its passage, and a changed source marks it stale       (Dana)
 *   Slice 3  a reworded question keeps its earlier version; the export carries review state and sources;
 *            Priya's export has nothing of the walled table                (Sam, Dana, Priya)
 *
 * Sam, inside the wall, reviews Dana's work. Priya, outside it, finds no table, no page and no file.
 */

const PREFIX = "RA spec:";
const TABLE = `${PREFIX} diligence`;
const A = `${PREFIX} purchase agreement.pdf`;
const B = `${PREFIX} disclosure schedule.pdf`;
const PARTIES = "Who are the parties?";
const CONTROL = "Change of control clause?";
const CONTROL_2 = "Does a change of control need the buyer's consent?";
const PASSAGE = "Ridgeway Holdings LLC and Bluefin Corp";
const PAGE = `The parties are ${PASSAGE}, and the closing is in March.`;
const REASON = "A draft, not the signed schedule";
const OPEN_TABLE = `${PREFIX} lease terms`;
const OPEN_DOC = `${PREFIX} lease.pdf`;
const SHOTS = process.env.SPECTOR_E2E_SHOTS;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cell = (page: Page, question: string, document: string) => page.getByRole("button", { name: new RegExp(`^${esc(question)}, ${esc(document)}: `) });
const cellMenu = (page: Page, question: string, document: string) => page.getByRole("button", { name: `Actions for ${question}, ${document}` });
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Saving" })).toHaveCount(0);
const open = async (page: Page, url: string) => {
  await page.goto(url);
  await expectHydrated(page.getByRole("button", { name: "Add documents" }));
};

test.describe.configure({ mode: "serial" });

let tableUrl = "";
let passageStart = -1;

test.beforeAll(async () => {
  await deleteReviewTables(PREFIX);
  await addRecords(ACQUISITION.number, [A, B], PAGE);
  // A record on a matter with no wall, for Priya's own table.
  await addRecords(LEASE.number, [OPEN_DOC], "The term is five years.");
});
test.afterAll(async () => {
  await deleteReviewTables(PREFIX);
});

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("four cells filled by hand survive a reload, and a linked cell opens its passage", async ({ page }) => {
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

    for (const [question, type] of [
      [PARTIES, null],
      [CONTROL, "Yes or no"],
    ] as const) {
      await page.getByRole("button", { name: "Add question" }).click();
      const ask = page.getByRole("dialog", { name: "Add a question" });
      await ask.getByRole("textbox", { name: "Question" }).fill(question);
      if (type) {
        await ask.getByRole("combobox", { name: "Answer type" }).click();
        await page.getByRole("option", { name: type }).click();
      }
      await ask.getByRole("button", { name: "Add question" }).click();
      await expect(ask).toBeHidden();
    }
    await page.getByRole("button", { name: "Add documents" }).click();
    const add = page.getByRole("dialog", { name: "Add documents" });
    await add.getByRole("checkbox", { name: A }).click();
    await add.getByRole("checkbox", { name: B }).click();
    await add.getByRole("button", { name: "Add 2 documents" }).click();
    await expect(add).toBeHidden();
    const grid = page.getByRole("region", { name: `${TABLE}, scrolls sideways` });
    await expect(grid.getByRole("rowheader")).toHaveCount(2);

    // Two answers with the keyboard alone: Tab to the cell, Enter opens it, Enter saves, and the keyboard is back on the cell.
    await grid.focus();
    for (const [document, text] of [
      [A, PASSAGE],
      [B, "Ridgeway Holdings LLC"],
    ] as const) {
      await tabTo(page, cell(page, PARTIES, document), 20);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("textbox", { name: `${PARTIES}, ${document}` })).toBeFocused();
      await page.keyboard.type(text);
      await page.keyboard.press("Enter");
      await saved(page);
      await expect(cell(page, PARTIES, document)).toBeFocused();
      await expect(cell(page, PARTIES, document)).toContainText(text);
    }
    // Two from a list, by keyboard too: its first letter picks the option.
    await grid.focus();
    for (const [document, value] of [
      [A, "yes"],
      [B, "no"],
    ] as const) {
      await tabTo(page, cell(page, CONTROL, document), 20);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("combobox", { name: `${CONTROL}, ${document}` })).toBeFocused();
      await page.keyboard.press(value === "yes" ? "y" : "n");
      await saved(page);
      await expect(cell(page, CONTROL, document)).toContainText(value === "yes" ? "Yes" : "No");
    }
    await expect(page.getByText("4 answered")).toBeVisible();

    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(cell(page, PARTIES, A)).toContainText(PASSAGE);
    await expect(cell(page, PARTIES, B)).toContainText("Ridgeway Holdings LLC");
    await expect(cell(page, CONTROL, A)).toContainText("Yes");
    await expect(cell(page, CONTROL, B)).toContainText("No");
    await expect(page.getByText("4 answered")).toBeVisible();
    await expectAccessible(page);

    // Link the first answer to its passage, and review it.
    await cellMenu(page, PARTIES, A).click();
    await page.getByRole("menuitem", { name: "Link a source…" }).click();
    const picker = page.getByRole("dialog", { name: "Link a source" });
    const text = picker.getByRole("textbox", { name: "Passage" });
    await expect(text).toHaveValue(new RegExp(PASSAGE));
    passageStart = (await text.inputValue()).indexOf(PASSAGE);
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a!, b!), [passageStart, passageStart + PASSAGE.length - 1]);
    await page.keyboard.press("Shift+ArrowRight");
    await expect(picker.getByText(`Selected: “${PASSAGE}”`)).toBeVisible();
    await expectAccessible(page);
    await picker.getByRole("button", { name: "Link passage" }).click();
    await expect(picker).toBeHidden();
    await cellMenu(page, PARTIES, A).click();
    await page.getByRole("menuitem", { name: "Mark reviewed" }).click();
    await expect(page.getByText("Reviewed", { exact: true })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-acceptance-1-dana.png`, fullPage: true });

    // The link opens the record on its page with the passage marked.
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Source p. 1" }).click();
    await expect(page).toHaveURL(new RegExp(`/records/[0-9a-f-]{36}\\?p=1&s=${passageStart}-${passageStart + PASSAGE.length}&r=1#passage$`));
    await expect(page.locator("mark#passage")).toHaveText(PASSAGE);
    await expectAccessible(page);
  });
});

test.describe("as Sam, inside the wall", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("Sam reads Dana's answers, sends one back, excludes a draft and rewords a question", async ({ page }) => {
    expect(tableUrl).not.toBe("");
    await page.setViewportSize({ width: 1400, height: 900 });
    // Inside the wall the table is in the list (the control for Priya, who must not find it there).
    await page.goto("/review-tables");
    await expectHydrated(page.getByRole("button", { name: "New table" }));
    await page.getByRole("link", { name: TABLE }).click();
    await expect(page).toHaveURL(new RegExp(`${tableUrl}$`));
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(cell(page, PARTIES, A)).toContainText("Answered by Dana Okafor");
    await expect(page.getByText("Reviewed", { exact: true })).toBeVisible();

    // One answer needs another look.
    await cellMenu(page, PARTIES, B).click();
    await page.getByRole("menuitem", { name: "Mark needs review" }).click();
    await expect(page.getByText("Needs review", { exact: true })).toBeVisible();

    // The schedule is a draft: out of the review, with the reason on its row.
    await page.getByRole("button", { name: `Actions for ${B}` }).click();
    await page.getByRole("menuitem", { name: "Exclude from review…" }).click();
    const exclude = page.getByRole("dialog", { name: "Exclude from review" });
    await exclude.getByRole("textbox", { name: "Reason" }).fill(REASON);
    await exclude.getByRole("button", { name: "Exclude" }).click();
    await expect(exclude).toBeHidden();
    await expect(page.getByText(REASON)).toBeVisible();
    // Its cells are read, not edited.
    await expect(cell(page, PARTIES, B)).toHaveCount(0);
    const grid = page.getByRole("region", { name: `${TABLE}, scrolls sideways` });
    await expect(grid.getByRole("rowheader").filter({ hasText: B })).toBeVisible();
    await expect(grid.getByText("Ridgeway Holdings LLC", { exact: true })).toBeVisible();

    // The second question was too loose: a new version takes the column, and the earlier answers are kept.
    await page.getByRole("button", { name: `Actions for the question: ${CONTROL}` }).click();
    await page.getByRole("menuitem", { name: "Edit question…" }).click();
    const edit = page.getByRole("dialog", { name: "Edit question" });
    await edit.getByRole("textbox", { name: "Question" }).fill(CONTROL_2);
    await edit.getByRole("button", { name: "Save new version" }).click();
    await expect(edit).toBeHidden();
    await expect(page.getByRole("columnheader", { name: new RegExp(`${esc(CONTROL_2)}.*Version 2`) })).toBeVisible();
    await expect(cell(page, CONTROL_2, A)).toContainText("Version 1 answer: Yes (Dana Okafor)");
    // The excluded draft's answer stays on the page, and isn't counted.
    await expect(page.getByText("2 documents (1 excluded) · 2 questions · 1 answered")).toBeVisible();
    await page.getByRole("button", { name: `Actions for the question: ${CONTROL_2}` }).click();
    await page.getByRole("menuitem", { name: "Earlier versions…" }).click();
    const history = page.getByRole("dialog", { name: "Earlier versions" });
    await expect(history.getByText(CONTROL, { exact: true })).toBeVisible();
    await expect(history.getByText(/2 answers kept/)).toBeVisible();
    await expect(history.getByText(/Answered by Dana Okafor/)).toHaveCount(2);
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(history).toBeHidden();
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-acceptance-2-sam.png`, fullPage: true });
  });
});

test.describe("as Dana, after the record is read again", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("a changed source marks the cell stale, and the export says all of it", async ({ page }) => {
    expect(tableUrl).not.toBe("");
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, tableUrl);
    // The control: before the page changes, nothing reads as changed.
    await expect(page.getByText("Source changed")).toHaveCount(0);
    await expect(page.getByText("Reviewed", { exact: true })).toBeVisible();
    await rewritePage(A, "This page was read again and now says something else entirely.");
    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Add documents" }));
    await expect(page.getByText("Source changed")).toBeVisible();
    await expect(page.getByText("Review again", { exact: true })).toBeVisible();
    await expect(page.getByText("Reviewed", { exact: true })).toHaveCount(0);
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-acceptance-3-stale.png`, fullPage: true });

    const res = await page.request.get(`/api${tableUrl}/export?format=csv`);
    expect(res.status()).toBe(200);
    const lines = (await res.text()).replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    const q2 = `${CONTROL_2} (version 2)`;
    expect(lines[0]).toBe(`"Document","Document status","${PARTIES}","${PARTIES}: answered by","${PARTIES}: review","${PARTIES}: source","${q2}","${q2}: answered by","${q2}: review","${q2}: source"`);
    // The reviewed answer whose source changed: never "Reviewed" in the file either, and the passage as it was linked.
    expect(lines[1]).toMatch(
      new RegExp(
        `^"${esc(A)}","","${esc(PASSAGE)}","Dana Okafor, [^"]+","Review again: the source no longer reads as it did when reviewed \\(Dana Okafor, [^"]+\\)","Source changed since it was linked\\. As linked: ${esc(A)}, p\\. 1: ""${esc(PASSAGE)}"" http[^"]+/records/[0-9a-f-]{36}\\?p=1&s=${passageStart}-${passageStart + PASSAGE.length}#passage","","Not answered\\. Version 1 answer: Yes \\(Dana Okafor\\)","",""$`,
      ),
    );
    // The excluded draft stays in the file, saying why and who; its answer keeps Sam's decision.
    expect(lines[2]).toMatch(
      new RegExp(`^"${esc(B)}","Excluded from review: ${esc(REASON)} \\(Sam Reyes, [^"]+\\)","Ridgeway Holdings LLC","Dana Okafor, [^"]+","Needs review \\(Sam Reyes, [^"]+\\)","","","Not answered\\. Version 1 answer: No \\(Dana Okafor\\)","",""$`),
    );

    const xlsx = await page.request.get(`/api${tableUrl}/export?format=xlsx`);
    expect(xlsx.status()).toBe(200);
    const bytes = await xlsx.body();
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    // The file is a stored zip, so its sheet's text is in the bytes: both rows, with the same review state and reason.
    const sheet = bytes.toString("utf8");
    for (const text of [A, B, "Review again: the source no longer reads as it did when reviewed", `Excluded from review: ${REASON}`, "Needs review (Sam Reyes"]) {
      expect(sheet).toContain(text);
    }
  });
});

test.describe("as Priya, outside the wall", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("there is no table, no page and no file", async ({ page }) => {
    expect(tableUrl).not.toBe("");
    await page.goto("/review-tables");
    await expectHydrated(page.getByRole("button", { name: "New table" }));
    await expect(page.getByRole("link", { name: TABLE })).toHaveCount(0);
    await expect(page.getByText(PREFIX)).toHaveCount(0);
    await expectAccessible(page);
    // The page streams, so the status is set before the wall is read: what it shows is compared instead.
    const shown = async (path: string) => {
      await page.goto(path);
      await expect(page.getByText("This page doesn't exist.")).toBeVisible();
      return page.getByRole("main").innerText();
    };
    const behindWall = await shown(tableUrl);
    await expectAccessible(page);
    expect(behindWall).not.toContain(PREFIX);
    expect(behindWall).toBe(await shown("/review-tables/00000000-0000-4000-8000-000000000000"));

    for (const format of ["csv", "xlsx"]) {
      const walled = await page.request.get(`/api${tableUrl}/export?format=${format}`);
      const missing = await page.request.get(`/api/review-tables/00000000-0000-4000-8000-000000000000/export?format=${format}`);
      expect(walled.status()).toBe(404);
      // The same answer as a table that was never made, byte for byte.
      expect(await walled.text()).toBe(await missing.text());
      expect(walled.headers()["content-disposition"]).toBeUndefined();
    }
  });

  test("a table on a matter she can read exports with its rows", async ({ page }) => {
    // The control for the refusals above: the export works for Priya where no wall stands.
    await page.goto("/review-tables");
    const make = page.getByRole("button", { name: "New table" });
    await expectHydrated(make);
    await make.click();
    const dialog = page.getByRole("dialog", { name: "New review table" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: LEASE.label }).click();
    await dialog.getByRole("textbox", { name: "Name" }).fill(OPEN_TABLE);
    await dialog.getByRole("button", { name: "Make table" }).click();
    await expect(page).toHaveURL(/\/review-tables\/[0-9a-f-]{36}$/);
    const mine = new URL(page.url()).pathname;
    await page.getByRole("button", { name: "Add question" }).click();
    const ask = page.getByRole("dialog", { name: "Add a question" });
    await ask.getByRole("textbox", { name: "Question" }).fill("Term");
    await ask.getByRole("button", { name: "Add question" }).click();
    await expect(ask).toBeHidden();
    await page.getByRole("button", { name: "Add documents" }).click();
    const add = page.getByRole("dialog", { name: "Add documents" });
    await add.getByRole("checkbox", { name: OPEN_DOC }).click();
    await add.getByRole("button", { name: "Add document" }).click();
    await expect(add).toBeHidden();
    await cell(page, "Term", OPEN_DOC).click();
    await page.getByRole("textbox", { name: `Term, ${OPEN_DOC}` }).fill("Five years");
    await page.keyboard.press("Enter");
    await expect(cell(page, "Term", OPEN_DOC)).toContainText("Five years");

    const res = await page.request.get(`/api${mine}/export?format=csv`);
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain(`"${OPEN_DOC}","","Five years","Not reviewed",""`);
  });
});
