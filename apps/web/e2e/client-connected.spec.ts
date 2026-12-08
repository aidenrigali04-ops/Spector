import { expect, test, type Page } from "@playwright/test";
import {
  addMatter,
  addPerson,
  AUTH_STATE,
  createTestClient,
  deleteClientsNamed,
  deletePeopleNamed,
  expectAccessible,
  expectHydrated,
  markClientDeleted,
  markMatterDeleted,
  mattersOn,
  memberId,
  peopleAt,
  personRow,
  setPersonClient,
} from "./support";

/*
 * A client's cards, as HubSpot's: + Add on People adds someone (found in People, or created), a
 * contact's menu sets their roles or takes them off the client, and + Add on Matters opens a
 * matter with the next number. Every client and person here is made for the test, and removed.
 */

const CREATED = "Wexford Ceramics";
const LINKED = "Halberd Freight";
const OTHER = "Corbin Brickworks";
const ROLES = "Ashdown Optics";
const MATTERS = "Kestrel Paper Co.";
const KEYS = "Marlow Bindery";
const GONE = "Thornbury Mills";
const PEOPLE: [string, string][] = [
  ["Ilse", "Varga"],
  ["Tobias", "Lindqvist"],
  ["Odile", "Abernathy"],
  ["Wren", "Ashcombe"],
  ["Marit", "Solberg"],
  ["Perrin", "Halloway"],
];

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const peopleCard = (page: Page) => page.getByRole("region", { name: /^People/ });
const mattersCard = (page: Page) => page.getByRole("region", { name: /^Matters/ });

async function openRecord(page: Page, id: string) {
  await page.goto(`/clients/${id}`);
  await expectHydrated(peopleCard(page).getByRole("button", { name: "Add person" }));
}

