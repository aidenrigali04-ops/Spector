import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, expectAccessible, expectHydrated, RIDGEWAY } from "./docs-support";

/*
 * Invoices (M5, slice 1), as the people of local mode's seeded firm use them. The seed leaves twelve invoices:
 * two drafts, four outstanding (two of them past due), four paid, one void, one uncollectible.
 *
 *   Dana (owner)       reads the list and its totals, bills an hour and an expense on the contract dispute,
 *                      finalizes it, downloads the stored PDF, voids it, and duplicates it into a new draft
 *   Sam (attorney)     sees his matters' invoices only; on a matter Dana leads he can draft but not finalize
 *   Priya (paralegal)  sees no invoices (Invoices opens on her Time), and finds nothing at an invoice's address or its PDF's
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const DISPUTE = `${BELLHAVEN} · Bellhaven contract dispute`;
const NARRATIVE = "Invoices spec: review the revised release";
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};
const tabCard = (page: Page, label: string) => page.getByRole("navigation", { name: "Invoice status" }).getByRole("link", { name: new RegExp(`^${label}\\b`) });
const rows = (page: Page) => page.getByRole("table", { name: "Invoices" }).locator("tbody tr");
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

test.describe.configure({ mode: "serial" });

let invoiceUrl = "";
let invoiceNumber = "";

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("the list shows each status with its count and total, and filters by tab, search and client", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    await expect(tabCard(page, "All")).toContainText("12");
    await expect(tabCard(page, "Draft")).toContainText("$3,875.00");
    await expect(tabCard(page, "Outstanding")).toContainText("4");
    await expect(tabCard(page, "Outstanding")).toContainText("$56,417.60");
    await expect(tabCard(page, "Past due")).toContainText("$10,655.10");
    await expect(tabCard(page, "Paid")).toContainText("$13,298.50");
    await expect(rows(page)).toHaveCount(12);
    await expectAccessible(page);
    await shot(page, "invoices-list");

    await tabCard(page, "Past due").click();
    await expect(page).toHaveURL(/tab=past_due/);
    await expect(rows(page)).toHaveCount(2);
    // The sample invoices count back from the UTC date, a day ahead of the firm's in its evening.
    await expect(rows(page).getByTitle(/^1[78] days past due$/)).toHaveCount(2);
    await expect(tabCard(page, "Past due")).toHaveAttribute("aria-current", "page");

    await tabCard(page, "All").click();
    // The tab's page lands before typing, or the search is built on the tab before it.
    await expect(page).not.toHaveURL(/tab=/);
    await expect(rows(page)).toHaveCount(12);
    await page.getByRole("searchbox", { name: "Search invoices" }).fill("0137");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Paid");
    await page.getByRole("searchbox", { name: "Search invoices" }).fill("");
    await expect(rows(page)).toHaveCount(12);

    await page.getByRole("combobox", { name: "Client" }).click();
    await page.getByRole("option", { name: RIDGEWAY }).click();
    await expect(rows(page)).toHaveCount(3);
    await expect(tabCard(page, "Outstanding")).toContainText("$42,612.50");
    await page.reload();
    await expect(rows(page)).toHaveCount(3);
    await page.getByRole("button", { name: /^Remove filter: / }).click();
    await expect(rows(page)).toHaveCount(12);

    // Sorting by amount puts the largest first.
    await page.getByRole("columnheader", { name: /Amount/ }).getByRole("button").click();
    await expect(rows(page).first()).toContainText("$42,612.50");
  });

  test("a draft takes typed lines, adds them up as typed, refuses a third decimal, and survives a reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: DISPUTE }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));

    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Time" }).click();
    await page.getByRole("textbox", { name: "Line 1 description" }).fill(NARRATIVE);
    await page.getByRole("textbox", { name: "Line 1 hours" }).fill("1.5");
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("475");
    await expect(page.getByTestId("line-1-amount")).toHaveText("$712.50");

    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Expense" }).click();
    await page.getByRole("textbox", { name: "Line 2 description" }).fill("Court reporter, two half days");
    await page.getByRole("textbox", { name: "Line 2 quantity" }).fill("2");
    const each = page.getByRole("textbox", { name: "Line 2 amount each" });
    await each.fill("19.805");
    await expect(each).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("status").filter({ hasText: "Not saved" })).toBeVisible();
    await each.fill("$1,980.50");
    await expect(page.getByTestId("line-2-amount")).toHaveText("$3,961.00");
    await expect(page.getByTestId("invoice-total")).toHaveText("$4,673.50");
    await saved(page);
    await expect(page.locator('iframe[title="Invoice preview"]')).toBeVisible();
    await expectAccessible(page);
    await shot(page, "invoices-editor");

    await page.reload();
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByRole("textbox", { name: "Line 1 description" })).toHaveValue(NARRATIVE);
    await expect(page.getByTestId("invoice-total")).toHaveText("$4,673.50");
    invoiceUrl = page.url().replace(/\/edit$/, "");
  });

  test("a second tab on the same draft is told to reload and overwrites nothing", async ({ page, context }) => {
    await page.goto(`${invoiceUrl}/edit`);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    const other = await context.newPage();
    await other.goto(`${invoiceUrl}/edit`);
    await expectHydrated(other.getByRole("button", { name: "Review invoice" }));

    await page.getByRole("textbox", { name: "Memo" }).fill("Thank you. Please note the new remittance address.");
    await saved(page);
    await other.getByRole("textbox", { name: "Memo" }).fill("From the stale tab");
    await expect(other.getByText("This draft changed in another tab. Reload to see it.")).toBeVisible();
    await expect(other.getByRole("button", { name: "Review invoice" })).toBeDisabled();
    await other.getByRole("button", { name: "Reload" }).click();
    await expectHydrated(other.getByRole("button", { name: "Review invoice" }));
    await expect(other.getByRole("textbox", { name: "Memo" })).toHaveValue("Thank you. Please note the new remittance address.");
    await other.close();
  });

  test("review and finalize: one number for a double click, the invoice opens, and its PDF is the same file every time", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${invoiceUrl}/edit`);
    const review = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(review);
    await review.click();
    const sheet = page.getByRole("dialog", { name: "Review invoice" });
    await expect(sheet).toContainText("$4,673.50");
    await expect(sheet).toContainText(BELLHAVEN);
    // Dana keeps time, so her line is hers; the one thing a client would query is said before she finalizes.
    await expect(sheet.getByText("Nobody is named under Bill to.")).toBeVisible();
    await expect(sheet.getByText(/names no timekeeper/)).toHaveCount(0);
    await page.waitForTimeout(400);
    await shot(page, "invoices-review");
    await sheet.getByRole("button", { name: "Finalize invoice" }).dblclick();
    await expect(page).toHaveURL(invoiceUrl);
    await expect(page.getByText("$4,673.50").first()).toBeVisible();
    await expect(page.getByText("Open", { exact: true }).first()).toBeVisible();
    const copy = page.getByRole("button", { name: /copy invoice number$/ });
    await expectHydrated(copy);
    invoiceNumber = ((await copy.textContent()) ?? "").trim();
    // The seed's last number is 0146; this is the next one, used once.
    expect(invoiceNumber).toMatch(/^ML-\d{4}-0147$/);
    await expect(page.getByText(`finalized it as ${invoiceNumber}`)).toBeVisible();
    await expect(page.getByRole("cell", { name: NARRATIVE })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Dana Okafor" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Line 1 description" })).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "invoices-page");

    const first = await page.request.get(`${invoiceUrl}/pdf`);
    expect(first.status()).toBe(200);
    expect(first.headers()["content-type"]).toBe("application/pdf");
    const bytes = await first.body();
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const again = await (await page.request.get(`${invoiceUrl}/pdf?download=1`)).body();
    expect(Buffer.compare(bytes, again)).toBe(0);
    if (SHOTS) (await import("node:fs")).writeFileSync(`${SHOTS}/invoice.pdf`, bytes);

    // A finalized invoice has no editor.
    await page.goto(`${invoiceUrl}/edit`);
    await expect(page).toHaveURL(invoiceUrl);
  });

  test("voiding asks for a reason and keeps the number; a duplicate is a new draft that can be deleted", async ({ page }) => {
    await page.goto(invoiceUrl);
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Void invoice" }).click();
    const dialog = page.getByRole("dialog", { name: "Void invoice" });
    await expect(dialog.getByRole("button", { name: "Void invoice" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Reason" }).fill("Billed the court reporter twice");
    await dialog.getByRole("button", { name: "Void invoice" }).click();
    await expect(page.getByText("Void", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Billed the court reporter twice").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /copy invoice number$/ })).toHaveText(invoiceNumber);
    await more.click();
    await expect(page.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Void invoice" })).toHaveCount(0);

    await page.goto("/invoices?tab=outstanding");
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByRole("link", { name: invoiceNumber })).toHaveCount(0);

    await page.goto(invoiceUrl);
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    expect(page.url()).not.toContain(invoiceUrl);
    await expect(page.getByRole("textbox", { name: "Line 1 description" })).toHaveValue(NARRATIVE);
    await expect(page.getByTestId("invoice-total")).toHaveText("$4,673.50");
    const draftUrl = page.url().replace(/\/edit$/, "");
    await page.goto(draftUrl);
    await expect(page.getByText(`Duplicated from ${invoiceNumber}`)).toBeVisible();
    const del = page.getByRole("button", { name: "Delete draft" });
    await expectHydrated(del);
    await del.click();
    await page.getByRole("dialog", { name: "Delete this draft?" }).getByRole("button", { name: "Delete draft" }).click();
    await expect(page).toHaveURL(/\/invoices$/);
    await page.goto(draftUrl);
    await expect(page.getByText("Page not found")).toBeVisible();
  });
});

test.describe("as Sam", () => {
  test.use({ storageState: AUTH_STATE.sam });

  test("an attorney sees his matters' invoices, and can draft but not finalize on a matter Dana leads", async ({ page }) => {
    await page.goto("/invoices");
    await expectHydrated(page.getByRole("button", { name: "Create invoice" }));
    // Control: he does see invoices, so the missing lease ones are the matter's team, not an empty list.
    await expect(page.getByRole("link", { name: invoiceNumber })).toBeVisible();
    await expect(rows(page).filter({ hasText: "Ridgeway acquisition review" })).not.toHaveCount(0);
    await expect(rows(page).filter({ hasText: "Bellhaven lease renewal" })).toHaveCount(0);

    await page.goto("/invoices?tab=draft&q=ridgeway");
    await rows(page).first().getByRole("link", { name: "Draft" }).click();
    await expect(page.getByText("Needs Dana Okafor's approval")).toBeVisible();
    await page.getByRole("link", { name: "Edit invoice" }).click();
    const review = page.getByRole("button", { name: "Review invoice" });
    await expectHydrated(review);
    await review.click();
    const sheet = page.getByRole("dialog", { name: "Review invoice" });
    await expect(sheet.getByText("Needs Dana Okafor's approval")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Finalize invoice" })).toHaveCount(0);
  });
});

test.describe("as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("a paralegal sees no invoices, totals or tabs, and nothing at an invoice's address or its PDF's", async ({ page }) => {
    // Invoices opens on her own Time (Slice 2a), which has no invoices, money bar or Invoices tab.
    await page.goto("/invoices");
    await expect(page).toHaveURL(/\/invoices\/time$/);
    await expect(page.getByRole("navigation", { name: "Invoice status" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Money owed and collected" })).toHaveCount(0);
    await expect(page.getByRole("table", { name: "Invoices" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Invoices" })).toHaveCount(0);
    await expectAccessible(page);

    expect(invoiceUrl).not.toBe("");
    for (const url of [invoiceUrl, `${invoiceUrl}/edit`, "/invoices/new"]) {
      await page.goto(url);
      await expect(page.getByText("Page not found"), url).toBeVisible();
      await expect(page.getByText(/\$\d/), url).toHaveCount(0);
    }
    await expectAccessible(page);
    const pdf = await page.request.get(`${invoiceUrl}/pdf`);
    expect(pdf.status()).toBe(404);
    expect(await pdf.text()).not.toContain("%PDF");
  });
});
