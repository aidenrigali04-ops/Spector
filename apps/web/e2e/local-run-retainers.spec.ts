import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Retainer requests (M5, slice 5c), as local mode's seeded firm uses them. Two are there: the lease's, paid by check, and
 * the contract dispute's, still waiting.
 *
 *   Dana (owner)       asks for one on a matter, and one by link; records a check on it; cancels one
 *   the client         (no account) pays by card, and by bank transfer for what is left
 *   Priya (paralegal)  sees none of it
 */

// The seeded firm's ids (packages/db/src/seed-ids.ts), which a spec can't import.
const DISPUTE_ID = "5eed0000-0000-4000-8000-00000000a771";
const DISPUTE = `/matters/${DISPUTE_ID}`;
const billing = (page: Page) => page.getByRole("region", { name: "Billing" });
const list = (page: Page) => page.getByRole("table", { name: "Retainer requests" });
const payments = (page: Page) => page.getByRole("table", { name: "Payments" });
const asking = (page: Page) => page.getByRole("dialog", { name: "Request a retainer" });
const said = (page: Page) => page.getByRole("status", { name: "Notifications" });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe.configure({ mode: "serial" });
/** The client's links, as Dana got them. */
let byCard = "";
let byTransfer = "";

test.describe("Dana asks", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("the list says what was asked and what came in, and finds one", async ({ page }) => {
    await page.goto("/invoices/payments");
    await page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Retainers" }).click();
    await expect(list(page).locator("tbody tr")).toHaveCount(2);
    // Late once the specs before this one have moved the simulated clock past its day.
    await expect(list(page).getByRole("row", { name: /\$7,500\.00/ })).toContainText(/Waiting|Late/);
    await expect(list(page).getByRole("row", { name: /\$5,000\.00/ })).toContainText("Paid");
    await expect(page.getByText("in your trust records, not here")).toBeVisible();
    await shot(page, "retainers-1-list");
    await expectAccessible(page);
    const search = page.getByRole("searchbox", { name: "Search retainer requests" });
    await expectHydrated(search);
    await search.fill("bellhaven 7500");
    await expect(list(page).locator("tbody tr")).toHaveCount(1);
  });

  test("on a matter: the amount, the email as it will read, and it goes", async ({ page }) => {
    await page.goto(DISPUTE);
    await expect(billing(page).getByRole("list", { name: "Retainer requests" }).getByRole("listitem")).toHaveCount(1);
    const open = billing(page).getByRole("button", { name: "Request retainer" });
    await expectHydrated(open);
    await open.click();
    await asking(page).getByLabel("Amount").fill("3,000");
    await asking(page).getByLabel("Send to").fill("marcus.hale@example.com");
    await asking(page).getByLabel("Note to the client").fill("For the expert's report.");
    await expect(page.getByTestId("email-preview")).toContainText("$3,000.00 for");
    await shot(page, "retainers-2-ask");
    await expectAccessible(page);
    await asking(page).getByRole("button", { name: "Send request" }).click();
    await expect(said(page)).toContainText("Asked for $3,000.00. Sent to marcus.hale@example.com.");
    const items = billing(page).getByRole("list", { name: "Retainer requests" }).getByRole("listitem");
    await expect(items).toHaveCount(2);
    await items.filter({ hasText: "$3,000.00" }).getByRole("link").click();
    await expect(page).toHaveURL(/\/invoices\/retainers\/[0-9a-f-]{36}$/);
    await expect(page.getByText(/ sent it by email to marcus\.hale@example\.com$/)).toBeVisible();
    await shot(page, "retainers-3-request");
    await expectAccessible(page);
    const popup = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Open payment page" }).click();
    const tab = await popup;
    await expect(tab).toHaveURL(/\/pay\/[\w-]{43}$/);
    byCard = new URL(tab.url()).pathname;
    await tab.close();
  });

  test("with nobody to email, the link is there to copy; a check pays part of it", async ({ page }) => {
    await page.goto("/invoices/retainers");
    const open = page.getByRole("button", { name: "Request retainer" });
    await expectHydrated(open);
    await open.click();
    await asking(page).getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: /Bellhaven.*contract dispute/i }).click();
    await expect(asking(page).getByLabel("Pay by")).not.toHaveValue("");
    await asking(page).getByLabel("Amount").fill("2000");
    await asking(page).getByLabel("Send to").fill("");
    await asking(page).getByRole("button", { name: "Create request" }).click();
    const ready = page.getByRole("dialog", { name: "Retainer request ready" });
    byTransfer = new URL(await ready.getByLabel("Payment link").inputValue()).pathname;
    expect(byTransfer).toMatch(/^\/pay\/[\w-]{43}$/);
    await expectAccessible(page);
    await ready.getByRole("button", { name: "Close" }).last().click();
    await list(page).getByRole("link", { name: /^\$2,000\.00 from/ }).click();
    const record = page.getByRole("button", { name: "Record payment" });
    await expectHydrated(record);
    await record.click();
    const sheet = page.getByRole("dialog", { name: "Record payment" });
    await expect(sheet.getByText("Into trust")).toBeVisible();
    await sheet.getByLabel("Amount").fill("500");
    await sheet.getByLabel("Check number").fill("5120");
    await shot(page, "retainers-4-record");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Record $500.00" }).click();
    await expect(page.getByText("Partly paid")).toBeVisible();
    await expect(page.getByText(/ recorded \$500\.00 by check · 5120, into trust$/)).toBeVisible();
  });
});

