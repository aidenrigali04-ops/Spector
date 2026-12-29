import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Correcting an invoice that went out (M5, slice 4a), on the local firm: Dana credits a line, the client's page and
 * email show it, she voids the credit note, then revises the invoice; the old one says what replaced it. Named to
 * run after the other billing specs, whose seeded totals and next number it would change, and before the one that
 * moves the clock.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const PORT = process.env.SPECTOR_E2E_PORT ?? "3100";
const MAIL = join(process.env.SPECTOR_E2E_DATA_DIR ?? join(process.cwd(), ".spector-data", `e2e-${PORT}`), "sent-email");
const CLIENT = "corrections@bellhaven.example";
const REASON = "The settlement work was billed at the wrong rate";

const mails = (): { kind: string; to: { address: string }[]; subject: string; text: string; attachments: { filename: string }[] }[] => {
  try {
    return readdirSync(MAIL)
      .filter((n) => n.endsWith(".json"))
      .map((n) => JSON.parse(readFileSync(join(MAIL, n), "utf8")))
      .filter((m) => m.to.some((t: { address: string }) => t.address === CLIENT));
  } catch {
    return [];
  }
};
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const more = (page: Page) => page.getByRole("button", { name: "More", exact: true });
const fromMenu = async (page: Page, item: string) => {
  await expectHydrated(more(page));
  await more(page).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const creditNotes = (page: Page) => page.getByRole("table", { name: "Credit notes" });
/** A figure beside its label in the invoice's totals. */
const total = (page: Page, label: string) => page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");

test.describe.configure({ mode: "serial" });

let invoiceUrl = "";
let number = "";
let payUrl = "";

test.describe("Dana corrects an invoice", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("a credit note takes a line off what is owed, and is emailed with its PDF", async ({ page }) => {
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
    await page.getByRole("menuitem", { name: "Time" }).click();
    await page.getByRole("textbox", { name: "Line 1 description" }).fill("Revise spec: settlement work");
    await page.getByRole("textbox", { name: "Line 1 hours" }).fill("2");
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("500");
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Expense" }).click();
    await page.getByRole("textbox", { name: "Line 2 description" }).fill("Revise spec: court reporter");
    await page.getByRole("textbox", { name: "Line 2 amount each" }).fill("200");
    await expect(page.getByTestId("invoice-total")).toHaveText("$1,200.00");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    invoiceUrl = page.url().replace(/\/edit$/, "");
    await review.click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page).toHaveURL(invoiceUrl);
    number = ((await page.getByRole("button", { name: /copy invoice number$/ }).textContent()) ?? "").trim();

    // The menu by keyboard: Escape on what it opened gives the keyboard back to it.
    await expectHydrated(more(page));
    await more(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Revise invoice" })).toBeFocused();
    await shot(page, "correct-0-more");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Issue credit note" })).toBeFocused();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Issue credit note" });
    await expect(sheet).toContainText("$1,200.00 owed");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(more(page)).toBeFocused();

    await fromMenu(page, "Issue credit note");
    await sheet.getByRole("button", { name: "Issue credit note" }).click();
    await expect(sheet.getByText("Choose a line to credit, or enter another amount.")).toBeVisible();
    await sheet.getByRole("checkbox", { name: /court reporter/ }).click();
    const amount = sheet.getByRole("textbox", { name: "Credit on Revise spec: court reporter" });
    await expect(amount).toHaveValue("200.00");
    await amount.fill("250");
    await sheet.getByRole("button", { name: "Issue credit note for $250.00" }).click();
    await expect(sheet.getByText(/can be credited for up to \$200\.00/)).toBeVisible();
    await amount.fill("200");
    await sheet.getByRole("textbox", { name: /Note to the client/ }).fill("The reporter was billed on another invoice.");
    await expect(total(page, "Owed after")).toHaveText("$1,000.00");
    await shot(page, "correct-1-sheet");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Issue credit note for $200.00" }).click();
    await expect(page.getByRole("status").filter({ hasText: `${number}-CN-01 issued and emailed` })).toBeVisible();

    await expect(creditNotes(page)).toContainText(`${number}-CN-01`);
    await expect(total(page, "Credit notes")).toHaveText("−$200.00");
    await expect(total(page, "Amount due")).toHaveText("$1,000.00");
    await expect(page.getByText(`issued credit note ${number}-CN-01 for $200.00`)).toBeVisible();
    await expect(page.getByText(`sent credit note ${number}-CN-01 by email to ${CLIENT}`)).toBeVisible();
    await expectAccessible(page);
    await shot(page, "correct-2-credited");

    const pdf = await page.request.get((await creditNotes(page).getByRole("link", { name: `${number}-CN-01` }).getAttribute("href"))!);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    if (SHOTS) (await import("node:fs")).writeFileSync(`${SHOTS}/credit-note.pdf`, await pdf.body());
    const [mail] = mails().filter((m) => m.kind === "credit_note");
    expect(mail!.subject).toContain(`$200.00 off invoice ${number}`);
    expect(mail!.text).toContain("The reporter was billed on another invoice.");
    expect(mail!.attachments.map((a) => a.filename)).toEqual([`Credit note ${number}-CN-01.pdf`]);
  });

  test("the client's page shows the credit; voiding the credit note makes it owed again", async ({ page }) => {
    await page.goto(invoiceUrl);
    const popup = page.waitForEvent("popup");
    const open = page.getByRole("button", { name: "Open payment page" });
    await expectHydrated(open);
    await open.click();
    const pay = await popup;
    await pay.waitForURL(/\/pay\/[A-Za-z0-9_-]{43}$/);
    payUrl = pay.url();
    await expect(pay.getByText(`${number}-CN-01`)).toBeVisible();
    await expect(pay.getByText("$1,000.00").first()).toBeVisible();
    // The firm's reason stays with the firm.
    await expect(pay.getByText("Billing error")).toHaveCount(0);
    await expectAccessible(pay);
    await shot(pay, "correct-3-pay-page");
    await pay.close();

    // Voiding or revising waits for the credit note, and the menu says so.
    await more(page).click();
    await expect(page.getByRole("menuitem", { name: /^Void invoice/ })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("menuitem", { name: /^Revise invoice/ })).toContainText("Void its credit note first");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: `Actions for ${number}-CN-01` }).click();
    await page.getByRole("menuitem", { name: "Void credit note" }).click();
    const dialog = page.getByRole("dialog", { name: `Void ${number}-CN-01?` });
    await expect(dialog.getByRole("button", { name: "Void credit note" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Reason" }).fill("The whole invoice is being revised");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Void credit note" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(creditNotes(page).getByText("Void", { exact: true })).toBeVisible();
    await expect(total(page, "Amount due")).toHaveText("$1,200.00");
  });

  test("revising voids it and opens a draft with its lines; each says which replaces which", async ({ page }) => {
    await page.goto(invoiceUrl);
    await fromMenu(page, "Revise invoice");
    const dialog = page.getByRole("dialog", { name: "Revise invoice" });
    await dialog.getByRole("textbox", { name: "Reason" }).fill(REASON);
    await shot(page, "correct-4-revise");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Void and revise" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    const review = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(review);
    await expect(page.getByRole("textbox", { name: "Line 2 description" })).toHaveValue("Revise spec: court reporter");
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("450");
    await expect(page.getByTestId("invoice-total")).toHaveText("$1,100.00");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    const revisedUrl = page.url().replace(/\/edit$/, "");

    await review.click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page).toHaveURL(revisedUrl);
    const copy = page.getByRole("button", { name: /copy invoice number$/ });
    await expect(copy).toBeVisible();
    const revised = ((await copy.textContent()) ?? "").trim();
    expect(revised).not.toBe(number);
    await expect(page.getByText(`started this draft to replace ${number}`)).toBeVisible();
    await shot(page, "correct-5-revised");
    await page.getByRole("link", { name: number, exact: true }).click();
    await expect(page).toHaveURL(invoiceUrl);
    await expect(page.getByText(REASON).first()).toBeVisible();
    await expect(page.getByRole("link", { name: revised, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "correct-6-void");

    await page.goto(payUrl);
    await expect(page.getByText(/has issued a corrected invoice in its place/)).toBeVisible();

    // Crediting all that is owed closes the new one: credited, not paid.
    await page.goto(revisedUrl);
    await fromMenu(page, "Issue credit note");
    const sheet = page.getByRole("dialog", { name: "Issue credit note" });
    await sheet.getByRole("textbox", { name: /Another amount, for/ }).fill("Settled between the parties");
    await sheet.getByRole("textbox", { name: "Amount", exact: true }).fill("1,100");
    await sheet.getByRole("radio", { name: "Courtesy" }).click();
    await sheet.getByRole("button", { name: "Issue credit note for $1,100.00" }).click();
    await expect(page.getByText("Credited", { exact: true }).first()).toBeVisible();
    await expect(total(page, "Amount due")).toHaveText("$0.00");
    await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  });
});
