import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * The pre-bill check (M5, slice 6) on local mode's seeded firm: Dana types the same work twice, once at the wrong
 * rate. The review says so, a finding goes to its line, and once both are put right it has nothing to say. The draft's
 * own page tells whoever approves it. The draft is deleted at the end.
 */

const WORDS = "Reviewed the disclosure schedules against the data room index";
const sheet = (page: Page) => page.getByRole("dialog", { name: "Review invoice" });
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

async function review(page: Page) {
  const open = page.getByRole("button", { name: "Review invoice" });
  await expectHydrated(open);
  await open.click();
  await expect(sheet(page)).toBeVisible();
}

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("is told what doesn't agree with the file before a draft goes out", async ({ page }) => {
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: /Ridgeway acquisition review/ }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    for (const n of [1, 2]) {
      await page.getByRole("button", { name: "Add item" }).click();
      await page.getByRole("menuitem", { name: "Time" }).click();
      await page.getByRole("textbox", { name: `Line ${n} description` }).fill(WORDS);
      await page.getByRole("textbox", { name: `Line ${n} hours` }).fill("1.5");
    }
    // Dana's rate on file is $650 an hour.
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("650");
    await page.getByRole("textbox", { name: "Line 2 rate" }).fill("99");

    await review(page);
    const twice = sheet(page).getByText(/^Lines 1 and 2 bill the same work: Dana Okafor, 1\.5 h on .+, in the same words\./);
    const rate = sheet(page).getByText(/^Line 2 bills Dana Okafor at \$99\.00 an hour\. The rate on file for .+ is \$[\d,.]+\./);
    await expect(twice).toBeVisible();
    await expect(rate).toBeVisible();
    // Nothing is compared with fees nobody has signed, and it says so.
    await expect(sheet(page).getByText(/so there are no agreed fees to compare with\./)).toBeVisible();
    await expect(sheet(page).getByText(/Nothing to look at/)).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "prebill-review");

    // From the keyboard: the line opens under the review, ready to change.
    await rate.getByRole("button", { name: `Line 2: ${WORDS}` }).focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toHaveCount(0);
    const second = page.getByRole("textbox", { name: "Line 2 description" });
    await expect(second).toBeFocused();
    await second.fill("Drafted comments on the disclosure schedules");
    await page.getByRole("textbox", { name: "Line 2 rate" }).fill("650");
    await saved(page);
    await review(page);
    await expect(sheet(page).getByText(/^Checked against the matter's other invoices, the rates on file and the calendar\. Nothing to look at\.$/)).toBeVisible();
    // What's left is about the draft alone.
    await expect(sheet(page).getByRole("listitem")).toHaveText(["Nobody is named under Bill to."]);
    await page.keyboard.press("Escape");
    // Closed without a line, the keyboard goes back to the button.
    await expect(page.getByRole("button", { name: "Review invoice" })).toBeFocused();

    // Whoever approves it reads the same on the draft's page.
    await page.getByRole("textbox", { name: "Line 2 rate" }).fill("99");
    await saved(page);
    await page.goto(page.url().replace(/\/edit$/, ""));
    await expect(page.getByText("1 thing to check on this draft")).toBeVisible();
    await expect(page.getByText(/^Line 2 bills Dana Okafor at \$99\.00 an hour\./)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "prebill-draft");
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await shot(page, "prebill-draft-phone");
    await page.setViewportSize({ width: 1440, height: 900 });

    const del = page.getByRole("button", { name: "Delete draft" });
    await expectHydrated(del);
    await del.click();
    await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
    await expect(page).toHaveURL(/\/invoices$/);
  });
});
