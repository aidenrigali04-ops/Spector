import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Client credit (M5, slice 4c), on the local firm: Dana credits a paid invoice and keeps the money as the client's
 * credit; their next invoice uses it when it is finalized, and the client's page says so; voiding that invoice gives
 * the credit back, and Dana refunds it by check. It uses up the credit it makes, so the specs after it start level.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const CLIENT = "credit@bellhaven.example";

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
/** A figure beside its label in the invoice's totals. */
const total = (page: Page, label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const credits = (page: Page) => page.getByRole("table", { name: "Client credit" });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** A Bellhaven draft for one expense, with its review open. */
async function reviewInvoice(page: Page, description: string, amount: string) {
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
  if ((await page.getByRole("textbox", { name: "Recipient 1 email" }).count()) === 0) await page.getByRole("button", { name: "Add recipient" }).click();
  await page.getByRole("textbox", { name: "Recipient 1 name" }).fill("Bellhaven accounts");
  await page.getByRole("textbox", { name: "Recipient 1 email" }).fill(CLIENT);
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("menuitem", { name: "Expense" }).click();
  await page.getByRole("textbox", { name: "Line 1 description" }).fill(description);
  await page.getByRole("textbox", { name: "Line 1 amount each" }).fill(amount);
  await review.click();
  return page.getByRole("dialog", { name: "Review invoice" });
}

async function finalized(page: Page): Promise<{ url: string; number: string }> {
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  return { url: page.url(), number: ((await page.getByRole("button", { name: /copy invoice number$/ }).textContent()) ?? "").trim() };
}

async function fromMenu(page: Page, item: string) {
  const more = page.getByRole("button", { name: "More", exact: true });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: item }).click();
}

test.describe.configure({ mode: "serial" });

let first = { url: "", number: "" };
let second = { url: "", number: "" };