test.describe("a client's cards, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    for (const name of [CREATED, LINKED, OTHER, ROLES, MATTERS, KEYS, GONE]) await deleteClientsNamed(name);
    for (const [first, last] of PEOPLE) await deletePeopleNamed(first, last);
  });

  test("Add on the People card creates a contact with roles", async ({ page }) => {
    const id = await createTestClient(CREATED);
    await openRecord(page, id);
    await peopleCard(page).getByRole("button", { name: "Add person" }).click();
    const sheet = page.getByRole("dialog", { name: "Add person" });
    // Finding them comes first, so no one is entered twice.
    await expect(sheet.getByRole("searchbox", { name: "Find someone in People" })).toBeFocused();

    const first = sheet.getByRole("textbox", { name: "First name" });
    await sheet.getByRole("button", { name: "Create person" }).click();
    await expect(first).toHaveAccessibleDescription("Enter a first name.");
    await expect(first).toBeFocused();

    await first.fill("Ilse");
    await sheet.getByRole("textbox", { name: "Last name" }).fill("Varga");
    await sheet.getByRole("textbox", { name: "Email" }).fill("ilse.varga@wexford.example");
    await sheet.getByRole("textbox", { name: "Phone" }).fill("(212) 555-0150");
    await sheet.getByRole("textbox", { name: "Title" }).fill("Chief financial officer");
    await sheet.getByRole("checkbox", { name: "Billing contact" }).check();
    await sheet.getByRole("button", { name: "Create person" }).click();

    await expect(toasts(page).getByText("Person added")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    const row = peopleCard(page).getByRole("listitem").filter({ hasText: "Ilse Varga" });
    await expect(row).toContainText("Chief financial officer");
    await expect(row).toContainText("Billing contact");

    const rachel = await memberId("rachel.lee@haleortiz.example");
    expect(await peopleAt(id)).toEqual([
      expect.objectContaining({
        first_name: "Ilse",
        last_name: "Varga",
        email: "ilse.varga@wexford.example",
        phone: "(212) 555-0150",
        title: "Chief financial officer",
        client_roles: ["billing_contact"],
        created_by: rachel,
      }),
    ]);
  });

  test("someone in People with no client can be added", async ({ page }) => {
    const id = await createTestClient(LINKED);
    const other = await createTestClient(OTHER);
    const tobias = await addPerson(null, "Tobias", "Lindqvist", { email: "tobias@lindqvist.example", title: "Controller" });
    const odile = await addPerson(null, "Odile", "Abernathy");
    await openRecord(page, id);
    await peopleCard(page).getByRole("button", { name: "Add person" }).click();
    const sheet = page.getByRole("dialog", { name: "Add person" });

    // Entered again by mistake, they're pointed to instead.
    await sheet.getByRole("textbox", { name: "First name" }).fill("Tobias");
    const email = sheet.getByRole("textbox", { name: "Email" });
    await email.fill("Tobias@Lindqvist.example");
    await sheet.getByRole("button", { name: "Create person" }).click();
    await expect(email).toHaveAccessibleDescription("Tobias Lindqvist is already in People with this email. Find them above to add them.");

    // Someone a colleague adds to another client while the list is open stays there.
    const search = sheet.getByRole("searchbox", { name: "Find someone in People" });
    await search.fill("abernathy");
    const listed = sheet.getByRole("listitem").filter({ hasText: "Odile Abernathy" });
    await expect(listed).toBeVisible();
    await setPersonClient(odile, other);
    await listed.getByRole("button", { name: "Add Odile Abernathy" }).click();
    await expect(sheet.getByRole("alert")).toHaveText(`Odile Abernathy is already a contact at ${OTHER}.`);
    await expect(listed).toHaveCount(0);

    await search.fill("lindq");
    const found = sheet.getByRole("listitem").filter({ hasText: "Tobias Lindqvist" });
    await expect(found).toContainText("Controller");
    await found.getByRole("button", { name: "Add Tobias Lindqvist" }).click();
    await expect(toasts(page).getByText("Person added")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(peopleCard(page).getByRole("listitem").filter({ hasText: "Tobias Lindqvist" })).toBeVisible();
    expect(await personRow(tobias)).toMatchObject({ client_id: id, client_roles: [] });
    expect(await personRow(odile)).toMatchObject({ client_id: other });
  });

  test("someone whose client was deleted is found and added, and no message names the deleted client", async ({ page }) => {
    const id = await createTestClient(LINKED);
    const gone = await createTestClient(GONE);
    const perrin = await addPerson(gone, "Perrin", "Halloway", { email: "perrin@halloway.example", title: "Buyer" });
    await markClientDeleted(gone, "rachel.lee@haleortiz.example");
    await openRecord(page, id);
    await peopleCard(page).getByRole("button", { name: "Add person" }).click();
    const sheet = page.getByRole("dialog", { name: "Add person" });

    // People lists them at no client, so they're pointed to like anyone there.
    await sheet.getByRole("textbox", { name: "First name" }).fill("Perrin");
    const email = sheet.getByRole("textbox", { name: "Email" });
    await email.fill("Perrin@Halloway.example");
    await sheet.getByRole("button", { name: "Create person" }).click();
    await expect(email).toHaveAccessibleDescription("Perrin Halloway is already in People with this email. Find them above to add them.");

    await sheet.getByRole("searchbox", { name: "Find someone in People" }).fill("halloway");
    const found = sheet.getByRole("listitem").filter({ hasText: "Perrin Halloway" });
    await expect(found).toContainText("Buyer");
    await found.getByRole("button", { name: "Add Perrin Halloway" }).click();
    await expect(toasts(page).getByText("Person added")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(peopleCard(page).getByRole("listitem").filter({ hasText: "Perrin Halloway" })).toBeVisible();
    expect(await personRow(perrin)).toMatchObject({ client_id: id, client_roles: [] });
  });

  test("a contact's roles change from the card, and Remove takes them off with Undo", async ({ page }) => {
    const id = await createTestClient(ROLES);
    const wren = await addPerson(id, "Wren", "Ashcombe", { roles: ["primary_contact"] });
    await openRecord(page, id);
    const row = peopleCard(page).getByRole("listitem").filter({ hasText: "Wren Ashcombe" });
    await expect(row).toContainText("Primary contact");

    await row.getByRole("button", { name: "Actions for Wren Ashcombe" }).click();
    const menu = page.getByRole("menu");
    const role = (name: string) => menu.getByRole("menuitemcheckbox", { name });
    await expect(role("Primary contact")).toHaveAttribute("aria-checked", "true");
    await role("Decision maker").click();
    // The menu stays open, so roles can be set one after another.
    await expect(role("Decision maker")).toHaveAttribute("aria-checked", "true");
    await expect(row).toContainText("Decision maker");
    await expect.poll(async () => (await personRow(wren)).client_roles).toEqual(["primary_contact", "decision_maker"]);
    await role("Primary contact").click();
    await expect(role("Primary contact")).toHaveAttribute("aria-checked", "false");
    await expect.poll(async () => (await personRow(wren)).client_roles).toEqual(["decision_maker"]);

    // Remove takes them off the client; they stay in People, and Undo brings them back with their roles.
    await menu.getByRole("menuitem", { name: `Remove from ${ROLES}` }).click();
    await expect(toasts(page).getByText(`Removed from ${ROLES}`)).toBeVisible();
    await expect(row).toHaveCount(0);
    await expect.poll(async () => (await personRow(wren)).client_id).toBeNull();
    expect(await personRow(wren)).toMatchObject({ client_roles: [], deleted_at: null });
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(row).toContainText("Decision maker");
    expect(await personRow(wren)).toMatchObject({ client_id: id, client_roles: ["decision_maker"] });
  });

  test("Create matter's number skips a deleted matter's, on the record and from the Matters index", async ({ page }) => {
    const id = await createTestClient(MATTERS, { practice_area: "Commercial" });
    await addMatter(id, "9402.009", "Supply agreement");
    // Deleted, and restorable: its number is still its own.
    await markMatterDeleted(await addMatter(id, "9402.014", "Warehouse lease"), "rachel.lee@haleortiz.example");
    await openRecord(page, id);
    await mattersCard(page).getByRole("button", { name: "Add matter" }).click();
    const sheet = page.getByRole("dialog", { name: "Create matter" });
    await expect(sheet.getByRole("textbox", { name: "Number" })).toHaveValue("9402.015");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await page.goto("/matters");
    await page.getByRole("button", { name: "Create matter" }).click();
    const picker = sheet.getByRole("combobox", { name: "Client" });
    await picker.fill("kestrel paper");
    await sheet.getByRole("option", { name: /^Kestrel Paper Co\./ }).click();
    await expect(sheet.getByRole("textbox", { name: "Number" })).toHaveValue("9402.015");
  });

  test("Create matter suggests the next number and adds the matter in intake", async ({ page }) => {
    const id = await createTestClient(MATTERS, { practice_area: "Commercial" });
    await addMatter(id, "9402.009", "Supply agreement");
    await addMatter(id, "9402.014", "Warehouse lease");
    await openRecord(page, id);
    await mattersCard(page).getByRole("button", { name: "Add matter" }).click();
    const sheet = page.getByRole("dialog", { name: "Create matter" });
    const name = sheet.getByRole("textbox", { name: "Name" });
    const number = sheet.getByRole("textbox", { name: "Number" });
    await expect(name).toBeFocused();
    await expect(number).toHaveValue("9402.015");
    await expect(sheet.getByRole("combobox", { name: "Practice area" })).toHaveText("Commercial");
    await expect(sheet.getByRole("combobox", { name: "Lead" })).toHaveText("Rachel Lee");

    // A matter needs a name, and a number no other matter has.
    await sheet.getByRole("button", { name: "Create matter" }).click();
    await expect(name).toHaveAccessibleDescription("Give the matter a name.");
    await name.fill("Asset purchase");
    await number.fill("9402.014");
    await sheet.getByRole("button", { name: "Create matter" }).click();
    await expect(number).toHaveAccessibleDescription("Matter 9402.014 already exists. Use another number.");
    await number.fill("9402.015");
    await sheet.getByRole("button", { name: "Create matter" }).click();

    await expect(toasts(page).getByText("Matter created")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    const row = mattersCard(page).getByRole("listitem").filter({ hasText: "9402.015" });
    await expect(row).toContainText("Asset purchase");
    await expect(row).toContainText("Intake · New lead");
    const rachel = await memberId("rachel.lee@haleortiz.example");
    expect((await mattersOn(id)).at(-1)).toEqual({
      number: "9402.015",
      name: "Asset purchase",
      status: "intake",
      practice_area: "Commercial",
      lead_id: rachel,
      // Opened means opened: a matter in intake has no opened date yet.
      opened_on: null,
      created_by: rachel,
    });
  });

  test("the card dialogs work by keyboard and pass axe", async ({ page }) => {
    const id = await createTestClient(KEYS);
    await addPerson(id, "Marit", "Solberg");
    await openRecord(page, id);

    const addPersonButton = peopleCard(page).getByRole("button", { name: "Add person" });
    await addPersonButton.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Add person" });
    await expect(sheet.getByRole("searchbox", { name: "Find someone in People" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(addPersonButton).toBeFocused();

    // A contact's menu opens on Enter, starts at its first role, and Space sets it.
    const actions = peopleCard(page).getByRole("button", { name: "Actions for Marit Solberg" });
    await actions.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitemcheckbox", { name: "Primary contact" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press(" ");
    await expect(menu.getByRole("menuitemcheckbox", { name: "Primary contact" })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(actions).toBeFocused();
    await expect(peopleCard(page).getByRole("listitem").filter({ hasText: "Marit Solberg" })).toContainText("Primary contact");

    // Create matter by keyboard: with no matters to follow, the number is typed; Enter creates it.
    const addMatterButton = mattersCard(page).getByRole("button", { name: "Add matter" });
    await addMatterButton.focus();
    await page.keyboard.press("Enter");
    const matter = page.getByRole("dialog", { name: "Create matter" });
    await expect(matter.getByRole("textbox", { name: "Name" })).toBeFocused();
    await expect(matter.getByRole("textbox", { name: "Number" })).toHaveValue("");
    await expectAccessible(page);
    await page.keyboard.type("General counsel services");
    await page.keyboard.press("Tab");
    await expect(matter.getByRole("textbox", { name: "Number" })).toBeFocused();
    await page.keyboard.type("9403.001");
    await page.keyboard.press("Enter");
    await expect(toasts(page).getByText("Matter created")).toBeVisible();
    await expect(matter).toHaveCount(0);
    await expect(addMatterButton).toBeFocused();
    await expect(mattersCard(page).getByRole("listitem").filter({ hasText: "9403.001" })).toContainText("General counsel services");
  });
});
