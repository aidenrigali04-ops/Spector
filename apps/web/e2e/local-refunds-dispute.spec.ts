import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Disputes (M5, slice 4d), on the local firm: Bellhaven pays with the test card its bank disputes. Dana answers one with
 * a file and wins it a week later on the test clock; she accepts the other, and the client pays that invoice again.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const CLIENT = "dispute@bellhaven.example";

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const total = (page: Page, label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const payments = (page: Page) => page.getByRole("table", { name: "Payments" });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function payByCard(pay: Page, card: RegExp, amount: string) {
  await pay.getByRole("button", { name: card }).click();
  await pay.getByRole("button", { name: `Pay ${amount}` }).click();
  await expect(pay.getByTestId("pay-paid")).toBeVisible();
}

/** A finalized Bellhaven invoice for one expense, paid with the card its bank disputes. */
async function disputed(page: Page, description: string, amount: string): Promise<{ url: string; payUrl: string; number: string }> {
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
  await page.getByRole("textbox", { name: "Line 1 amount each" }).fill(amount.replace(/[$,]/g, ""));
  await review.click();
  await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
  const url = page.url();
  const number = ((await page.getByRole("button", { name: /copy invoice number$/ }).textContent()) ?? "").trim();
  const popup = page.waitForEvent("popup");
  const open = page.getByRole("button", { name: "Open payment page" });
  await expectHydrated(open);
  await open.click();
  const pay = await popup;
  await pay.waitForURL(/\/pay\/[A-Za-z0-9_-]{43}$/);
  const payUrl = pay.url();
  await payByCard(pay, /4000 0000 0000 0259/, amount);
  await pay.close();
  return { url, payUrl, number };
}

test.describe.configure({ mode: "serial" });

let won = { url: "", payUrl: "", number: "" };
let lost = { url: "", payUrl: "", number: "" };

test.describe("Dana answers a client's bank", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("a disputed payment says so on its invoice and in Payments, and can't be refunded", async ({ page }) => {
    won = await disputed(page, "Dispute spec: expert's fee", "$1,000.00");
    await page.goto(won.url);
    const notice = page.getByRole("alert").filter({ hasText: "The client's bank disputed a $1,000.00 payment" });
    await expect(notice).toContainText("The cardholder says they didn't make this payment.");
    await expect(notice).toContainText("Answer by");
    await expect(payments(page).getByText("Disputed", { exact: true })).toBeVisible();
    await expect(payments(page).getByText("Dispute fee $15.00, from operating")).toBeVisible();
    await expect(payments(page).getByRole("button", { name: /^Refund / })).toHaveCount(0);
    // The invoice stays paid while the bank decides.
    await expect(total(page, "Amount due")).toHaveText("$0.00");
    await expectAccessible(page);
    await shot(page, "dispute-1-invoice");

    await page.goto("/invoices/payments");
    const waiting = page.getByRole("alert").filter({ hasText: "A client's bank disputed a $1,000.00 payment" });
    await expect(waiting.getByRole("link", { name: `Open ${won.number}` })).toBeVisible();
    const filter = page.getByRole("radio", { name: "Disputed" });
    await expectHydrated(filter);
    await filter.click();
    await expect(payments(page).locator("tbody tr")).toHaveCount(1);
    await expect(payments(page)).toContainText("Answer the client's bank by");
    await expectAccessible(page);
    await shot(page, "dispute-2-payments");
  });

  test("one answer goes to the bank, with a file, and the firm keeps the money a week later", async ({ page }) => {
    await page.goto(won.url);
    const respond = page.getByRole("button", { name: "Respond" });
    await expectHydrated(respond);
    await respond.click();
    const sheet = page.getByRole("dialog", { name: "Respond to the dispute" });
    const answer = sheet.getByRole("textbox", { name: "Your answer" });
    // Dates and amounts to start from, and nothing about the work.
    await expect(answer).toHaveValue(new RegExp(`issued invoice ${won.number} for \\$1,000\\.00`));
    await expect(answer).toHaveValue(/with the card ending 0259/);
    await expect(answer).not.toHaveValue(/expert/);
    await expect(sheet.getByRole("checkbox", { name: "Send the invoice's PDF too" })).not.toBeChecked();
    const files = sheet.getByLabel(/^Files/);
    await files.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
    await expect(sheet.getByRole("alert")).toContainText("notes.txt: The bank takes a PDF, JPEG or PNG.");
    await files.setInputFiles({ name: "Receipt email.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(1_400_000, 32)]) });
    await expect(sheet.getByRole("list", { name: "Files to send" })).toContainText("Receipt email.pdf");
    await sheet.getByRole("checkbox", { name: "Send the invoice's PDF too" }).click();
    await expectAccessible(page);
    await shot(page, "dispute-3-respond");
    await sheet.getByRole("button", { name: "Send to the bank" }).click();
    await expect(toast(page, "Answer sent to the client's bank")).toBeVisible();

    await expect(page.getByText("The client's bank is deciding on a $1,000.00 payment")).toBeVisible();
    await expect(page.getByText("Dana Okafor answered the dispute with 2 files")).toBeVisible();
    const see = page.getByRole("button", { name: "See the answer" });
    await see.click();
    const sent = page.getByRole("dialog", { name: "Answer to the bank" });
    await expect(sent.getByRole("link", { name: `Invoice ${won.number}.pdf` })).toBeVisible();
    const file = await page.request.get(new URL((await sent.getByRole("link", { name: "Receipt email.pdf" }).getAttribute("href"))!, page.url()).toString());
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toBe("application/pdf");
    await expectAccessible(page);
    await shot(page, "dispute-4-answer");

    await page.goto("/invoices/payments");
    const week = page.getByRole("button", { name: "Advance 1 week" });
    await expectHydrated(week);
    await week.click();
    await expect(toast(page, "Billing clock moved.")).toBeVisible();
    await page.goto(won.url);
    await expect(payments(page).getByText("Dispute won")).toBeVisible();
    await expect(payments(page).getByRole("button", { name: /^Refund the \$1,000\.00 payment/ })).toBeVisible();
    await expect(page.getByText("The client's bank decided for the firm: the $1,000.00 stays paid")).toBeVisible();
    await expect(total(page, "Amount due")).toHaveText("$0.00");
    await shot(page, "dispute-5-won");
  });

  test("an accepted dispute gives the money back: the invoice is owed again, and the client pays it", async ({ page }) => {
    lost = await disputed(page, "Dispute spec: filing fees", "$400.00");
    await page.goto(lost.url);
    const accept = page.getByRole("button", { name: "Accept dispute" });
    await expectHydrated(accept);
    await accept.click();
    const dialog = page.getByRole("dialog", { name: "Accept the dispute?" });
    await expect(dialog).toContainText("The client keeps the $400.00 and this invoice is owed again.");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Accept dispute" }).click();
    await expect(page.getByText("The client's bank took back $400.00", { exact: true }).first()).toBeVisible();
    await expect(total(page, "Taken back by the client's bank")).toHaveText("−$400.00");
    await expect(total(page, "Amount due")).toHaveText("$400.00");
    await expect(payments(page).getByText("Dispute lost")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "dispute-6-lost");

    await page.goto(lost.payUrl);
    await expect(page.getByTestId("pay-amount")).toHaveText("$400.00");
    await expect(page.getByText("Returned to you by your bank")).toBeVisible();
    await expectAccessible(page);
    await shot(page, "dispute-7-pay-page");
    await payByCard(page, /4242 4242 4242 4242/, "$400.00");
    await expect(page.getByTestId("pay-paid")).toContainText("Returned by your bank");
  });
});

test.describe("On a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("the notice and the answer fit", async ({ page }) => {
    const again = await disputed(page, "Dispute spec: transcript", "$50.00");
    await page.goto(again.url);
    const respond = page.getByRole("button", { name: "Respond" });
    await expectHydrated(respond);
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "dispute-8-phone");
    await respond.click();
    await expect(page.getByRole("dialog", { name: "Respond to the dispute" })).toBeVisible();
    expect(await fitsAcross(page)).toBe(true);
    await expectAccessible(page);
    await shot(page, "dispute-9-phone-answer");
    // Leaves the firm's books as they were: the money goes back, and this invoice is written off.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Accept dispute" }).click();
    await page.getByRole("dialog", { name: "Accept the dispute?" }).getByRole("button", { name: "Accept dispute" }).click();
    await expect(total(page, "Amount due")).toHaveText("$50.00");
    const more = page.getByRole("button", { name: "More", exact: true });
    await more.click();
    await page.getByRole("menuitem", { name: "Void invoice" }).click();
    await page.getByRole("dialog", { name: "Void invoice" }).getByRole("textbox", { name: "Reason" }).fill("Written off after the dispute");
    await page.getByRole("dialog", { name: "Void invoice" }).getByRole("button", { name: "Void invoice" }).click();
    await expect(page.getByText("Voided", { exact: true })).toBeVisible();
  });
});
