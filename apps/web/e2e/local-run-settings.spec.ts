import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Settings, Invoicing (M5, slice 5d), as local mode's seeded firm uses them. The last test puts back what the specs
 * after this one count on.
 *
 *   Dana (owner)       changes the prefix, terms, memo and rounding; a new draft follows them
 *   the client         (no account) sees the trust instructions on a retainer's page and not on an invoice's
 *   Sam (attorney)     reads them and can't change them
 *   Priya (paralegal)  sees none of it
 */

const DISPUTE = `${BELLHAVEN} · Bellhaven contract dispute`;
const TRUST = "Checks to Marrow & Lisle LLP Client Trust Account.";
const THANKS = "Settings spec: thank you for your business.";
const form = {
  prefix: (page: Page) => page.getByRole("textbox", { name: "Prefix" }),
  memo: (page: Page) => page.getByRole("textbox", { name: "Memo" }),
  trust: (page: Page) => page.getByRole("textbox", { name: "To pay a retainer" }),
  terms: (page: Page) => page.getByRole("combobox", { name: "Payment terms" }),
  rounding: (page: Page, label: string) => page.getByRole("radio", { name: label }),
};
const said = (page: Page) => page.getByRole("status", { name: "Notifications" });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const open = async (page: Page) => {
  await page.goto("/settings/invoicing");
  await expectHydrated(form.prefix(page));
};
const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(said(page)).toContainText("Invoicing settings saved");
  await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
};
const choose = async (page: Page, terms: string) => {
  await form.terms(page).click();
  await page.getByRole("option", { name: terms, exact: true }).click();
};
const popup = async (page: Page) => {
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open payment page" }).click();
  const tab = await opened;
  await expect(tab).toHaveURL(/\/pay\/[\w-]{43}$/);
  const path = new URL(tab.url()).pathname;
  await tab.close();
  return path;
};

test.describe.configure({ mode: "serial" });
let draft = "";
let nextNumber = "";
let invoicePay = "";
let retainerPay = "";

