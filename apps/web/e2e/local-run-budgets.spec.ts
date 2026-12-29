import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * A matter's fee budget (M5, slice 5c), as local mode's seeded firm uses it. The contract dispute has one, past 80%.
 *
 *   Dana (owner)       sees it on the matter and on its draft, sets one on Ridgeway, and is told when their own work
 *                      passes 80% of it
 *   Priya (paralegal)  sees none of it
 */

// The seeded firm's ids (packages/db/src/seed-ids.ts), which a spec can't import.
const DISPUTE = "/matters/5eed0000-0000-4000-8000-00000000a771";
const RIDGEWAY = "Ridgeway acquisition review";
const billing = (page: Page) => page.getByRole("region", { name: "Billing" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Fee budget" });
const meter = (page: Page) => billing(page).getByRole("meter", { name: "Fee budget used" });
const dollars = (text: string) => Number(/\$([\d,]+\.\d{2})/.exec(text)![1]!.replace(/,/g, ""));
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe.configure({ mode: "serial" });
let ridgeway = "";

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("sees a matter's budget, and how a draft stands against it", async ({ page }) => {
    await page.goto(DISPUTE);
    await expect(billing(page).getByText("$27,500.00")).toBeVisible();
    await expect(meter(page)).toHaveAttribute("aria-valuetext", /^\d+% used, \$[\d,.]+ (left|over)$/);
    await meter(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot(page, "budget-matter");
    await expectAccessible(page);
    await billing(page).getByRole("link", { name: "Draft invoice" }).first().click();
    const notice = page.getByText(/^This matter (has used \d+% of its|is over its) fee budget$/);
    await expect(notice).toBeVisible();
    await expect(page.getByText(/ of \$27,500\.00, with this draft and work not billed yet\./)).toBeVisible();
    await shot(page, "budget-draft");
    await expectAccessible(page);
    await page.goto(`${new URL(page.url()).pathname.replace(/\/edit$/, "")}/edit`);
    await expect(notice).toBeVisible();
    await shot(page, "budget-editor");
  });

  test("sets one, corrects it and is told once their work passes 80%", async ({ page }) => {
    await page.goto("/matters");
    await page.getByRole("link", { name: RIDGEWAY }).first().click();
    await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}/);
    ridgeway = new URL(page.url()).pathname;
    const set = billing(page).getByRole("button", { name: "Set a fee budget" });
    await expectHydrated(set);
    await set.click();
    const used = dollars((await dialog(page).getByText(/used so far/).textContent())!);
    expect(used).toBeGreaterThan(0);
    await shot(page, "budget-dialog");
    await expectAccessible(page);
    await dialog(page).getByLabel("Amount").fill("lots");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page).getByText("Enter an amount, like 20,000.")).toBeVisible();
    // A little under 80% used: an hour of work passes it.
    const budget = (used / 0.7999).toFixed(2);
    await dialog(page).getByLabel("Amount").fill(budget);
    await dialog(page).getByLabel("Amount").press("Enter");
    await expect(page.getByRole("status", { name: "Notifications" })).toContainText("Fee budget set to");
    await expect(meter(page)).toHaveAttribute("aria-valuenow", "79");
    // The keyboard stays where it was: on the button that opened the dialog, or what took its place.
    await expect(billing(page).getByRole("button", { name: "Change" })).toBeVisible();

    await page.goto("/invoices/time");
    const quick = page.getByRole("textbox", { name: /^Quick entry, for / });
    await expectHydrated(quick);
    await quick.fill("1 ridgeway Reviewed the closing checklist");
    await quick.press("Enter");
    await expect(quick).toHaveValue("");

    await page.goto(ridgeway);
    await expect(meter(page)).toHaveAttribute("aria-valuenow", /^8\d$/);
    await page.getByRole("button", { name: /^Notifications/ }).click();
    const told = page.getByRole("dialog", { name: "Notifications" }).getByRole("link", { name: /80% of the fee budget is used/ });
    await expect(told).toContainText(RIDGEWAY);
    await shot(page, "budget-notice");
    await expectAccessible(page);
    await told.click();
    await expect(page).toHaveURL(new RegExp(`${ridgeway}$`));
  });

  test("fits a phone, and can be removed there", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ridgeway);
    await meter(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "budget-phone");
    const change = billing(page).getByRole("button", { name: "Change" });
    await expectHydrated(change);
    await change.click();
    await dialog(page).getByRole("button", { name: "Remove budget" }).click();
    await expect(billing(page).getByRole("button", { name: "Set a fee budget" })).toBeVisible();
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("sees none of it", async ({ page }) => {
    const answered = page.waitForResponse((r) => r.url().includes("/api/billing/records/matter/"));
    await page.goto(DISPUTE);
    expect(await (await answered).json()).toBeNull();
    await expect(page.getByRole("region", { name: "Agreements" })).toBeVisible();
    await expect(page.getByText(/fee budget/i)).toHaveCount(0);
  });
});
