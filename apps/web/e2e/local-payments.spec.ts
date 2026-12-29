import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible } from "./docs-support";

/*
 * Getting paid (M5, slice 3a), on the local firm: an invoice's payments and Record payment; the payment link and
 * the page a client pays from, by card (declined, then authenticated) and by bank transfer; and the Payments list
 * with its test clock. Named to run after the invoice specs, whose seeded totals it changes.
 *
 * Seeded numbers: ML-2026-0141 is past due, part paid by check with a declined card; ML-2026-0143 is past due;
 * ML-2026-0145 is open.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const payments = (page: Page) => page.getByRole("table", { name: "Payments" });

async function openInvoice(page: Page, number: string) {
  // Straight to the search's address: typing into the box navigates again once it settles, racing the click.
  await page.goto(`/invoices?q=${number}`);
  await expect(page.getByRole("table", { name: "Invoices" }).locator("tbody tr")).toHaveCount(1);
  await page.getByRole("link", { name: number, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
}

/** Opens the invoice's payment page in its own tab, as "Open payment page" does. */
async function openPayPage(page: Page): Promise<Page> {
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open payment page" }).click();
  const pay = await popup;
  await pay.waitForURL(/\/pay\/[A-Za-z0-9_-]{43}$/);
  await expect(pay.getByRole("complementary", { name: "Test mode" })).toContainText("No real money moves");
  return pay;
}

test.describe("getting paid", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("an invoice's payments: what the seed received, then a partial check by Record payment", async ({ page }) => {
    await openInvoice(page, "ML-2026-0141");
    await expect(payments(page)).toContainText("Check 4502");
    await expect(payments(page)).toContainText("$5,000.00");
    await expect(payments(page)).toContainText("Card •••• 0002");
    await expect(payments(page)).toContainText("Your card was declined.");
    // Money has been received, so it is corrected, not voided.
    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Issue credit note" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Void invoice" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Revise invoice" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Record payment" }).click();
    const sheet = page.getByRole("dialog", { name: "Record payment" });
    await expect(sheet).toContainText("$8,635.00 due");
    await shot(page, "pay-0-record-payment");
    await sheet.getByLabel("Amount").fill("1,000.00");
    await sheet.getByLabel("Check number").fill("Check 5120");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Record $1,000.00" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Recorded $1,000.00" })).toBeVisible();
    await expect(payments(page)).toContainText("Check 5120");
    await expect(page.getByText("recorded $1,000.00 by check (Check 5120)")).toBeVisible();
    await expect(page.getByText("$7,635.00").first()).toBeVisible();
  });

  test("Record payment keeps a transfer from trust in operating, and offers trust for an advance", async ({ page }) => {
    await openInvoice(page, "ML-2026-0141");
    await page.getByRole("button", { name: "Record payment" }).click();
    const sheet = page.getByRole("dialog", { name: "Record payment" });
    await expect(sheet.getByRole("radiogroup", { name: "Deposit to" }).or(sheet.getByRole("group", { name: "Deposit to" }))).toBeVisible();
    await sheet.getByRole("radio", { name: "From trust" }).click();
    await expect(sheet).toContainText("goes into the operating account");
    await expect(sheet.getByRole("radiogroup", { name: "Deposit to" }).or(sheet.getByRole("group", { name: "Deposit to" }))).toHaveCount(0);
    await sheet.getByLabel("Amount").fill("99,999.00");
    await sheet.getByRole("button", { name: /^Record / }).click();
    await expect(sheet.getByRole("alert")).toContainText("more than the $7,635.00 due");
    await page.keyboard.press("Escape");
  });

  test("a client pays by card from the link: declined, then authenticated, and the receipt stays on the page", async ({ page }) => {
    await openInvoice(page, "ML-2026-0145");
    const pay = await openPayPage(page);
    await expect(pay.getByRole("heading", { name: "Invoice ML-2026-0145" })).toBeVisible();
    await expect(pay.getByRole("link", { name: "Download invoice" })).toBeVisible();
    await expectAccessible(pay);

    const pdf = await pay.request.get(`${pay.url()}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");

    await pay.getByRole("button", { name: /4000 0000 0000 0002/ }).click();
    await pay.getByRole("button", { name: /^Pay \$/ }).click();
    await expect(pay.getByRole("alert").filter({ hasText: "Your card was declined." })).toBeVisible();
    await shot(pay, "pay-1-declined");

    await pay.getByRole("button", { name: /4000 0000 0000 3220/ }).click();
    await pay.getByRole("button", { name: /^Pay \$/ }).click();
    const bank = pay.getByRole("dialog", { name: "Confirm this payment" });
    await expect(bank).toBeVisible();
    await shot(pay, "pay-2-authenticate");
    await bank.getByRole("button", { name: "Complete authentication" }).click();
    await expect(pay.getByTestId("pay-paid")).toContainText("Paid in full");
    await expect(pay.getByTestId("pay-paid")).toContainText("Card •••• 3220");
    await shot(pay, "pay-3-receipt");
    await expectAccessible(pay);

    // The firm sees it: paid, with Stripe's fee charged to operating, and the declined attempt kept.
    await page.reload();
    await expect(payments(page)).toContainText("Card •••• 3220");
    await expect(payments(page)).toContainText("from operating");
    await expect(payments(page)).toContainText("Your card was declined.");
    await expect(page.getByText("The client opened the payment page")).toBeVisible();
    await shot(page, "pay-4-invoice-payments");
    await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  });

  test("a bank transfer processes for three business days, then settles on the test clock", async ({ page }) => {
    await openInvoice(page, "ML-2026-0143");
    const pay = await openPayPage(page);
    await pay.getByRole("radio", { name: "Bank transfer" }).click();
    await pay.getByRole("button", { name: "Pay $2,020.10 by bank transfer" }).click();
    await expect(pay.getByTestId("pay-processing")).toContainText("Payment on its way");
    await shot(pay, "pay-5-bank-processing");

    await page.goto("/invoices/payments");
    const row = payments(page).locator("tbody tr").filter({ hasText: "ML-2026-0143" }).filter({ hasText: "Bank transfer" });
    await expect(row).toContainText("Processing");
    await shot(page, "pay-6-payments-list");
    await expectAccessible(page);
    await page.getByRole("button", { name: "Advance 1 week" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 bank transfer settled" })).toBeVisible();
    await expect(row).toContainText("Succeeded");

    await pay.reload();
    await expect(pay.getByTestId("pay-paid")).toContainText("Paid in full");
  });

  test("a link that isn't one says so and shows nothing", async ({ page }) => {
    await page.goto(`/pay/${"x".repeat(43)}`);
    await expect(page.getByRole("heading", { name: "This payment link isn't valid" })).toBeVisible();
  });
});

test.describe("who sees payments", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("a paralegal sees no payments", async ({ page }) => {
    await page.goto("/invoices/payments");
    await expect(page.getByRole("table", { name: "Payments" })).toHaveCount(0);
  });
});