test.describe("Dana keeps a client's money as credit", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("a credit note on a paid invoice keeps $300.00 for the next one", async ({ page }) => {
    const review = await reviewInvoice(page, "Credit spec: expert's fee", "1000");
    await expect(review.getByText("Client's credit")).toHaveCount(0);
    await review.getByRole("button", { name: "Finalize invoice" }).click();
    first = await finalized(page);

    const record = page.getByRole("button", { name: "Record payment" });
    await expectHydrated(record);
    await record.click();
    const paid = page.getByRole("dialog", { name: "Record payment" });
    await paid.getByLabel("Check number").fill("7741");
    await paid.getByRole("button", { name: "Record $1,000.00" }).click();
    await expect(toast(page, "Recorded $1,000.00")).toBeVisible();
    // The page has caught up before its menu is opened.
    await expect(total(page, "Amount due")).toHaveText("$0.00");

    await fromMenu(page, "Issue credit note");
    const sheet = page.getByRole("dialog", { name: "Issue credit note" });
    await sheet.getByRole("textbox", { name: /Another amount/ }).fill("The expert billed fewer hours");
    await sheet.getByRole("textbox", { name: "Amount", exact: true }).fill("300");
    const returned = sheet.getByRole("region", { name: "What to do with the $300.00 already paid" });
    await expect(returned.getByRole("textbox", { name: /^Check number for the refund/ })).toBeVisible();
    await returned.getByRole("radio", { name: "Keep it as their credit" }).click();
    await expect(returned).toContainText("stays in operating");
    await expect(returned.getByRole("textbox")).toHaveCount(0);
    await shot(page, "credit-1-keep");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Issue credit note for $300.00" }).click();
    await expect(toast(page, `${first.number}-CN-01 issued`)).toBeVisible();

    await expect(total(page, "Kept as credit")).toHaveText("−$300.00");
    await expect(total(page, "Amount due")).toHaveText("$0.00");
    await expect(page.getByText(`issued credit note ${first.number}-CN-01 for $300.00, with $300.00 kept as credit`)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "credit-2-invoice");

    await page.goto("/invoices/payments");
    const kept = credits(page).locator("tbody tr").filter({ hasText: first.number });
    await expect(kept).toContainText("$300.00");
    await expect(kept).toContainText(BELLHAVEN);
    await expect(kept).toContainText("Any matter");
    await expectAccessible(page);
    await shot(page, "credit-3-payments");
  });

  test("their next invoice uses it, and the client sees what it paid", async ({ page }) => {
    const review = await reviewInvoice(page, "Credit spec: filing fees", "500");
    await expect(review).toContainText("It is used when you finalize.");
    await expect(review.getByText("−$300.00")).toBeVisible();
    await expect(review.getByText("$200.00", { exact: true })).toBeVisible();
    await shot(page, "credit-4-review");
    await expectAccessible(page);
    await review.getByRole("button", { name: "Finalize invoice" }).click();
    second = await finalized(page);
    await expect(total(page, "Paid by the client's credit")).toHaveText("$300.00");
    await expect(total(page, "Amount due")).toHaveText("$200.00");
    await expect(page.getByText("The client's credit paid $300.00 of it")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "credit-5-used");

    const popup = page.waitForEvent("popup");
    const open = page.getByRole("button", { name: "Open payment page" });
    await expectHydrated(open);
    await open.click();
    const pay = await popup;
    await expect(pay.getByTestId("pay-amount")).toHaveText("$200.00");
    await expect(pay.getByText("Paid by your credit")).toBeVisible();
    await expectAccessible(pay);
    await shot(pay, "credit-6-pay-page");

    await page.goto("/invoices/payments");
    await expect(page.getByRole("radio", { name: "Refunded" })).toBeVisible();
    await expect(credits(page)).toHaveCount(0);
  });

  test("voiding that invoice gives the credit back, and Dana refunds it by check", async ({ page }) => {
    await page.goto(second.url);
    await fromMenu(page, "Void invoice");
    const dialog = page.getByRole("dialog", { name: "Void invoice" });
    await expect(dialog).toContainText("The $300.00 of credit it used goes back to the client's credit.");
    await dialog.getByRole("textbox", { name: "Reason" }).fill("Filed by another firm");
    await dialog.getByRole("button", { name: "Void invoice" }).click();
    await expect(page.getByText("$300.00 went back to the client's credit")).toBeVisible();

    await page.goto("/invoices/payments");
    const refund = page.getByRole("button", { name: `Refund ${BELLHAVEN}'s $300.00 credit from ${first.number}` });
    await expectHydrated(refund);
    await refund.click();
    const sheet = page.getByRole("dialog", { name: "Refund credit" });
    await sheet.getByRole("button", { name: "Refund $300.00" }).click();
    await expect(sheet.getByText("Say why it is refunded.")).toBeVisible();
    await sheet.getByRole("textbox", { name: "Amount" }).fill("300.01");
    await sheet.getByRole("textbox", { name: "Reason" }).fill("The matter is closing");
    await sheet.getByRole("button", { name: "Refund $300.01" }).click();
    await expect(sheet.getByText("This credit has $300.00 left.")).toBeVisible();
    await sheet.getByRole("textbox", { name: "Amount" }).fill("100");
    await sheet.getByRole("textbox", { name: "Check number" }).fill("2202");
    await shot(page, "credit-7-refund");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Refund $100.00" }).click();
    await expect(toast(page, "$100.00 refunded")).toBeVisible();
    await expect(credits(page)).toContainText("$200.00");
    await expect(credits(page)).toContainText("of $300.00");
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("the client credit list and its refund fit, and the rest goes back", async ({ page }) => {
    await page.goto("/invoices/payments");
    const refund = page.getByRole("button", { name: `Refund ${BELLHAVEN}'s $200.00 credit from ${first.number}` });
    await expectHydrated(refund);
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "credit-8-phone");
    await refund.click();
    const sheet = page.getByRole("dialog", { name: "Refund credit" });
    await sheet.getByRole("textbox", { name: "Reason" }).fill("The matter is closing");
    expect(await fitsAcross(page)).toBe(true);
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Refund $200.00" }).click();
    await expect(toast(page, "$200.00 refunded")).toBeVisible();
    await expect(credits(page)).toHaveCount(0);
  });
});
