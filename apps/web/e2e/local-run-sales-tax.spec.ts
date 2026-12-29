import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Sales tax (M5, slice 5d), as local mode's seeded firm uses it. The rate it adds it takes away again, for the specs
 * after this one, which bill without tax.
 *
 *   Dana (owner)       adds a rate, bills with one line not taxed, changes the rate under a draft, credits part of the
 *                      invoice, exports it, and removes the rate
 *   The client         reads the tax on the payment page
 *   Sam (attorney)     reads the rates and can't change them
 */

const DISPUTE = `${BELLHAVEN} · Bellhaven contract dispute`;
const TAX = "Santa Fe gross receipts tax";
const said = (page: Page) => page.getByRole("status", { name: "Notifications" });
const rates = (page: Page) => page.getByRole("table", { name: "Tax rates" });
const total = (page: Page) => page.getByTestId("invoice-total");
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function newDraft(page: Page): Promise<string> {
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
  return new URL(page.url()).pathname;
}
async function addLine(page: Page, n: number, kind: "Flat fee" | "Expense", description: string, each: string) {
  await page.getByRole("button", { name: "Add item" }).click();
  await page.getByRole("menuitem", { name: kind, exact: true }).click();
  await page.getByRole("textbox", { name: `Line ${n} description` }).fill(description);
  await page.getByRole("textbox", { name: `Line ${n} amount each` }).fill(each);
}

test.describe.configure({ mode: "serial" });
let draft = "";
let invoice = "";
let number = "";

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("adds a rate that goes on new invoices", async ({ page }) => {
    await page.goto("/settings/invoicing");
    await page.getByRole("navigation", { name: "Invoicing settings" }).getByRole("link", { name: "Sales tax" }).click();
    await expect(page).toHaveURL(/\/settings\/invoicing\/sales-tax$/);
    const add = page.getByRole("button", { name: "Add tax rate" });
    await expectHydrated(add);
    await expect(page.getByText("Invoices have no tax until the firm adds a rate here.")).toBeVisible();
    await expectAccessible(page);
    await add.click();
    const sheet = page.getByRole("dialog", { name: "Add tax rate" });
    await sheet.getByRole("textbox", { name: "Name" }).fill(TAX);
    await sheet.getByRole("textbox", { name: "Rate" }).fill("about eight");
    await page.keyboard.press("Enter");
    await expect(sheet.getByText("Enter a percentage like 7.625, up to 30.")).toBeVisible();
    await sheet.getByRole("textbox", { name: "Rate" }).fill("8.1875");
    await sheet.getByRole("textbox", { name: "Where it applies" }).fill("Work for clients in Santa Fe");
    await sheet.getByRole("checkbox", { name: "Add it to new invoices" }).click();
    await shot(page, "tax-1-add");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Add tax rate" }).click();
    await expect(said(page)).toContainText(`Added ${TAX}`);
    await expect(rates(page).getByRole("row", { name: new RegExp(TAX) })).toContainText("8.1875%");
    await expect(rates(page)).toContainText("On new invoices");
    await shot(page, "tax-2-rates");
    await expectAccessible(page);
  });

  test("bills with it, one line left out", async ({ page }) => {
    draft = await newDraft(page);
    await expect(page.getByRole("combobox", { name: "Tax" })).toHaveText(`${TAX} (8.1875%)`);
    await addLine(page, 1, "Flat fee", "Tax spec: advice", "1000");
    await addLine(page, 2, "Expense", "Tax spec: court filing", "400");
    await expect(total(page)).toHaveText("$1,514.63");
    await page.getByRole("button", { name: "Line 2 actions" }).click();
    await page.getByRole("menuitem", { name: "Don't tax this line" }).click();
    await expect(page.getByRole("listitem").filter({ has: page.getByRole("textbox", { name: "Line 2 description" }) })).toContainText("Not taxed");
    await expect(total(page)).toHaveText("$1,481.88");
    // A client in another state may owe none.
    await page.getByRole("combobox", { name: "Tax" }).click();
    await page.getByRole("option", { name: "None" }).click();
    await expect(total(page)).toHaveText("$1,400.00");
    await page.getByRole("combobox", { name: "Tax" }).click();
    await page.getByRole("option", { name: TAX }).click();
    await expect(total(page)).toHaveText("$1,481.88");
    await saved(page);
    await shot(page, "tax-3-editor");
    await expectAccessible(page);
  });

  test("a draft says when its rate has changed, and takes the new one", async ({ page }) => {
    await page.goto("/settings/invoicing/sales-tax");
    const edit = page.getByRole("button", { name: `Edit ${TAX}` });
    await expectHydrated(edit);
    await edit.click();
    const sheet = page.getByRole("dialog", { name: "Edit tax rate" });
    await sheet.getByRole("textbox", { name: "Rate" }).fill("8");
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(said(page)).toContainText(`Saved ${TAX}`);

    await page.goto(draft);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByText(`${TAX} is 8% now. This draft has 8.1875%.`)).toBeVisible();
    await expect(total(page)).toHaveText("$1,481.88");
    await shot(page, "tax-4-changed");
    await expectAccessible(page);
    await page.getByRole("button", { name: "Use 8%" }).click();
    await expect(page.getByText("This draft has 8.1875%.")).toHaveCount(0);
    await expect(total(page)).toHaveText("$1,480.00");
    await saved(page);

    await page.getByRole("button", { name: "Review invoice" }).click();
    const review = page.getByRole("dialog", { name: "Review invoice" });
    await expect(review).toContainText(`${TAX} (8%)`);
    await review.getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
    invoice = new URL(page.url()).pathname;
    number = ((await page.getByRole("button", { name: /copy invoice number$/ }).textContent()) ?? "").trim();
    await expect(page.getByText(`${TAX} (8%)`).first()).toBeVisible();
    await expect(page.getByText("Not taxed").first()).toBeVisible();
    await shot(page, "tax-5-invoice");
    await expectAccessible(page);
  });

  test("a credit note says how much of it is tax", async ({ page }) => {
    await page.goto(invoice);
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Issue credit note" }).click();
    const sheet = page.getByRole("dialog", { name: "Issue credit note" });
    await expect(sheet).toContainText(`Amounts include ${TAX} (8%).`);
    await expect(sheet.getByRole("listitem").filter({ hasText: "Tax spec: advice" })).toContainText("$1,080.00");
    await expect(sheet.getByRole("listitem").filter({ hasText: "Tax spec: court filing" })).toContainText("$400.00");
    await sheet.getByRole("checkbox", { name: /Tax spec: advice/ }).click();
    await sheet.getByRole("textbox", { name: "Credit on Tax spec: advice" }).fill("540");
    await shot(page, "tax-6-credit");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Issue credit note for $540.00" }).click();
    await expect(page.getByRole("table", { name: "Credit notes" })).toContainText("includes $40.00 tax");
    await shot(page, "tax-7-credited");
  });

  test("the export has what a firm files its tax from", async ({ page }) => {
    await page.goto(`/invoices?tab=all&q=${encodeURIComponent(number)}`);
    const button = page.getByRole("button", { name: "Export", exact: true });
    await expectHydrated(button);
    await button.click();
    const sheet = page.getByRole("dialog", { name: "Export invoices" });
    const [file] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("button", { name: "Export" }).click()]);
    const [header, row] = (await readFile(await file.path())).toString("utf8").replace("\uFEFF", "").trimEnd().split("\r\n").map((l) => l.split(","));
    const cell = (name: string) => row![header!.indexOf(name)];
    expect([cell("Taxable amount"), cell("Tax"), cell("Tax name"), cell("Tax credited")]).toEqual(["1000.00", "80.00", TAX, "40.00"]);
  });
});

