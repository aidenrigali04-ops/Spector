import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * "Check descriptions" on a draft (M5, slice 6d) on local mode's seeded firm, answering from recordings: better words
 * for the same work, what's left to the person, and lines that read well left out. Only the words of a line change, and
 * only when they're used; the draft saves them as it does what's typed. The draft is deleted at the end.
 */

const LINES = ["TC w/ OC re MTC", "Rev. stip. of dismissal", "Drafted reply to the counterclaim", "Researched force majeure under the lease, our weakest defense", "Drafted motion; call with client", "Attention to file", "Review lease"];
const sheet = (page: Page) => page.getByRole("dialog", { name: "Check descriptions" });
/** By its label, not its role: with the sheet open, what's behind it is hidden from a screen reader. */
const line = (page: Page, n: number) => page.getByLabel(`Line ${n} description`, { exact: true });
const item = (page: Page, n: number) => sheet(page).getByRole("listitem").filter({ hasText: `Line ${n}:` });
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
/** The amounts on the page. The list it was opened from stays in the page, hidden, until a reload. */
const total = (page: Page) => page.getByText(/^\$[\d,.]+$/).filter({ visible: true }).allTextContents();

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  test.setTimeout(120_000);

  test("has a draft's descriptions checked, uses some, and nothing else on the draft changes", async ({ page }) => {
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: /Bellhaven contract dispute/ }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    const check = page.getByRole("button", { name: "Check descriptions" });
    // There's nothing to check on a draft with no time.
    await expect(check).toHaveCount(0);
    for (const [i, words] of LINES.entries()) {
      await page.getByRole("button", { name: "Add item" }).click();
      await page.getByRole("menuitem", { name: "Time" }).click();
      await line(page, i + 1).fill(words);
      await page.getByRole("textbox", { name: `Line ${i + 1} hours` }).fill("1.2");
      await page.getByRole("textbox", { name: `Line ${i + 1} rate` }).fill("650");
    }
    await saved(page);
    const money = await total(page);

    await check.focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByRole("status")).toHaveText("Read 7 descriptions. 6 to look at.");
    // The one that reads well isn't listed.
    await expect(item(page, 3)).toHaveCount(0);
    await expect(item(page, 1)).toContainText("Telephone call with opposing counsel regarding motion to compel");
    await expect(item(page, 4)).toContainText("“our weakest defense” says what the firm thinks");
    await expect(item(page, 5)).toContainText("More than one piece of work under one time.");
    await expect(item(page, 6)).toContainText("It doesn't show a client what the work was.");
    // Its recording says the lease was analyzed for trial, which the line doesn't.
    await expect(item(page, 7)).toContainText("Spector's new words didn't say the same work, so they aren't shown.");
    await expect(sheet(page).getByText(/analyzed/)).toHaveCount(0);
    await expect(line(page, 1)).toHaveValue(LINES[0]!);
    await expectAccessible(page);
    await shot(page, "descriptions");

    // Both that lose nothing at once, and the one that leaves words out by itself.
    await sheet(page).getByRole("button", { name: "Use all 2" }).click();
    await sheet(page).getByRole("button", { name: "Undo on line 2" }).click();
    const use = sheet(page).getByRole("button", { name: "Use on line 4" });
    await use.focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByRole("button", { name: "Undo on line 4" })).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expectAccessible(page);
    await shot(page, "descriptions-phone");
    await page.setViewportSize({ width: 1440, height: 900 });

    // On to a line that's left to her: the keyboard is at its words.
    await item(page, 6).getByRole("button", { name: /^Line 6/ }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(line(page, 6)).toBeFocused();
    await saved(page);
    const now = ["Telephone call with opposing counsel regarding motion to compel", LINES[1]!, LINES[2]!, "Researched force majeure under the lease", ...LINES.slice(4)];
    await page.reload();
    for (const [i, words] of now.entries()) {
      await expect(line(page, i + 1)).toHaveValue(words);
      await expect(page.getByRole("textbox", { name: `Line ${i + 1} hours` })).toHaveValue(/^1\.20?$/);
    }
    expect(await total(page)).toEqual(money);

    // Closed with the keyboard, the sheet gives it back.
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await check.focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByRole("status")).toHaveText("Read 7 descriptions. 4 to look at.");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(check).toBeFocused();

    await page.goto(page.url().replace(/\/edit$/, ""));
    const del = page.getByRole("button", { name: "Delete draft" });
    await expectHydrated(del);
    await del.click();
    await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
    await expect(page).toHaveURL(/\/invoices$/);
  });

  test("has an entry's narrative checked in its form, before it's saved", async ({ page }) => {
    await page.goto("/invoices/time");
    const add = page.getByRole("button", { name: "New entry" }).first();
    await expectHydrated(add);
    await add.click();
    const form = page.getByRole("dialog", { name: "New time entry" });
    const words = form.getByRole("textbox", { name: "Narrative" });
    const check = form.getByRole("button", { name: "Check narrative" });
    await expect(check).toBeDisabled();
    const matter = form.getByRole("combobox", { name: "Matter" });
    await matter.selectOption(await matter.locator("option", { hasText: "Bellhaven contract dispute" }).getAttribute("value"));
    await words.fill("TC w/ OC re MTC");
    await check.focus();
    await page.keyboard.press("Enter");
    await expect(form.getByRole("status")).toHaveText("It could say the same more clearly.");
    await expect(words).toHaveValue("TC w/ OC re MTC");
    await expectAccessible(page);
    await shot(page, "narrative");
    await form.getByRole("button", { name: "Use", exact: true }).click();
    await expect(words).toHaveValue("Telephone call with opposing counsel regarding motion to compel");
    await form.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(words).toHaveValue("TC w/ OC re MTC");
    await words.fill("Attention to file");
    await expect(form.getByRole("status")).toHaveText("");
    await check.click();
    await expect(form).toContainText("It doesn't show a client what the work was.");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expectAccessible(page);
    await shot(page, "narrative-phone");
  });
});
