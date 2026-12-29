import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, RIDGEWAY, shot } from "./docs-support";

/*
 * Billing runs (M5, slice 5a), as local mode's seeded firm uses them.
 *
 *   Sam (attorney)     bills two matters' unbilled work at once, asks Dana about the one she leads, says who the other
 *                      goes to, then finalizes and sends it from the run
 *   Dana (owner)       approves the one she was asked about; finalizing and sending it leaves it alone, because it
 *                      names nobody to send it to
 *   Priya (paralegal)  has no run to see
 */

const SHARED = "Run spec: work on the dispute";
const LED = "Run spec: work on the acquisition";
const matters = (page: Page) => page.getByRole("table", { name: "Matters with unbilled work" });
const invoices = (page: Page) => page.getByRole("table", { name: "Invoices in this run" });
const billed = (page: Page, matter: string) => invoices(page).getByRole("row").filter({ hasText: matter });
const billBox = (page: Page, matter: string) => page.getByRole("checkbox", { name: `Bill ${matter}` });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Bill clients with the work up to today on the firm's clock. */
async function openBillClients(page: Page) {
  await page.goto("/invoices/runs");
  const day = page.getByLabel("Work through");
  await expectHydrated(day);
  const today = (await day.getAttribute("max"))!;
  await day.fill(today);
  await expect(page).toHaveURL(new RegExp(`through=${today}`));
  await expect(matters(page)).toBeVisible();
}

test.describe.configure({ mode: "serial" });

let run = "";

test.describe("Sam bills the month", () => {
  test.use({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });

  test("ticks matters and makes their drafts at once", async ({ page }) => {
    await page.goto("/invoices/time");
    const quick = page.getByRole("textbox", { name: /^Quick entry, for / });
    await expectHydrated(quick);
    for (const words of [`1.2 contract ${SHARED}`, `0.8 acquisition ${LED}`]) {
      await quick.fill(words);
      // Not while the one before it is still saving.
      await expect(page.getByRole("button", { name: "Record", exact: true })).toBeEnabled();
      await quick.press("Enter");
      await expect(quick).toHaveValue("");
    }

    await page.goto("/invoices");
    await page.getByRole("link", { name: "Bill clients" }).click();
    await expect(page.getByRole("heading", { name: "Bill clients" })).toBeVisible();
    await openBillClients(page);

    // What a filter hides isn't billed.
    await page.getByRole("combobox", { name: "Client" }).click();
    await page.getByRole("option", { name: RIDGEWAY }).click();
    await expect(billBox(page, CONTRACT.label)).toHaveCount(0);
    await billBox(page, ACQUISITION.label).check();
    await expect(page.getByRole("button", { name: "Create 1 draft" })).toBeEnabled();
    await page.getByRole("combobox", { name: "Client" }).click();
    await page.getByRole("option", { name: "All clients" }).click();
    // A matter that has a draft already starts unticked, so this one is ticked by hand.
    await billBox(page, CONTRACT.label).check();
    await expect(matters(page).getByRole("row").filter({ hasText: CONTRACT.label })).toContainText(BELLHAVEN);
    await expectAccessible(page);
    await shot(page, "run-1-bill-clients");

    await page.getByRole("button", { name: "Create 2 drafts" }).click();
    await expect(page).toHaveURL(/\/invoices\/runs\/[0-9a-f-]{36}$/);
    run = page.url();
    await expect(page.getByRole("heading", { name: /^Work through / })).toBeVisible();
    await expect(billed(page, CONTRACT.label)).toContainText("Nobody under Bill to");
    await expect(billed(page, ACQUISITION.label)).toContainText("Draft");
    await expectAccessible(page);
    await shot(page, "run-2-drafts");

    // The work is on the drafts now, so there is nothing left of it to bill.
    await billed(page, CONTRACT.label).getByRole("link", { name: "Draft" }).click();
    await expect(page.getByText(SHARED)).toBeVisible();
    await page.getByRole("link", { name: "billing run" }).click();
    await expect(page).toHaveURL(run);
  });

  test("asks about the one Dana leads, and sends his own", async ({ page }) => {
    await page.goto(run);
    const ask = page.getByRole("button", { name: /^Ask for approval/ });
    const theirs = page.getByRole("checkbox", { name: `Tick the draft for ${ACQUISITION.label}` });
    await expectHydrated(theirs);
    await theirs.check();
    await ask.click();
    await expect(page.getByText("Asked for approval of 1 invoice.")).toBeVisible();
    await expect(page.getByRole("rowheader", { name: /^Waiting for approval/ })).toBeVisible();
    await expect(theirs).toHaveCount(0);

    await billed(page, CONTRACT.label).getByRole("link", { name: "Draft" }).click();
    await page.getByRole("link", { name: "Edit invoice" }).click();
    const add = page.getByRole("button", { name: "Add recipient" });
    await expectHydrated(add);
    await add.click();
    await page.getByRole("textbox", { name: "Recipient 1 name" }).fill("Bellhaven accounts");
    await page.getByRole("textbox", { name: "Recipient 1 email" }).fill("run@bellhaven.example");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

    await page.goto(run);
    const own = page.getByRole("checkbox", { name: `Tick the draft for ${CONTRACT.label}` });
    await expectHydrated(own);
    await own.check();
    await page.getByRole("button", { name: "Finalize and send (1)" }).click();
    const dialog = page.getByRole("dialog", { name: "Finalize and send 1 invoice?" });
    await expect(dialog).toContainText("next invoice number");
    await expectAccessible(page);
    await shot(page, "run-3-confirm");
    await dialog.getByRole("button", { name: "Finalize and send" }).click();
    await expect(page.getByText("Finalized and sent 1 invoice.")).toBeVisible();
    await expect(billed(page, CONTRACT.label)).toContainText("Open");
    await expect(billed(page, CONTRACT.label)).toContainText("Sent");
    await expectAccessible(page);
    await shot(page, "run-4-sent");
  });
});

