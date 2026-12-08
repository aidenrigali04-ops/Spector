import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, auditEventsFor, clientsNamed, createTestClient, deleteClientsNamed, expectAccessible, expectHydrated, markClientDeleted } from "./support";

/*
 * Create client, with the conflict search a firm runs before taking anyone on: as the name is
 * typed, Spector lists the clients, former clients and parties that share a word with it. The
 * lawyer decides; the search on the name that was saved goes into the audit log as evidence.
 */

const DELETED_LEAD = "Marrowfinch Tailoring";
const NEW_CLIENTS = ["Bluefin Cafe", "Harbor Light Bakery", "Jones Bakery", DELETED_LEAD];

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

  test("a lead that was deleted still shows in the check, marked deleted: it may be a prospective client", async ({ page }) => {
    const lead = await createTestClient(DELETED_LEAD, { status: "lead" });
    await markClientDeleted(lead, "rachel.lee@haleortiz.example");
    await openCreate(page);
    await nameField(page).fill("Marrowfinch");
    await expect(hit(page, DELETED_LEAD, "Deleted lead")).toBeVisible();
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

  test("a name sent before its check is on screen waits for the check, and stops on what it finds", async ({ page }) => {
    await openCreate(page);
    await nameField(page).fill("Jones Bakery");
    await nameField(page).press("Enter");

    await expect(hit(page, "Robert Jones", "Adverse party on Smith v. Jones (1030.003)")).toBeVisible();
    await expect(conflicts(page)).toContainText("Not saved yet");
    await expect(sheet(page)).toBeVisible();
    expect(await clientsNamed("Jones Bakery")).toEqual([]);

    // Seen, it's the lawyer's call: Create client again saves it, with the search as evidence.
    await nameField(page).press("Enter");
    await expect(toast(page, "Client created")).toBeVisible();
    const created = await clientsNamed("Jones Bakery");
    expect(created).toHaveLength(1);
    const [event] = await auditEventsFor(created[0]!.id);
    expect(event?.details).toMatchObject({
      conflict_check: {
        query: "Jones Bakery",
        hits: expect.arrayContaining([expect.objectContaining({ name: "Robert Jones", role: "adverse_party" })]),
      },
    });
  });

  test("a clear name sent before its check is back saves at once", async ({ page }) => {
    await openCreate(page);
    await nameField(page).fill("Bluefin Cafe");
    await nameField(page).press("Enter");

    await expect(toast(page, "Client created")).toBeVisible();
    expect(await clientsNamed("Bluefin Cafe")).toHaveLength(1);
  });

  test("a check that didn't run stops the save until Create client is pressed again", async ({ page }) => {
    await page.route("**/api/crm/conflicts", (route) => route.fulfill({ status: 503 }));
    await openCreate(page);
    await nameField(page).fill("Bluefin Cafe");
    await nameField(page).press("Enter");

    await expect(conflicts(page)).toContainText("The conflict check didn't run.");
    await expect(conflicts(page).getByRole("alert")).toHaveText(
      "Not saved yet. Try the check again, or press Create client to save anyway.",
    );
    expect(await clientsNamed("Bluefin Cafe")).toEqual([]);

    // Saved anyway, the database runs the search itself and keeps it as evidence.
    await nameField(page).press("Enter");
    await expect(toast(page, "Client created")).toBeVisible();
    const created = await clientsNamed("Bluefin Cafe");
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
    // Its hits on screen, Enter saves: the lawyer has seen them.
    await expect(conflicts(page).getByRole("status")).toContainText("possible conflicts");
    await page.keyboard.press("Enter");
    await expect(toast(page, "Client created")).toBeVisible();
    expect(await clientsNamed("Harbor Light Bakery")).toHaveLength(1);
  });
});
