import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, expectAccessible, expectHydrated, RIDGEWAY } from "./docs-support";

/*
 * Sending invoices by email, reminders and receipts (M5, slice 3b), as local mode's seeded firm uses them. Local
 * mode writes each email to `<data dir>/sent-email` instead of a mail server, and this spec reads them there.
 * Named to run after the other billing specs: it moves the firm's test clock forward by weeks.
 *
 *   Dana (owner)  finalizes a bill and sends it in one go, reading the email first; turns reminders on; the
 *                 client pays from the link in the email and gets a receipt; nothing more is sent after that
 *   Sam           (attorney) isn't offered the firm's reminder settings
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const PORT = process.env.SPECTOR_E2E_PORT ?? "3100";
const MAIL = join(process.env.SPECTOR_E2E_DATA_DIR ?? join(process.cwd(), ".spector-data", `e2e-${PORT}`), "sent-email");
const CLIENT = "accounts@ridgeway-holdings.example";
const NOTE = "Thank you for the quick turnaround on the disclosure schedules.";

interface Mail {
  kind: string;
  at: string;
  to: { address: string }[];
  replyTo: string | null;
  subject: string;
  text: string;
  attachments: { filename: string; bytes: number }[];
}
const allMail = (): Mail[] => {
  try {
    return readdirSync(MAIL)
      .filter((n) => n.endsWith(".json"))
      .map((n) => JSON.parse(readFileSync(join(MAIL, n), "utf8")) as Mail)
      .sort((a, b) => a.at.localeCompare(b.at));
  } catch {
    return [];
  }
};
/** The emails to this spec's own client. */
const mails = (): Mail[] => allMail().filter((m) => m.to.some((t) => t.address === CLIENT));
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

test.describe.configure({ mode: "serial" });

let invoiceUrl = "";
let payUrl = "";