test.describe("the client pays", () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 900 } });

  test("by card, exactly what was asked", async ({ page }) => {
    await page.goto(byCard);
    await expect(page.getByTestId("pay-amount")).toHaveText("$3,000.00");
    await expect(page.getByText("holds this money in trust for you")).toBeVisible();
    await expect(page.getByText("For the expert's report.")).toBeVisible();
    await expect(page.getByText("4000 0000 0000 0259")).toHaveCount(0);
    await shot(page, "retainers-5-pay");
    await expectAccessible(page);
    const card = page.getByRole("button", { name: /4242 4242 4242 4242/ });
    await expectHydrated(card);
    await card.click();
    await page.getByRole("button", { name: "Pay $3,000.00" }).click();
    await expect(page.getByTestId("pay-paid")).toContainText("Paid in full");
    await shot(page, "retainers-6-paid");
  });

  test("by bank transfer on a phone, what the check left", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(byTransfer);
    await expect(page.getByTestId("pay-amount")).toHaveText("$1,500.00");
    expect(await fitsAcross(page)).toBe(true);
    const transfer = page.getByRole("radio", { name: "Bank transfer" });
    await expectHydrated(transfer);
    await transfer.click();
    await page.getByRole("button", { name: "Pay $1,500.00 by bank transfer" }).click();
    await expect(page.getByTestId("pay-processing")).toBeVisible();
    await expect(page.getByText("Other ways to pay")).toHaveCount(0);
    await shot(page, "retainers-7-phone");
    await expectAccessible(page);
  });
});

test.describe("Dana sees it come in", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("into trust, with the card's fee the firm's, and cancels the one still waiting", async ({ page }) => {
    await page.goto("/invoices/payments");
    const paid = payments(page).getByRole("row", { name: /\$3,000\.00/ });
    await expect(paid).toContainText("Trust");
    // Stripe's 2.9% and 30 cents, beside the payment and not out of it.
    await expect(paid).toContainText("$87.30");
    await shot(page, "retainers-8-payments");
    await paid.getByRole("link", { name: "Retainer request" }).click();
    await expect(page.getByText("Card fee $87.30, from operating")).toBeVisible();
    await expect(page.getByText(/^A receipt for \$3,000\.00 was sent/)).toBeVisible();
    await page.getByRole("link", { name: "← Retainers" }).click();
    await expect(list(page).getByRole("row", { name: /\$2,000\.00/ })).toContainText("Processing");
    await list(page).getByRole("link", { name: /^\$7,500\.00 from/ }).click();
    const cancel = page.getByRole("button", { name: "Cancel request" });
    await expectHydrated(cancel);
    await cancel.click();
    await page.getByRole("dialog", { name: "Cancel this request?" }).getByRole("button", { name: "Cancel request" }).click();
    // The list is kept, hidden, behind the page: its filter says Canceled too.
    await expect(page.getByText("Canceled", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  });

  test("fits a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/invoices/retainers");
    await expect(list(page).locator("tbody tr")).toHaveCount(4);
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "retainers-9-phone");
    await expectAccessible(page);
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("sees none of it", async ({ page }) => {
    await page.goto("/invoices/retainers");
    await expect(page.getByText("Invoices aren't open to your role")).toBeVisible();
    await expect(list(page)).toHaveCount(0);
  });
});
