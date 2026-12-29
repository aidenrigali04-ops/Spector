import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * A draft beside the signed agreement's written terms (M5, slice 6b) on local mode's seeded firm, answering from a
 * recording. Bellhaven signed an engagement letter at $450 an hour for Dana, whose rate on file is $650: the review
 * says which line isn't at the agreed rate, with the clause. Put right, it agrees. The draft is deleted at the end.
 */

const sheet = (page: Page) => page.getByRole("dialog", { name: "Review invoice" });
const terms = (page: Page) => sheet(page).getByRole("region", { name: "The agreement's terms" });
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
const CLAUSE = /currently \$450 per hour for Dana Okafor/;

async function start(page: Page, matter: RegExp) {
  await page.goto("/invoices");
  const create = page.getByRole("button", { name: "Create invoice" });
  await expectHydrated(create);
  await create.click();
  const dialog = page.getByRole("dialog", { name: "New invoice" });
  await dialog.getByRole("combobox", { name: "Matter" }).click();
  await page.getByRole("option", { name: matter }).click();
  await dialog.getByRole("button", { name: "Start draft" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
  await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("menuitem", { name: "Time" }).click();
  await page.getByRole("textbox", { name: "Line 1 description" }).fill("Drafted the reply to the counterclaim");
  await page.getByRole("textbox", { name: "Line 1 hours" }).fill("1.5");
  await page.getByRole("textbox", { name: "Line 1 rate" }).fill("650");
}
async function review(page: Page) {
  await page.getByRole("button", { name: "Review invoice" }).click();
  await expect(sheet(page)).toBeVisible();
}
async function discard(page: Page) {
  await page.goto(page.url().replace(/\/edit$/, ""));
  const del = page.getByRole("button", { name: "Delete draft" });
  await expectHydrated(del);
  await del.click();
  await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(/\/invoices$/);
}

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("has a draft compared with what the client signed", async ({ page }) => {
    await start(page, /Bellhaven contract dispute/);
    const calls: string[] = [];
    page.on("request", (r) => void (r.url().endsWith("/terms") && calls.push(r.method())));
    await review(page);
    const check = terms(page).getByRole("button", { name: "Check against the agreement" });
    await expect(check).toBeVisible();
    // Nothing is read until it's pressed.
    expect(calls).toEqual([]);
    await expectAccessible(page);
    await check.focus();
    await page.keyboard.press("Enter");
    await expect(terms(page).getByRole("status")).toHaveText("Spector found 1 thing that isn't what was agreed.");
    await expect(terms(page)).toBeFocused();
    const off = terms(page).getByRole("list", { name: "Not what was agreed" }).locator("> li");
    await expect(off).toHaveCount(1);
    await expect(off).toContainText("Line 1 bills Dana Okafor at $650.00 an hour. The agreement has $450.00.");
    await expect(off).toContainText(CLAUSE);
    await expect(terms(page).getByText(/A term can be missed, so this doesn't stand in for reading it\./)).toBeVisible();
    await expect(terms(page).getByRole("link", { name: /^Engagement letter · Bellhaven contract dispute/ })).toHaveAttribute("href", /^\/agreements\/[0-9a-f-]{36}$/);
    await expectAccessible(page);
    await shot(page, "terms-review");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(off).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expectAccessible(page);
    await shot(page, "terms-review-phone");
    await page.setViewportSize({ width: 1440, height: 900 });

    // Closed and opened again on the same draft, the answer is still there and isn't asked for twice.
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await review(page);
    await expect(off).toHaveCount(1);
    expect(calls).toEqual(["POST"]);

    // To the line, and put right: a changed draft is asked about afresh.
    await off.getByRole("button", { name: /^Line 1: Drafted the reply/ }).click();
    await expect(page.getByRole("textbox", { name: "Line 1 description" })).toBeFocused();
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("450");
    await saved(page);
    await review(page);
    await check.click();
    await expect(terms(page).getByRole("status")).toHaveText("Spector found nothing that differs from the terms it compared.");
    await terms(page).getByText("1 term agrees").click();
    await expect(terms(page).getByText(/Line 1 bills the agreed \$450\.00 an hour\./)).toBeVisible();
    await expectAccessible(page);
    await discard(page);
  });

  test("isn't offered it where nothing is signed, and is told when it can't be done", async ({ page }) => {
    await start(page, /Ridgeway acquisition review/);
    await review(page);
    await expect(sheet(page).getByText(/so there are no agreed fees to compare with\./)).toBeVisible();
    await expect(terms(page)).toHaveCount(0);
    await discard(page);

    await start(page, /Bellhaven contract dispute/);
    await page.route("**/api/billing/invoices/*/terms", (route) => route.fulfill({ status: 503, json: { error: "Spector isn't available right now. Try again later." } }), { times: 1 });
    await review(page);
    await terms(page).getByRole("button", { name: "Check against the agreement" }).click();
    await expect(terms(page).getByRole("status")).toHaveText("Spector isn't available right now. Try again later.");
    await terms(page).getByRole("button", { name: "Try again" }).click();
    await expect(terms(page).getByRole("list", { name: "Not what was agreed" })).toBeVisible();
    await discard(page);
  });
});
