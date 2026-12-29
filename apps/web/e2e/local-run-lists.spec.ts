import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * The firm's expense types and flat fees (M5, slice 5d), as local mode's seeded firm uses them. What it adds it takes
 * away again, for the specs after this one.
 *
 *   Dana (owner)       adds a type and a flat fee, records an expense with one and bills the other, and removes both
 *   Sam (attorney)     reads the lists and can't change them
 *   Priya (paralegal)  chooses from the types, and doesn't see the settings
 */

const DISPUTE = `${BELLHAVEN} · Bellhaven contract dispute`;
const SPENT = "Lists spec: half a day with the mediator";
const said = (page: Page) => page.getByRole("status", { name: "Notifications" });
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Invoicing settings" }).getByRole("link", { name });
const types = (page: Page) => page.getByRole("table", { name: "Expense types" });
const fees = (page: Page) => page.getByRole("table", { name: "Flat fees" });
const fitsAcross = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe.configure({ mode: "serial" });

test.describe("Dana sets them", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("adds an expense type from the settings' tabs", async ({ page }) => {
    await page.goto("/settings/invoicing");
    await tab(page, "Expense types").click();
    await expect(page).toHaveURL(/\/settings\/invoicing\/expense-types$/);
    await expect(tab(page, "Expense types")).toHaveAttribute("aria-current", "page");
    await expectHydrated(page.getByRole("button", { name: "Add type" }));
    await expect(types(page).getByRole("row")).toHaveCount(8);
    await expect(page.getByRole("button", { name: "Remove Other" })).toHaveCount(0);
    await page.getByRole("button", { name: "Add type" }).click();
    const sheet = page.getByRole("dialog", { name: "Add expense type" });
    await expect(sheet.getByRole("textbox", { name: "Name" })).toBeFocused();
    await sheet.getByRole("textbox", { name: "Name" }).fill("courier");
    await page.keyboard.press("Enter");
    await expect(sheet.getByText("The firm has a type with this name.")).toBeVisible();
    await sheet.getByRole("textbox", { name: "Name" }).fill("Mediator");
    await sheet.getByRole("combobox", { name: "LEDES code" }).click();
    await page.getByRole("option", { name: "E121 Arbitrators and mediators" }).click();
    await shot(page, "lists-1-add-type");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Add type" }).click();
    await expect(said(page)).toContainText("Added Mediator");
    await expect(types(page).getByRole("row", { name: /Mediator/ })).toContainText("E121");
    await shot(page, "lists-2-types");
    await expectAccessible(page);
  });

  test("records an expense with it; removed, the type stays on that expense only", async ({ page }) => {
    await page.goto("/invoices/expenses");
    const add = page.getByRole("button", { name: "New expense" });
    await expectHydrated(add);
    await add.click();
    const sheet = page.getByRole("dialog", { name: "New expense" });
    await sheet.getByLabel("Matter").selectOption({ label: await sheet.getByLabel("Matter").locator("option", { hasText: "Bellhaven contract dispute" }).first().innerText() });
    await sheet.getByLabel("Type").selectOption({ label: "Mediator" });
    await sheet.getByLabel("Description").fill(SPENT);
    await sheet.getByLabel("Cost each").fill("900");
    await sheet.getByRole("button", { name: "Record expense" }).click();
    const recorded = page.getByRole("table", { name: "Expenses" }).locator("tr", { hasText: SPENT });
    await expect(recorded).toContainText("Mediator");

    await page.goto("/settings/invoicing/expense-types");
    const remove = page.getByRole("button", { name: "Remove Mediator" });
    await expectHydrated(remove);
    await remove.click();
    await expect(said(page)).toContainText("Removed Mediator. Expenses that have it keep it.");
    await expect(types(page).getByRole("row", { name: /Mediator/ })).toHaveCount(0);

    await page.goto("/invoices/expenses");
    await expectHydrated(add);
    await expect(recorded).toContainText("Mediator");
    await add.click();
    await expect(sheet.getByLabel("Type").locator("option")).toHaveCount(7);
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await recorded.getByRole("button").first().click();
    const open = page.getByRole("dialog", { name: "Expense", exact: true });
    await expect(open.getByLabel("Type").locator("option:checked")).toHaveText("Mediator (removed)");
    await shot(page, "lists-3-removed-type");
    await open.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete this expense?" }).getByRole("button", { name: "Delete expense" }).click();
    await expect(said(page)).toContainText("Expense deleted");
  });

  test("adds a flat fee and bills it", async ({ page }) => {
    await page.goto("/settings/invoicing/flat-fees");
    const add = page.getByRole("button", { name: "Add flat fee" });
    await expectHydrated(add);
    await expect(fees(page).getByRole("row", { name: /LLC formation/ })).toContainText("$1,500.00");
    await add.click();
    const sheet = page.getByRole("dialog", { name: "Add flat fee" });
    await sheet.getByRole("textbox", { name: "Name" }).fill("Trademark filing");
    await sheet.getByRole("textbox", { name: "Price" }).fill("1,250");
    await sheet.getByRole("textbox", { name: "What the invoice says" }).fill("Filing a trademark application in one class");
    await sheet.getByRole("button", { name: "Add flat fee" }).click();
    await expect(said(page)).toContainText("Added Trademark filing");
    await expect(fees(page).getByRole("row", { name: /Trademark filing/ })).toContainText("$1,250.00");
    await shot(page, "lists-4-fees");
    await expectAccessible(page);

    await page.goto("/invoices");
    const create = page.getByRole("button", { name: "Create invoice" });
    await expectHydrated(create);
    await create.click();
    const dialog = page.getByRole("dialog", { name: "New invoice" });
    await dialog.getByRole("combobox", { name: "Matter" }).click();
    await page.getByRole("option", { name: DISPUTE }).click();
    await dialog.getByRole("button", { name: "Start draft" }).click();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}\/edit$/);
    const draft = new URL(page.url()).pathname;
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.getByRole("menuitem", { name: /Trademark filing/ })).toContainText("$1,250.00");
    await shot(page, "lists-5-add-item");
    await page.getByRole("menuitem", { name: /Trademark filing/ }).click();
    await expect(page.getByRole("textbox", { name: "Line 1 description" })).toHaveValue("Filing a trademark application in one class");
    await expect(page.getByTestId("invoice-total")).toHaveText("$1,250.00");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();

    // Removed from the list, it is still on the draft.
    await page.goto("/settings/invoicing/flat-fees");
    const remove = page.getByRole("button", { name: "Remove Trademark filing" });
    await expectHydrated(remove);
    await remove.click();
    await expect(said(page)).toContainText("Removed Trademark filing");
    await page.goto(draft);
    await expectHydrated(page.getByRole("button", { name: "Review invoice" }));
    await expect(page.getByTestId("invoice-total")).toHaveText("$1,250.00");
  });

  test("Undo brings a removed flat fee back", async ({ page }) => {
    await page.goto("/settings/invoicing/flat-fees");
    const remove = page.getByRole("button", { name: "Remove Lease review" });
    await expectHydrated(remove);
    await remove.click();
    await expect(fees(page).getByRole("row", { name: /Lease review/ })).toHaveCount(0);
    await said(page).getByRole("button", { name: "Undo" }).click();
    await expect(said(page)).toContainText("Lease review is back");
    await expect(fees(page).getByRole("row", { name: /Lease review/ })).toContainText("$900.00");
  });
});

