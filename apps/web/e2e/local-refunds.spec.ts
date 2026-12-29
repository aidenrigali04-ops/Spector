import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Giving money back (M5, slice 4b), on the local firm: a client pays by card and Dana refunds part of it with a credit
 * note, then the rest while they still owe it; they pay again, with the test card whose refunds fail, and a credit note
 * on the paid invoice gives some back; the bank refuses it, and Dana records the check she sent. Named to run after
 * the billing specs whose seeded totals and next number it would change.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const PORT = process.env.SPECTOR_E2E_PORT ?? "3100";
const MAIL = join(process.env.SPECTOR_E2E_DATA_DIR ?? join(process.cwd(), ".spector-data", `e2e-${PORT}`), "sent-email");
const CLIENT = "refunds@bellhaven.example";

const mails = (): { kind: string; to: { address: string }[]; subject: string; text: string }[] => {
  try {
    return readdirSync(MAIL)
      .filter((n) => n.endsWith(".json"))
      .map((n) => JSON.parse(readFileSync(join(MAIL, n), "utf8")))
      .filter((m) => m.kind === "refund" && m.to.some((t: { address: string }) => t.address === CLIENT));
  } catch {
    return [];
  }
};
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const payments = (page: Page) => page.getByRole("table", { name: "Payments" });
const row = (page: Page, text: string | RegExp) => payments(page).locator("tbody tr").filter({ hasText: text });
/** A figure beside its label in the invoice's totals. */
const total = (page: Page, label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

async function payByCard(pay: Page, card: RegExp, amount: string) {
  await pay.getByRole("button", { name: card }).click();
  await pay.getByRole("button", { name: `Pay ${amount}` }).click();
  await expect(pay.getByTestId("pay-paid")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

let invoiceUrl = "";
let payUrl = "";
let number = "";

test.describe("Dana gives money back", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("part of a card payment, with a credit note: the invoice stays settled and the client is told", async ({ page }) => {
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
    await page.getByRole("textbox", { name: "Line 1 description" }).fill("Refund spec: expert's fee");
    await page.getByRole("textbox", { name: "Line 1 amount each" }).fill("1000");
    await expect(page.getByTestId("invoice-total")).toHaveText("$1,000.00");
    await review.click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
    invoiceUrl = page.url();
    number = ((await page.getByRole("button", { name: /copy invoice number$/ }).textContent()) ?? "").trim();

    const popup = page.waitForEvent("popup");
    const open = page.getByRole("button", { name: "Open payment page" });
    await expectHydrated(open);
    await open.click();
    const pay = await popup;
    await pay.waitForURL(/\/pay\/[A-Za-z0-9_-]{43}$/);
    payUrl = pay.url();
    await payByCard(pay, /4242 4242 4242 4242/, "$1,000.00");

    await page.reload();
    const refund = page.getByRole("button", { name: "Refund the $1,000.00 payment, Card •••• 4242" });
    await expectHydrated(refund);
    await refund.click();
    const sheet = page.getByRole("dialog", { name: "Refund payment" });
    await expect(sheet).toContainText("$1,000.00 left to refund");
    await expect(sheet).toContainText("card fee isn't returned");
    const amount = sheet.getByRole("textbox", { name: "Amount" });
    await expect(amount).toHaveValue("1,000.00");
    await amount.fill("1,000.01");
    await sheet.getByRole("button", { name: "Refund $1,000.01" }).click();
    await expect(sheet.getByRole("alert")).toContainText("$1,000.00 left to refund");
    await amount.fill("250");
    await expect(sheet).toContainText("A credit note for $250.00 goes with the refund");
    await shot(page, "refund-1-sheet");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Refund $250.00" }).click();
    await expect(toast(page, "$250.00 refunded")).toBeVisible();

    await expect(row(page, "Refund · Card •••• 4242")).toContainText("−$250.00");
    await expect(row(page, "Refund · Card •••• 4242")).toContainText("Refunded");
    await expect(payments(page).getByText("Partly refunded")).toBeVisible();
    await expect(total(page, "Amount paid")).toHaveText("$1,000.00");
    await expect(total(page, "Refunded")).toHaveText("−$250.00");
    await expect(total(page, "Credit notes")).toHaveText("−$250.00");
    await expect(total(page, "Amount due")).toHaveText("$0.00");
    await expect(page.getByText(/refunded \$250\.00 by card •••• 4242/)).toBeVisible();
    // The money has gone, so its credit note stands.
    await page.getByRole("button", { name: `Actions for ${number}-CN-01` }).click();
    await expect(page.getByRole("menuitem", { name: "Download PDF" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Void credit note" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expectAccessible(page);
    await shot(page, "refund-2-invoice");

    const [mail] = mails();
    expect(mail!.subject).toContain(`$250.00 on invoice ${number}`);
    expect(mail!.text).toContain(`Credit note: ${number}-CN-01`);

    await pay.reload();
    await expect(pay.getByRole("region", { name: "Refund" })).toContainText("$250.00");
    await expectAccessible(pay);
    await shot(pay, "refund-3-pay-page");
  });

  test("the rest, while they still owe it: the invoice opens again, and they pay it", async ({ page }) => {
    await page.goto(invoiceUrl);
    const refund = page.getByRole("button", { name: "Refund the $1,000.00 payment, Card •••• 4242" });
    await expectHydrated(refund);
    await refund.click();
    const sheet = page.getByRole("dialog", { name: "Refund payment" });
    await sheet.getByRole("radio", { name: "Yes, they still owe it" }).click();
    await expect(sheet).toContainText("The invoice asks for $750.00 again");
    await sheet.getByRole("button", { name: "Refund $750.00" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Say why it is refunded.");
    await sheet.getByRole("textbox", { name: "Reason" }).fill("Paid from the wrong card");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Refund $750.00" }).click();
    await expect(toast(page, "$750.00 refunded")).toBeVisible();
    await expect(total(page, "Amount due")).toHaveText("$750.00");
    await expect(payments(page).getByRole("button", { name: /^Refund / })).toHaveCount(0);

    await page.goto(payUrl);
    await expect(page.getByTestId("pay-amount")).toHaveText("$750.00");
    await expect(page.getByText("Paid from the wrong card")).toHaveCount(0);
    await payByCard(page, /4000 0000 0000 5126/, "$750.00");
  });

  test("a credit note on the paid invoice gives money back; the bank refuses it, and Dana records the check", async ({ page }) => {
    await page.goto(invoiceUrl);
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Issue credit note" }).click();
    const sheet = page.getByRole("dialog", { name: "Issue credit note" });
    await expect(sheet).toContainText("nothing owed");
    await sheet.getByRole("textbox", { name: /Another amount/ }).fill("Goodwill credit");
    await sheet.getByRole("textbox", { name: "Amount", exact: true }).fill("5000");
    await sheet.getByRole("button", { name: "Issue credit note for $5,000.00" }).click();
    await expect(sheet.getByRole("alert")).toContainText("more than this invoice can give back: $750.00");
    await sheet.getByRole("textbox", { name: "Amount", exact: true }).fill("100");
    await expect(sheet.getByRole("region", { name: "What to do with the $100.00 already paid" })).toContainText("Card •••• 5126");
    await shot(page, "refund-4-credit-note");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Issue credit note for $100.00" }).click();
    await expect(toast(page, `${number}-CN-02 issued and emailed. Refund of $100.00 is on its way`)).toBeVisible();
    await expect(row(page, "Refund · Card •••• 5126")).toContainText("On its way");

    await page.goto("/invoices/payments");
    const week = page.getByRole("button", { name: "Advance 1 week" });
    await expectHydrated(week);
    await week.click();
    await expect(toast(page, "Billing clock moved.")).toBeVisible();
    await page.getByRole("radio", { name: "Refunded" }).click();
    await expect(row(page, "Card •••• 5126")).toContainText("A refund of $100.00 didn't go through");
    await expectAccessible(page);
    await shot(page, "refund-5-payments");

    await page.goto(invoiceUrl);
    const failed = page.getByRole("alert").filter({ hasText: "A refund of $100.00 didn't go through" });
    await expect(failed).toContainText("The client is still owed this money");
    const record = failed.getByRole("button", { name: "Record how you sent it" });
    await expectHydrated(record);
    await shot(page, "refund-6-failed");
    await record.click();
    const sent = page.getByRole("dialog", { name: "Record a refund you sent" });
    await sent.getByRole("textbox", { name: "Check number" }).fill("2201");
    await expectAccessible(page);
    await sent.getByRole("button", { name: "Record refund" }).click();
    await expect(failed).toHaveCount(0);
    await expect(row(page, "Refund · Check · 2201")).toContainText("Refunded");
    await expect(total(page, "Amount due")).toHaveText("$0.00");
    await expectAccessible(page);
    await shot(page, "refund-7-recorded");
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("the refund sheet fits and nothing scrolls sideways", async ({ page }) => {
    await page.goto(invoiceUrl);
    const refund = page.getByRole("button", { name: /^Refund the \$750\.00 payment/ });
    await expectHydrated(refund);
    await refund.click();
    const sheet = page.getByRole("dialog", { name: "Refund payment" });
    await expect(sheet.getByRole("button", { name: "Refund $650.00" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectAccessible(page);
    await shot(page, "refund-8-phone");
  });
});
