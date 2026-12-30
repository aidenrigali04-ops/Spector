import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, LEASE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * An invoice in words (M5, slice 6e) on local mode's seeded firm, answering from recordings. Dana types what to bill in
 * New invoice, sees how it's read, and only then makes the draft: her recorded work, less what she left out, with her
 * terms and discount. Words that fit two matters ask which. The draft and her two entries are deleted at the end.
 */

const WORDS = "Bill Bellhaven for the contract dispute, net 15, with 10% off, and leave out the shipping records";
const LEFT_OUT = "Words spec: indexed the shipping records";
const BILLED = "Words spec: drafted the reply brief";
const DISPUTE = `${BELLHAVEN} · ${CONTRACT.name}`;
const box = (page: Page) => page.getByRole("textbox", { name: /^What to bill/ });
const reading = (page: Page) => page.getByRole("region", { name: "Spector reads it as" });
const toast = (page: Page, text: string) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.setTimeout(240_000);
test.describe.configure({ mode: "serial" });
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

test("Dana says what to bill, checks how it's read, and the draft has it", async ({ page }) => {
  await page.goto("/invoices/time");
  const quick = page.getByRole("textbox", { name: /^Quick entry, for / });
  await expectHydrated(quick);
  for (const [hours, words] of [["0.5", LEFT_OUT], ["1.2", BILLED]] as const) {
    await quick.fill(`${hours} contract ${words}`);
    await expect(page.locator("#quick-entry-read")).toContainText(CONTRACT.label);
    // While the sheet takes in the entry before, Enter waits.
    await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled();
    await quick.press("Enter");
    await toast(page, `Recorded ${hours} h on ${CONTRACT.label}`);
    await expect(quick).toHaveValue("");
  }

  await page.goto("/invoices");
  const create = page.getByRole("button", { name: "Create invoice" });
  await expectHydrated(create);
  await create.click();
  const dialog = page.getByRole("dialog", { name: "New invoice" });
  await expect(box(page)).toBeFocused();
  await box(page).fill(WORDS);
  await page.keyboard.press("Enter");
  await expect(reading(page)).toContainText(DISPUTE);
  await expect(reading(page)).toContainText("“the shipping records”");
  await expect(reading(page)).toContainText(LEFT_OUT);
  await expect(reading(page)).toContainText("Net 15");
  await expect(reading(page)).toContainText("From your words: “10% off”");
  await expect(reading(page)).toContainText("before the discount and any tax");
  await expect(page).toHaveURL(/\/invoices$/);
  await expectAccessible(page);
  await shot(page, "from-words");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await fits(page)).toBe(true);
  await expect(dialog.getByRole("button", { name: "Create draft" })).toBeVisible();
  await expectAccessible(page);
  await shot(page, "from-words-phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  // Other words, and what was read of these is gone.
  await box(page).press("End");
  await box(page).pressSequentially("!");
  await expect(reading(page)).toHaveCount(0);
  await page.keyboard.press("Backspace");
  await expect(reading(page)).toBeVisible();

  await dialog.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
  await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
  const lines = page.getByRole("textbox", { name: /^Line \d+ description$/ });
  await expect(lines.first()).toBeVisible();
  const on = await lines.evaluateAll((all) => all.map((l) => (l as HTMLTextAreaElement).value));
  expect(on).toContain(BILLED);
  expect(on.join("\n")).not.toContain("shipping records");
  await expect(page.getByRole("textbox", { name: "Discount percent" })).toHaveValue(/^10(\.0+)?$/);
  await expect(page.getByRole("combobox", { name: /terms/i })).toContainText("Net 15");

  await page.goto(page.url().replace(/\/edit$/, ""));
  const del = page.getByRole("button", { name: "Delete draft" });
  await expectHydrated(del);
  await del.click();
  await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(/\/invoices$/);
});

test("words that fit two matters ask which, and what isn't an invoice is left", async ({ page }) => {
  await page.goto("/invoices/new");
  await expectHydrated(box(page));
  await box(page).fill("Bill Bellhaven through yesterday and email it to them Friday");
  await page.getByRole("button", { name: "Fill in with Spector" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Which matter is it for?" })).toBeVisible();
  const which = page.getByRole("list", { name: "Matters it may be for" });
  await expect(which.getByRole("button")).toHaveCount(2);
  await expect(which.getByRole("button", { name: LEASE.name })).toBeVisible();
  await expectAccessible(page);
  await shot(page, "from-words-which");
  const its = which.getByRole("button", { name: CONTRACT.name });
  await its.focus();
  await page.keyboard.press("Enter");
  await expect(reading(page)).toContainText(DISPUTE);
  await expect(reading(page)).toContainText("Through ");
  // It sends nothing, and says it wasn't asked to do what it can't.
  await expect(reading(page)).toContainText("Not used: “email it to them Friday”.");
  await expect(reading(page).getByRole("button", { name: "Create draft" })).toBeFocused();
  await reading(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(reading(page)).toHaveCount(0);

  // An amount shows the words it was read from, and what follows it counts.
  const fill = page.getByRole("button", { name: "Fill in with Spector" });
  await box(page).fill("Bill Bellhaven a flat $2,500 for the lease review, due on receipt");
  await fill.click();
  await expect(reading(page)).toContainText("Lease review, $2,500.00");
  await expect(reading(page)).toContainText("From your words: “a flat $2,500 for the lease review”");
  await expectAccessible(page);
  await shot(page, "from-words-amount");
  await box(page).fill("Bill Bellhaven a flat $2,500 for the lease review. That's on us, thanks");
  await fill.click();
  await expect(reading(page)).toContainText("Spector can't be sure of the amount in “$2,500 for the lease review. That's on us”, so it isn't on the draft.");
  await expect(reading(page)).not.toContainText("$2,500.00");

  await box(page).fill("How much does Bellhaven owe on the contract dispute?");
  await page.getByRole("button", { name: "Fill in with Spector" }).click();
  await expect(page.getByRole("status").filter({ hasText: "This doesn't ask for an invoice, so Spector left it." })).toBeVisible();
  await expect(page).toHaveURL(/\/invoices\/new$/);
});

test("her two entries are deleted", async ({ page }) => {
  await page.goto("/invoices/time");
  for (const words of [LEFT_OUT, BILLED]) {
    const entry = page.getByRole("button", { name: new RegExp(words) });
    await expectHydrated(entry);
    await expect(entry).toContainText("Unbilled");
    await entry.click();
    await page.getByRole("dialog", { name: "Time entry" }).getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete this entry?" }).getByRole("button", { name: "Delete entry" }).click();
    await expect(entry).toHaveCount(0);
  }
});
