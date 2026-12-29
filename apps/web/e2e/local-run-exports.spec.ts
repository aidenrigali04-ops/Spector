import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Billing's exports (M5, slice 5b), as local mode's seeded firm uses them.
 *
 *   Dana (owner)       exports the invoices she has filtered to CSV, payments to Excel, and one invoice as a LEDES
 *                      file, which asks for the firm's tax ID once
 *   Sam (attorney)     finds what Dana entered already there
 *   Priya (paralegal)  exports her own time
 */

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });
const toast = (page: Page, text: string | RegExp) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();
const textOf = async (file: Download) => (await readFile(await file.path())).toString("utf8");
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function openExport(page: Page, name: string) {
  const button = page.getByRole("button", { name: "Export", exact: true });
  await expectHydrated(button);
  await button.click();
  return dialog(page, name);
}
async function save(page: Page, from: ReturnType<typeof dialog>): Promise<Download> {
  const [file] = await Promise.all([page.waitForEvent("download"), from.getByRole("button", { name: "Export" }).click()]);
  return file;
}
/** A Bellhaven invoice that is out: the newest of the seeded ones. */
async function openIssued(page: Page) {
  await page.goto("/invoices?tab=outstanding&q=Bellhaven&sort=number_desc");
  await page.getByRole("table").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
}
async function openLedes(page: Page) {
  const more = page.getByRole("button", { name: "More", exact: true });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Export LEDES file" }).click();
  return dialog(page, "Export LEDES file");
}

test.describe.configure({ mode: "serial" });
let ledesInvoice = "";

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("exports the invoices she filtered, and nothing else", async ({ page }) => {
    await page.goto("/invoices?tab=draft");
    const sheet = await openExport(page, "Export invoices");
    await expect(sheet).toContainText(/The \d+ invoices? this list shows, on every page, in its order\./);
    const said = Number(/The (\d+) invoice/.exec((await sheet.textContent())!)![1]);
    await expectAccessible(page);
    await shot(page, "export-invoices");
    const file = await save(page, sheet);
    expect(file.suggestedFilename()).toMatch(/^Invoices – Draft – \d{4}-\d{2}-\d{2}\.csv$/);
    const [header, ...rows] = (await textOf(file)).trimEnd().split("\r\n");
    expect(header).toBe("\uFEFFNumber,Status,Client,Matter number,Matter,Issued,Due,Taxable amount,Tax,Tax name,Total,Paid,Credited,Tax credited,Client credit used,Amount due,Created");
    expect(rows).toHaveLength(said);
    for (const r of rows) expect(r).toMatch(/^,(Draft|[A-Z][a-z ]+),/);
    await toast(page, `Exported ${said} invoice`);
    await expect(sheet).toHaveCount(0);
  });

  test("exports payments between two days to Excel", async ({ page }) => {
    await page.goto("/invoices/payments");
    const sheet = await openExport(page, "Export payments");
    await sheet.getByLabel("From").fill("2026-01-01");
    await sheet.getByRole("radio", { name: /^Excel/ }).click();
    const file = await save(page, sheet);
    expect(file.suggestedFilename()).toMatch(/^Payments – 2026-01-01 to .*\.xlsx$/);
    expect((await readFile(await file.path())).subarray(0, 2).toString()).toBe("PK");
  });

  test("exports an invoice as LEDES, entering what Spector doesn't hold", async ({ page }) => {
    await openIssued(page);
    ledesInvoice = page.url();
    const sheet = await openLedes(page);
    await sheet.getByRole("button", { name: "Export" }).click();
    await expect(sheet.getByRole("textbox", { name: "Firm's tax ID" })).toHaveAttribute("aria-invalid", "true");
    await expect(sheet).toContainText("Enter the nine digits of the firm's tax ID");
    await sheet.getByRole("textbox", { name: "Firm's tax ID" }).fill("12-3456789");
    await expect(sheet.getByRole("textbox", { name: "Firm's tax ID" })).not.toHaveAttribute("aria-invalid", "true");
    await sheet.getByRole("textbox", { name: "Client ID" }).fill("BELL-01");
    await sheet.getByRole("textbox", { name: /^Client's matter number/ }).fill("7731");
    await expectAccessible(page);
    await shot(page, "export-ledes");
    const file = await save(page, sheet);
    const [first, header, ...lines] = (await textOf(file)).trimEnd().split("\r\n");
    expect(first).toBe("LEDES1998B[]");
    expect(header!.split("|")).toHaveLength(24);
    expect(lines.length).toBeGreaterThan(0);
    // Everyone on the invoice has an ID of their own.
    const people = new Map(lines.map((l) => l.split("|")).filter((l) => l[21]).map((l) => [l[21], l[17]]));
    expect(people.size).toBeGreaterThan(1);
    expect(new Set(people.values()).size).toBe(people.size);
    for (const l of lines) expect(l).toMatch(/^\d{8}\|[^|]+\|BELL-01\|2026-000\d\|.*\|7731\[\]$/);
    await toast(page, /^Exported .* as a LEDES file$/);
    // The keyboard is back on the menu it came from.
    await expect(page.getByRole("button", { name: "More", exact: true })).toBeFocused();
  });

  test("the dialogs fit a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ledesInvoice);
    const sheet = await openLedes(page);
    await expect(sheet.getByRole("textbox", { name: "Client ID" })).toHaveValue("BELL-01");
    expect(await fitsAcross(page)).toBe(true);
    await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await shot(page, "export-ledes-phone");
    await page.goto("/invoices");
    await expectHydrated(page.getByRole("button", { name: "Export", exact: true }));
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "export-invoices-phone");
  });
});

test.describe("Sam", () => {
  test.use({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });

  test("exports the next one with what is kept", async ({ page }) => {
    await page.goto(ledesInvoice);
    const sheet = await openLedes(page);
    await expect(sheet.getByRole("textbox", { name: "Firm's tax ID" })).toHaveCount(0);
    await expect(sheet.getByRole("textbox", { name: "Client ID" })).toHaveValue("BELL-01");
    const file = await save(page, sheet);
    expect(await textOf(file)).toContain("|12-3456789|");
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("exports her own time", async ({ page }) => {
    await page.goto("/invoices/time");
    const sheet = await openExport(page, "Export time");
    await expect(sheet).toContainText("Your time between two days.");
    await sheet.getByLabel("From").fill("2026-01-01");
    const [header, ...rows] = (await textOf(await save(page, sheet))).trimEnd().split("\r\n");
    expect(header).toContain("Timekeeper");
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r).toContain(",Priya Natarajan,");
    await shot(page, "export-time");
  });
});