test.describe("Dana sets them", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("from the billing tabs: the next number as it is typed, terms, words and trust instructions", async ({ page }) => {
    await page.goto("/invoices/payments");
    await page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Settings" }).click();
    await expectHydrated(form.prefix(page));
    await expect(form.prefix(page)).toHaveValue("ML");
    // Invoices have had numbers here, so the first one is settled.
    await expect(page.getByRole("textbox", { name: "First number" })).toHaveCount(0);
    await form.prefix(page).fill("");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Use one to six letters or digits, like HO.")).toBeVisible();
    await expect(form.prefix(page)).toBeFocused();
    await form.prefix(page).fill("mlx");
    const says = page.getByText(/^Your next invoice is MLX-\d{4}-\d{4}\./);
    await expect(says).toBeVisible();
    nextNumber = (await says.textContent())!.match(/MLX-\d{4}-\d{4}/)![0];
    await choose(page, "Net 15");
    await form.memo(page).fill(THANKS);
    await form.trust(page).fill(TRUST);
    await save(page);
    await shot(page, "settings-1-saved");
    await expectAccessible(page);
    await page.reload();
    await expectHydrated(form.prefix(page));
    await expect(form.memo(page)).toHaveValue(THANKS);
    await expect(form.trust(page)).toHaveValue(TRUST);
  });

  test("a new draft starts with them, and is worked out again when the rounding changes", async ({ page }) => {
    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: DISPUTE }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    draft = new URL(page.url()).pathname;
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(form.memo(page)).toHaveValue(THANKS);
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("menuitem", { name: "Time" }).click();
    await page.getByRole("textbox", { name: "Line 1 description" }).fill("Settings spec: review the release");
    await page.getByRole("textbox", { name: "Line 1 hours" }).fill("1.4");
    await page.getByRole("textbox", { name: "Line 1 rate" }).fill("475");
    await expect(page.getByTestId("invoice-total")).toHaveText("$665.00");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

    await open(page);
    await form.rounding(page, "15 minutes").click();
    await expect(page.getByText("Drafts will be worked out again")).toBeVisible();
    await shot(page, "settings-2-rounding");
    await expectAccessible(page);
    await save(page);

    // 1.4 hours is 84 minutes: 1.5 hours by the quarter.
    await page.goto(draft);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByTestId("invoice-total")).toHaveText("$712.50");
    await page.getByRole("button", { name: "Review invoice" }).click();
    await page.getByRole("dialog", { name: "Review invoice" }).getByRole("button", { name: "Finalize invoice" }).click();
    await expect(page.getByText(`finalized it as ${nextNumber}`)).toBeVisible();
    await expect(page.getByText("set time to round up to 15 minutes, which changed this draft")).toBeVisible();
    await expect(page.getByText("$712.50").first()).toBeVisible();
    await shot(page, "settings-3-invoice");
    invoicePay = await popup(page);
  });

  test("an invoice already issued keeps its hours when the rounding changes back", async ({ page }) => {
    await open(page);
    await form.rounding(page, "6 minutes").click();
    await save(page);
    await page.goto(draft.replace(/\/edit$/, ""));
    await expect(page.getByText("$712.50").first()).toBeVisible();
    await expect(page.getByRole("row", { name: /Settings spec: review the release/ })).toContainText("1.5");
  });

  test("a retainer request, for its page", async ({ page }) => {
    await page.goto("/invoices/retainers");
    const ask = page.getByRole("button", { name: "Request retainer" });
    await expectHydrated(ask);
    await ask.click();
    const asking = page.getByRole("dialog", { name: "Request a retainer" });
    await asking.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: /Bellhaven.*contract dispute/i }).click();
    await expect(asking.getByLabel("Pay by")).not.toHaveValue("");
    await asking.getByLabel("Amount").fill("1250");
    await asking.getByLabel("Send to").fill("");
    await asking.getByRole("button", { name: "Create request" }).click();
    retainerPay = new URL(await page.getByRole("dialog", { name: "Retainer request ready" }).getByLabel("Payment link").inputValue()).pathname;
  });
});

test.describe("the client", () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 900 } });

  test("sees how to pay into trust on a retainer's page, and never on an invoice's", async ({ page }) => {
    await page.goto(retainerPay);
    await expect(page.getByTestId("pay-amount")).toHaveText("$1,250.00");
    await expect(page.getByText(TRUST)).toBeVisible();
    await shot(page, "settings-4-retainer");
    await expectAccessible(page);
    await page.goto(invoicePay);
    await expect(page.getByTestId("pay-amount")).toHaveText("$712.50");
    await expect(page.getByText(TRUST)).toHaveCount(0);
  });
});

test.describe("Sam", () => {
  test.use({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });

  test("reads them and can't change them", async ({ page }) => {
    await page.goto("/settings/invoicing");
    await expect(page.getByText("Only owners and admins can change these.")).toBeVisible();
    await expect(page.getByText(TRUST)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save settings" })).toHaveCount(0);
    await shot(page, "settings-5-sam");
    await expectAccessible(page);
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("sees none of it", async ({ page }) => {
    await page.goto("/settings/invoicing");
    await expect(page.getByText("Invoicing isn't open to your role")).toBeVisible();
    await expect(page.getByText(TRUST)).toHaveCount(0);
    await page.goto("/invoices/time");
    await expect(page.getByRole("navigation", { name: "Billing" }).getByRole("link", { name: "Settings" })).toHaveCount(0);
  });
});

test.describe("Dana puts them back", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("on a phone", async ({ page }) => {
    await open(page);
    expect(await fitsAcross(page)).toBe(true);
    await expectAccessible(page);
    await form.prefix(page).fill("ML");
    await choose(page, "Net 30");
    await form.memo(page).fill("Thank you for your business.");
    await form.trust(page).fill("");
    await save(page);
    await shot(page, "settings-6-phone");
  });
});
