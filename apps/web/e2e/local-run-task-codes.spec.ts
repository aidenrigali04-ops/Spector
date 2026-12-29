import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Task and activity codes (M5, slice 5d), as local mode's seeded firm uses them, on the Ridgeway acquisition: no other
 * billing spec exports its invoices.
 *
 *   Dana (owner)  codes an entry, bills it, changes one code and clears the other on the draft, and finds them in the
 *                 LEDES file; after that, the client's time is asked for codes from the start
 */

const NARRATIVE = "Codes spec: read the seller's leases";
const MATTER = "Ridgeway acquisition review";
const said = (page: Page, text: string | RegExp) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function newEntry(page: Page) {
  await page.goto("/invoices/time");
  const add = page.getByRole("button", { name: "New entry" });
  await expectHydrated(add);
  await add.click();
  const sheet = page.getByRole("dialog", { name: "New time entry" });
  const matter = sheet.getByRole("combobox", { name: "Matter" });
  await matter.selectOption({ label: await matter.locator("option", { hasText: MATTER }).first().innerText() });
  return sheet;
}

test.describe.configure({ mode: "serial" });
test.use({ storageState: AUTH_STATE.dana });

let draft = "";

test("codes go on an entry only when asked for", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sheet = await newEntry(page);
  await sheet.getByRole("textbox", { name: "Time" }).fill("1.5");
  await sheet.getByRole("textbox", { name: "Narrative" }).fill(NARRATIVE);
  await expect(sheet.getByRole("combobox", { name: "Task code" })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Add task code" }).click();
  await expect(sheet.getByRole("combobox", { name: "Task code" })).toBeFocused();
  await sheet.getByRole("combobox", { name: "Task code" }).selectOption("P240");
  await sheet.getByRole("combobox", { name: "Activity code" }).selectOption("A104");
  await expectAccessible(page);
  await shot(page, "codes-1-entry");
  await sheet.getByRole("button", { name: "Record time" }).click();
  await said(page, "Recorded 1.5 h");
  await expect(page.getByRole("button", { name: new RegExp(NARRATIVE) })).toContainText("P240 · A104");
  await shot(page, "codes-2-list");
});

test("the draft has them; one is changed and the other cleared", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/invoices");
  const create = page.getByRole("button", { name: "Create invoice" });
  await expectHydrated(create);
  await create.click();
  const dialog = page.getByRole("dialog", { name: "New invoice" });
  await dialog.getByRole("combobox", { name: "Matter" }).click();
  await page.getByRole("option", { name: new RegExp(MATTER) }).click();
  await dialog.getByRole("button", { name: "Start draft" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
  draft = new URL(page.url()).pathname;
  await expectHydrated(page.getByRole("button", { name: "Review invoice" }));

  await page.getByRole("button", { name: /^Add unbilled work/ }).click();
  const work = page.getByRole("dialog", { name: "Add unbilled work" });
  await work.getByRole("button", { name: "Clear" }).first().click();
  await work.getByRole("checkbox", { name: new RegExp(NARRATIVE) }).check();
  await work.getByRole("button", { name: /^Add 1 item$/ }).click();

  const task = page.getByRole("combobox", { name: "Line 1 task code" });
  const activity = page.getByRole("combobox", { name: "Line 1 activity code" });
  await expect(task).toHaveValue("P240");
  await expect(activity).toHaveValue("A104");
  await task.selectOption("");
  await expect(task).toBeVisible();
  await task.selectOption("P210");
  await activity.selectOption("");
  await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
  await page.reload();
  await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
  await expect(task).toHaveValue("P210");
  await expect(activity).toHaveValue("");
  await expectAccessible(page);
  await shot(page, "codes-3-draft");

  // The entry keeps its own.
  await page.goto("/invoices/time");
  await expect(page.getByRole("button", { name: new RegExp(NARRATIVE) })).toContainText("P240 · A104");
});

test("the LEDES file has the draft's codes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(draft);
  const review = page.getByRole("button", { name: "Review invoice" });
  await expectHydrated(review);
  await review.click();
  await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  const more = page.getByRole("button", { name: "More", exact: true });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Export LEDES file" }).click();
  const sheet = page.getByRole("dialog", { name: "Export LEDES file" });
  await expect(sheet.getByText(/no task code/)).toHaveCount(0);
  await sheet.getByRole("textbox", { name: "Firm's tax ID" }).fill("12-3456789");
  await sheet.getByRole("textbox", { name: "Client ID" }).fill("RIDGE-01");
  const [file] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("button", { name: "Export" }).click()]);
  const [, header, ...lines] = (await readFile(await file.path())).toString("utf8").trimEnd().split("\r\n");
  const names = header!.replace(/\[\]$/, "").split("|");
  const time = lines.map((l) => l.split("|")).filter((l) => l[names.indexOf("LINE_ITEM_DESCRIPTION")] === NARRATIVE);
  expect(time).toHaveLength(1);
  expect(time[0]![names.indexOf("LINE_ITEM_TASK_CODE")]).toBe("P210");
  expect(time[0]![names.indexOf("LINE_ITEM_ACTIVITY_CODE")]).toBe("");
  await said(page, /^Exported .* as a LEDES file$/);
});

test("the client takes LEDES files now, so the next entry asks for codes, on a phone too", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = await newEntry(page);
  await expect(sheet.getByRole("combobox", { name: "Task code" })).toHaveValue("");
  await expect(sheet.getByRole("combobox", { name: "Activity code" })).toHaveValue("");
  await expect(sheet.getByRole("button", { name: "Add task code" })).toHaveCount(0);
  expect(await fitsAcross(page)).toBe(true);
  await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await expectAccessible(page);
  const button = (await sheet.getByRole("button", { name: "Record time" }).boundingBox())!;
  const edge = (await sheet.boundingBox())!;
  expect(button.x + button.width).toBeLessThanOrEqual(edge.x + edge.width - 8);
  await shot(page, "codes-4-phone");
  // They are asked for, not required.
  await sheet.getByRole("textbox", { name: "Time" }).fill("0.2");
  await sheet.getByRole("textbox", { name: "Narrative" }).fill("Codes spec: an entry with none");
  await sheet.getByRole("button", { name: "Record time" }).click();
  await said(page, "Recorded 0.2 h");
});
