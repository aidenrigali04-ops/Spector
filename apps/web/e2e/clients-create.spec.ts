import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, auditEventsFor, clientsNamed, deleteClientsNamed, expectAccessible, expectHydrated } from "./support";

/*
 * Create client, with the conflict search a firm runs before taking anyone on: as the name is
 * typed, Specter lists the clients, former clients and parties that share a word with it. The
 * lawyer decides; the search on the name that was saved goes into the audit log as evidence.
 */

const NEW_CLIENTS = ["Bluefin Cafe", "Harbor Light Bakery"];

const sheet = (page: Page) => page.getByRole("dialog", { name: "Create client" });
const nameField = (page: Page) => sheet(page).getByRole("textbox", { name: "Name" });
const conflicts = (page: Page) => sheet(page).getByRole("region", { name: "Conflict check" });
/** A name the check found, and why: its status, or its role on a matter. */
const hit = (page: Page, name: string, why: string) => conflicts(page).getByRole("listitem").filter({ hasText: name }).filter({ hasText: why });
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

/**
 * The clients index, once all of it has hydrated. The list streams in after the header, so the
 * header's Create client works first; a sheet opened before the list hydrates hides HTML React
 * hasn't claimed yet.
 */
async function gotoClients(page: Page) {
  await page.goto("/clients");
  await expectHydrated(page.getByRole("table", { name: "Clients" }));
}

/** Opens Create client from the index's header. */
async function openCreate(page: Page) {
  await gotoClients(page);
  await page.getByRole("button", { name: "Create client" }).click();
  await expect(sheet(page)).toBeVisible();
}

test.describe("Create client, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test.beforeEach(async () => {
    for (const name of NEW_CLIENTS) await deleteClientsNamed(name);
  });
  test.afterEach(async () => {
    for (const name of NEW_CLIENTS) await deleteClientsNamed(name);
  });

  test("typing a name lists the clients, former clients and parties it could conflict with", async ({ page }) => {
    await openCreate(page);
    await expect(nameField(page)).toBeFocused();

    await nameField(page).fill("Jones");
    await expect(hit(page, "Robert Jones", "Adverse party on Smith v. Jones (1030.003)")).toBeVisible();
    await nameField(page).fill("Greer");
    await expect(hit(page, "Helen Greer", "Client")).toBeVisible();
    await nameField(page).fill("Bluefin Cafe");
    await expect(conflicts(page)).toContainText("No matches in clients, former clients or parties");
    await expectAccessible(page);
  });

  test("Create client saves once, even double-clicked, keeps the search as evidence and opens the client beside the list", async ({ page }) => {
    await openCreate(page);
    await nameField(page).fill("Bluefin Cafe");
    await expect(conflicts(page)).toContainText("No matches in clients, former clients or parties");
    await expect(sheet(page).getByRole("radio", { name: "Lead" })).toBeChecked();

    await sheet(page).getByRole("button", { name: "Create client" }).dblclick();
    await expect(toast(page, "Client created")).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    const panel = page.getByRole("complementary", { name: "Preview" }).getByRole("tabpanel");
    await expect(panel.getByRole("heading", { name: "Bluefin Cafe" })).toBeVisible();
    await expect(panel.getByText("Organization · Lead", { exact: true })).toBeVisible();

    const created = await clientsNamed("Bluefin Cafe");
    expect(created).toEqual([expect.objectContaining({ status: "lead" })]);
    expect(await auditEventsFor(created[0]!.id)).toEqual([
      { action: "client.created", details: { conflict_check: { query: "Bluefin Cafe", hits: [] } } },
    ]);
  });

  test("works by keyboard alone, and Esc leaves without saving", async ({ page }) => {
    await gotoClients(page);
    const open = page.getByRole("button", { name: "Create client" });
    await open.focus();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();

    // Esc closes it, saves nothing, and puts the keyboard back on Create client.
    await expect(nameField(page)).toBeFocused();
    await page.keyboard.type("Bluefin Cafe");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(await clientsNamed("Bluefin Cafe")).toEqual([]);

    // Enter in the form saves it.
    await page.keyboard.press("Enter");
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue("");
    await page.keyboard.type("Harbor Light Bakery");
    // The conflict check isn't a stop on the way; the next field says it can be left empty.
    await page.keyboard.press("Tab");
    await expect(sheet(page).getByRole("textbox", { name: "Email Optional", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(toast(page, "Client created")).toBeVisible();
    expect(await clientsNamed("Harbor Light Bakery")).toHaveLength(1);
  });
});