test.describe("Dana approves hers", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("from the run, and one with nobody to send it to stays a draft", async ({ page }) => {
    await page.goto(run);
    const hers = page.getByRole("checkbox", { name: `Tick the draft for ${ACQUISITION.label}` });
    await expectHydrated(hers);
    await hers.check();
    await page.getByRole("button", { name: "Approve (1)" }).click();
    await expect(page.getByText("Approved 1 invoice.")).toBeVisible();
    await expect(page.getByRole("rowheader", { name: /^Approved/ })).toBeVisible();

    await hers.check();
    await page.getByRole("button", { name: "Finalize and send (1)" }).click();
    const dialog = page.getByRole("dialog", { name: "Nothing ticked can go out yet" });
    await expect(dialog).toContainText(`${RIDGEWAY} · ${ACQUISITION.label}: nobody is named under Bill to.`);
    await expect(dialog.getByRole("button", { name: "Finalize and send" })).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "run-5-left");
    await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(billed(page, ACQUISITION.label)).toContainText("Draft");

    await page.goto("/invoices/runs");
    const past = page.getByRole("table", { name: "Past runs" }).locator("tbody tr").first();
    await expect(past).toContainText("Sam");
    await expect(past.getByRole("link")).toHaveAttribute("href", new URL(run).pathname);
    await shot(page, "run-6-past");
  });

  test("on a phone, both pages fit", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(run);
    await expect(invoices(page)).toBeVisible();
    expect(await fitsAcross(page)).toBe(true);
    await expectAccessible(page);
    await shot(page, "run-7-phone");
    await page.goto("/invoices/runs");
    await expect(page.getByLabel("Work through")).toBeVisible();
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "run-8-phone-bill");
  });
});

test.describe("Priya, a paralegal", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("has no runs to see", async ({ page }) => {
    await page.goto("/invoices/runs");
    await expect(page.getByText("Invoices aren't open to your role")).toBeVisible();
    await page.goto(run);
    await expect(page.getByRole("heading", { name: /^Work through / })).toHaveCount(0);
  });
});