test.describe("Dana on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });

  test("both lists fit", async ({ page }) => {
    for (const [path, heading] of [
      ["expense-types", "Add type"],
      ["flat-fees", "Add flat fee"],
    ] as const) {
      await page.goto(`/settings/invoicing/${path}`);
      await expectHydrated(page.getByRole("button", { name: heading }));
      expect(await fitsAcross(page)).toBe(true);
      await shot(page, `lists-6-phone-${path}`);
      await expectAccessible(page);
    }
  });
});

test.describe("Sam", () => {
  test.use({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });

  test("reads the lists and can't change them", async ({ page }) => {
    await page.goto("/settings/invoicing/flat-fees");
    await expect(fees(page).getByRole("row", { name: /Demand letter/ })).toContainText("$750.00");
    await expect(page.getByText("Only owners and admins can change it.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Add|Edit|Remove) / })).toHaveCount(0);
    await expectAccessible(page);
  });
});

test.describe("Priya", () => {
  test.use({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });

  test("chooses from the types, and doesn't see the settings", async ({ page }) => {
    await page.goto("/settings/invoicing/expense-types");
    await expect(page.getByText("Invoicing isn't open to your role")).toBeVisible();
    await expect(types(page)).toHaveCount(0);
    await page.goto("/invoices/expenses");
    const add = page.getByRole("button", { name: "New expense" });
    await expectHydrated(add);
    await add.click();
    await expect(page.getByRole("dialog", { name: "New expense" }).getByLabel("Type").locator("option")).toHaveCount(7);
  });
});