test.describe("Dana bills by email", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("Finalize and send: the email is read before it goes, and arrives with the PDF and the pay link", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: `${RIDGEWAY} · ${ACQUISITION.name}` }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));

    if ((await page.getByRole("textbox", { name: "Recipient 1 email" }).count()) === 0) await page.getByRole("button", { name: "Add recipient" }).click();
    await page.getByRole("textbox", { name: "Recipient 1 name" }).fill("Ridgeway accounts");
    await page.getByRole("textbox", { name: "Recipient 1 email" }).fill(CLIENT);
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Time" }).click();
    await page.getByRole("textbox", { name: "Line 1 description" }).fill("Send spec: review of the disclosure schedules");
    await page.getByRole("textbox", { name: "Line 1 hours" }).fill("2");
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("400");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

    await page.getByRole("button", { name: "Review invoice" }).click();
    const review = page.getByRole("dialog", { name: "Review invoice" });
    await shot(page, "send-0-finalize-and-send");
    await review.getByRole("button", { name: "Finalize and send…" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\?send=1$/);
    invoiceUrl = page.url().replace("?send=1", "");

    const send = page.getByRole("dialog", { name: "Send invoice" });
    await expect(send).toContainText(`Ridgeway accounts <${CLIENT}>`);
    await expect(send.getByTestId("email-preview")).toContainText("$800.00");
    await expect(send.getByTestId("email-preview")).toContainText(/\/pay\/[A-Za-z0-9_-]{43}/);
    await send.getByRole("textbox", { name: /Add a note/ }).fill(NOTE);
    await expect(send.getByTestId("email-preview")).toContainText(NOTE);
    await shot(page, "send-1-dialog");
    await expectAccessible(page);
    await send.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: `Invoice sent to ${CLIENT}` })).toBeVisible();
    await expect(page.getByText(`sent it by email to ${CLIENT}`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Send again" })).toBeVisible();
    await shot(page, "send-2-sent");

    const [mail] = mails();
    expect(mail).toBeDefined();
    expect(mail!.kind).toBe("invoice");
    expect(mail!.subject).toMatch(/^Invoice ML-\d{4}-\d{4} from Marrow & Lisle LLP/);
    expect(mail!.text).toContain(NOTE);
    expect(mail!.text).toContain("$800.00");
    expect(mail!.attachments).toHaveLength(1);
    expect(mail!.attachments[0]!.filename).toMatch(/\.pdf$/);
    expect(mail!.attachments[0]!.bytes).toBeGreaterThan(1000);
    expect(mail!.replyTo).toBeTruthy();
    payUrl = mail!.text.match(/https?:\/\/\S+\/pay\/[A-Za-z0-9_-]{43}/)![0];
  });

  test("reminders are the firm's to switch on, and one goes three days before the due date", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices/payments");
    const reminders = page.getByRole("region", { name: "Payment reminders" });
    const on = reminders.getByRole("switch", { name: "Send payment reminders" });
    await expectHydrated(on);
    await expect(on).not.toBeChecked();
    await on.click();
    await expect(reminders.getByRole("checkbox", { name: "3 days before it is due" })).toBeChecked();
    await shot(page, "send-3-reminders");
    await expectAccessible(page);
    await reminders.getByRole("button", { name: "Save reminders" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Reminders saved." })).toBeVisible();

    // A bill in dispute is left alone: its reminders are paused, and said so on the invoice.
    await page.goto("/invoices?q=ML-2026-0144");
    await page.getByRole("link", { name: "ML-2026-0144", exact: true }).click();
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Pause reminders" }).click();
    await expect(page.getByText("Reminders are paused for this invoice")).toBeVisible();
    await expect(page.getByText("Dana Okafor paused reminders for this invoice")).toBeVisible();
    await shot(page, "send-3b-paused");
    await expectAccessible(page);
    await page.goto("/invoices/payments");
    await expectHydrated(page.getByRole("button", { name: "Advance 1 week" }));

    // Net 30: four weeks on is two days before it is due, so the "3 days before" reminder has come up.
    for (let week = 0; week < 4; week += 1) {
      await page.getByRole("button", { name: "Advance 1 week" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Billing clock moved." }).last()).toBeVisible();
      await expect(page.getByRole("button", { name: "Advance 1 week" })).toBeEnabled();
    }
    await expect.poll(() => mails().filter((m) => m.kind === "reminder").length).toBe(1);
    const reminder = mails().find((m) => m.kind === "reminder")!;
    expect(reminder.subject).toMatch(/^Reminder: invoice ML-\d{4}-\d{4}/);
    expect(reminder.text).toContain(payUrl);
    // A reply to a reminder reaches whoever sent the invoice.
    expect(reminder.replyTo).toBe(mails()[0]!.replyTo);
    // The paused invoice's client heard nothing, though its due date came and went.
    expect(allMail().filter((m) => m.subject.includes("ML-2026-0144"))).toHaveLength(0);
    expect(allMail().filter((m) => m.subject.includes("ML-2026-0145")).length).toBeGreaterThan(0);

    await page.goto(invoiceUrl);
    await expect(page.getByText(/A reminder was sent \(3 days before the due date\)/)).toBeVisible();
    await shot(page, "send-4-reminder-history");
  });

  test("the client pays from the emailed link and is sent a receipt; no reminder follows", async ({ page, browser }) => {
    const client = await browser.newContext({ storageState: undefined });
    const pay = await client.newPage();
    await pay.goto(payUrl);
    await expect(pay.getByRole("heading", { name: /^Invoice ML-/ })).toBeVisible();
    await pay.getByRole("button", { name: /4242 4242 4242 4242/ }).click();
    await pay.getByRole("button", { name: /^Pay \$/ }).click();
    await expect(pay.getByTestId("pay-paid")).toContainText("Paid in full");
    await client.close();

    // The receipt follows the payment at once.
    await expect.poll(() => mails().filter((m) => m.kind === "receipt").length).toBe(1);
    const receipt = mails().find((m) => m.kind === "receipt")!;
    expect(receipt.subject).toMatch(/^Receipt from Marrow & Lisle LLP: \$800\.00 received on invoice ML-/);
    expect(receipt.text).toContain("$800.00");
    expect(receipt.text).toContain("Paid by: Card ending 4242");
    // The due day and a week past it go by: a paid invoice is not chased.
    await page.goto("/invoices/payments");
    const week = page.getByRole("button", { name: "Advance 1 week" });
    await expectHydrated(week);
    await week.click();
    await expect(page.getByRole("status").filter({ hasText: "Billing clock moved." })).toBeVisible();
    await week.click();
    await expect(page.getByRole("status").filter({ hasText: "Billing clock moved." }).last()).toBeVisible();
    expect(mails().filter((m) => m.kind === "reminder")).toHaveLength(1);

    await page.goto(invoiceUrl);
    await expect(page.getByText(/A receipt for \$800\.00 was sent to/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Send again|Send invoice/ })).toHaveCount(0);
    await shot(page, "send-5-paid-receipt");
    await expectAccessible(page);
  });
});

test.describe("Sam", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("an attorney isn't offered the firm's reminder settings", async ({ page }) => {
    await page.goto("/invoices/payments");
    await expect(page.getByRole("heading", { name: "Payments" }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Payment reminders" })).toHaveCount(0);
  });
});