test.describe("The client", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("reads the tax and what it isn't on", async ({ page }) => {
    await page.goto(invoice);
    const open = page.getByRole("link", { name: /payment page/i });
    await expectHydrated(page.getByRole("button", { name: "More", exact: true }));
    await page.goto((await open.first().getAttribute("href"))!);
    await expect(page.getByText(`${TAX} (8%)`)).toBeVisible();
    await expect(page.getByText("Not taxed")).toBeVisible();
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "tax-8-pay");
    await expectAccessible(page);
  });
});

test.describe("Sam", () => {
  test.use({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });

  test("reads the rates and can't change them", async ({ page }) => {
    await page.goto("/settings/invoicing/sales-tax");
    await expect(rates(page)).toContainText("Work for clients in Santa Fe");
    await expect(page.getByText("Only owners and admins can change it.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Add|Edit|Remove) / })).toHaveCount(0);
  });
});

test.describe("Dana, last", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("removes the rate on a phone: a draft keeps it until it's left", async ({ page }) => {
    const other = await newDraft(page);
    await addLine(page, 1, "Flat fee", "Tax spec: a second bill", "100");
    await expect(total(page)).toHaveText("$108.00");
    await saved(page);

    await page.goto("/settings/invoicing/sales-tax");
    const remove = page.getByRole("button", { name: `Remove ${TAX}` });
    await expectHydrated(remove);
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "tax-9-phone");
    await remove.click();
    await expect(said(page)).toContainText(`Removed ${TAX}. Drafts and invoices that have it keep it.`);
    await expect(page.getByText("Invoices have no tax until the firm adds a rate here.")).toBeVisible();

    await page.goto(other);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByText(`${TAX} was removed from the firm's rates. This draft still has it.`)).toBeVisible();
    await expect(total(page)).toHaveText("$108.00");
    expect(await fitsAcross(page)).toBe(true);
    await shot(page, "tax-10-removed");
    await expectAccessible(page);
    await page.getByRole("combobox", { name: "Tax" }).click();
    await page.getByRole("option", { name: "None" }).click();
    await expect(total(page)).toHaveText("$100.00");
    await saved(page);
  });
});
