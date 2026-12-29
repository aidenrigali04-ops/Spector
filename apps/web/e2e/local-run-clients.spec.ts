import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Billing on Clients' pages (M5, slice 5b), as local mode's seeded firm uses them. It only reads.
 *
 *   Dana (owner)       sees what Bellhaven owes on their record, on a matter's and in the list, and who is late
 *   Priya (paralegal)  sees none of it
 */

const billing = (page: Page) => page.getByRole("region", { name: "Billing" });
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
// The seeded firm's ids (packages/db/src/seed-ids.ts), which a spec can't import.
const BELLHAVEN = "5eed0000-0000-4000-8000-0000000c11e1";
const DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const client = `/clients/${BELLHAVEN}`;

test.describe.configure({ mode: "serial" });
let due = "";

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("sees what a client owes on their record, and opens an invoice from it", async ({ page }) => {
    await page.goto(client);
    const section = billing(page);
    await expect(section.getByText("Amount due", { exact: true })).toBeVisible();
    due = (await section.locator("dd").first().textContent())!;
    expect(due).toMatch(/^\$[\d,]+\.\d{2}$/);
    await expect(section.getByText(/^Overdue, \d+ invoices?$/)).toBeVisible();
    await expect(section.getByText("Not billed yet")).toBeVisible();
    await section.scrollIntoViewIfNeeded();
    await expectAccessible(page);
    await shot(page, "client-billing");
    // See all is the invoice list, narrowed to them.
    await expect(section.getByRole("link", { name: "See all" })).toHaveAttribute("href", `/invoices?client=${BELLHAVEN}`);
    const invoice = section.getByRole("listitem").getByRole("link", { name: /^ML-/ }).first();
    const number = (await invoice.textContent())!;
    await invoice.click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(number);
  });

  test("sees a matter's own", async ({ page }) => {
    await page.goto(`/matters/${DISPUTE}`);
    const section = billing(page);
    await expect(section.getByText("Amount due", { exact: true })).toBeVisible();
    await expect(section.getByRole("link", { name: "See all" })).toHaveAttribute("href", `/invoices?matter=${DISPUTE}`);
    await section.scrollIntoViewIfNeeded();
    await shot(page, "matter-billing");
  });

  test("adds Amount due to the list from Edit columns", async ({ page }) => {
    await page.goto("/clients");
    await expect(table(page).getByRole("columnheader", { name: /^Amount due/ })).toHaveCount(0);
    const actions = page.getByRole("button", { name: "Actions" }).first();
    await expectHydrated(actions);
    await actions.click();
    await page.getByRole("menuitem", { name: "Edit columns" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit columns" });
    await dialog.getByRole("checkbox", { name: "Amount due" }).check();
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(table(page).getByRole("columnheader", { name: /^Amount due/ })).toBeVisible();
    await expect(table(page).getByRole("row", { name: /Bellhaven/ }).locator('td[data-col="due"]')).toContainText(due);
    await page.goto("/clients?cols=due,status,attorney");
    await expect(table(page).getByRole("row", { name: /Bellhaven/ }).locator('td[data-col="due"]')).toHaveText(new RegExp(`^\\d+ overdue${due.replace(/[$.]/g, "\\$&")}$`));
    await expectAccessible(page);
    await shot(page, "clients-due");
  });

  test("finds a client who is late under Needs attention", async ({ page }) => {
    await page.goto("/clients?view=attention");
    await expect(table(page).getByRole("row", { name: /Bellhaven/ }).locator('td[data-col="attention"]')).toContainText(/\d+ overdue invoices?/);
    await shot(page, "clients-attention");
  });

  test("the section fits a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(client);
    await page.waitForLoadState("networkidle");
    const about = page.getByRole("tab", { name: /About|Details|Overview/ }).first();
    if (await about.isVisible().catch(() => false)) await about.click();
    await billing(page).scrollIntoViewIfNeeded();
    await expect(billing(page).getByText("Amount due", { exact: true })).toBeVisible();
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "client-billing-phone");
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("sees none of it", async ({ page }) => {
    const answered = page.waitForResponse((r) => r.url().includes("/api/billing/records/client/"));
    await page.goto(client);
    expect(await (await answered).json()).toBeNull();
    await expect(page.getByRole("region", { name: "Agreements" })).toBeVisible();
    await expect(billing(page)).toHaveCount(0);
    // A column named in the address isn't hers to show, nor is it offered.
    await page.goto("/clients?cols=due,status");
    await expect(table(page).getByRole("columnheader", { name: /^Status/ })).toBeVisible();
    await expect(table(page).getByRole("columnheader", { name: /^Amount due/ })).toHaveCount(0);
    await page.goto("/clients?view=attention");
    // What the view is for, in words that hold for them: invoices aren't theirs to be shown.
    await expect(page.getByText(/^Clients with an overdue task, an email/)).toBeVisible();
    await expect(page.getByText(/overdue invoice/)).toHaveCount(0);
  });
});
