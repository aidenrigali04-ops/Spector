import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * The billing Overview (M5, slice 5b), as local mode's seeded firm uses it.
 *
 *   Dana (owner)       issues an invoice and takes part of it; the Overview's figures move by exactly that, each opens
 *                      what is behind it, and the chart reads as a table
 *   Priya (paralegal)  has no Overview
 *
 * It adds an invoice and a payment, so its name puts it after local-invoices, which counts the seeded ones.
 */

const figure = (page: Page, label: string | RegExp) => page.locator("dl > div").filter({ has: page.locator("dt").filter({ hasText: label }) }).getByRole("link");
const cents = async (page: Page, label: string | RegExp) => Math.round(Number(((await figure(page, label).textContent()) ?? "").replace(/[$,]/g, "")) * 100);
const section = (page: Page, name: string) => page.getByRole("region", { name });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function openOverview(page: Page) {
  await page.goto("/invoices/overview");
  await expect(page.getByRole("heading", { name: "What is owed, by age" })).toBeVisible();
  await expectHydrated(page.getByRole("combobox", { name: "Period" }));
}

test.describe.configure({ mode: "serial" });

test.describe("Dana looks at the firm's billing", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("an invoice and a payment move the figures by what they are", async ({ page }) => {
    await page.goto("/invoices");
    await page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Overview" }).click();
    await expect(page).toHaveURL(/\/invoices\/overview$/);
    await openOverview(page);
    const before = { owed: await cents(page, "Owed to the firm"), collected: await cents(page, /^Collected in/) };

    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: `${BELLHAVEN} · ${CONTRACT.name}` }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    const review = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(review);
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Expense" }).click();
    await page.getByRole("textbox", { name: "Line 1 description" }).fill("Overview spec: survey");
    await page.getByRole("textbox", { name: "Line 1 amount each" }).fill("640");
    await review.click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);

    const record = page.getByRole("button", { name: "Record payment" });
    await expectHydrated(record);
    await record.click();
    const paid = page.getByRole("dialog", { name: "Record payment" });
    await paid.getByRole("textbox", { name: "Amount", exact: true }).fill("240");
    await paid.getByLabel("Check number").fill("5501");
    await paid.getByRole("button", { name: "Record $240.00" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Recorded $240.00" })).toBeVisible();

    await openOverview(page);
    expect(await cents(page, "Owed to the firm")).toBe(before.owed + 40_000);
    expect(await cents(page, /^Collected in/)).toBe(before.collected + 24_000);
    await shot(page, "overview");
  });

  test("a figure opens the invoices behind it", async ({ page }) => {
    await openOverview(page);
    const notDue = section(page, "What is owed, by age").getByRole("listitem").filter({ hasText: "Not due yet" });
    await notDue.getByRole("link").click();
    await expect(page).toHaveURL(/tab=outstanding.*due_from=/);
    await expect(page.getByRole("table").getByRole("row").filter({ hasText: CONTRACT.name }).first()).toBeVisible();
  });

  test("the chart reads as a table, and the rates by practice area and period", async ({ page }) => {
    await openOverview(page);
    const collected = section(page, "Collected");
    await collected.getByRole("radio", { name: "Table" }).click();
    await expect(collected.getByRole("table", { name: "Collected by month" }).getByRole("row")).toHaveCount(13);
    const rates = section(page, "Realization and collection");
    await rates.getByRole("radio", { name: "Practice area" }).click();
    await expect(rates.getByRole("table", { name: "Realization and collection by practice area" })).toBeVisible();
    await rates.getByRole("combobox", { name: "Period" }).click();
    await page.getByRole("option", { name: "Last 90 days" }).click();
    await expect(page).toHaveURL(/period=days90/);
    // Changing the period keeps what was chosen beside it.
    await expect(rates.getByRole("table", { name: "Realization and collection by practice area" })).toBeVisible();
    await expectAccessible(page);
  });

  test("fits a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openOverview(page);
    expect(await fitsAcross(page)).toBe(true);
    // Bars can be compared only when they are drawn on the same width.
    const tracks = await section(page, "What is owed, by age").getByRole("listitem").evaluateAll((rows) => rows.map((row) => row.querySelector("[aria-hidden]")!.getBoundingClientRect().width));
    expect(tracks[0]).toBeGreaterThan(60);
    expect(new Set(tracks.map(Math.round)).size).toBe(1);
    // Six tabs don't fit: the one you're on is scrolled into view.
    await expect(page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Overview" })).toBeInViewport({ ratio: 1 });
    await expectAccessible(page);
    await shot(page, "overview-phone");
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("has no Overview", async ({ page }) => {
    await page.goto("/invoices/overview");
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { name: "What is owed, by age" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Overview" })).toHaveCount(0);
  });
});
