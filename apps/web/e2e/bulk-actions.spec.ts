import { expect, test, type Page } from "@playwright/test";
import {
  addClientsWithTasks,
  addMatter,
  addPerson,
  asMember,
  AUTH_STATE,
  clientSnapshot,
  clientsNamed,
  clientValues,
  createTestClient,
  deleteClientsNamedLike,
  expectHydrated,
  memberId,
  personRow,
  restoreClientSnapshot,
  type ClientSnapshot,
} from "./support";

/*
 * Working on many clients at once, as in HubSpot: select a page or everything the filters match, then
 * assign, edit or delete them from the bar that takes the filters' place, with Undo for 5 seconds.
 * At Hale & Ortiz LLP (150 clients, 15 of them leads). Every test puts the firm back as it found it.
 */

const filters = (page: Page) => page.getByRole("search", { name: "Filter clients" });
const bulk = (page: Page) => page.getByRole("toolbar", { name: "Selected clients" });
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
const PREFIX = "Bulkwork";

test.describe("bulk work on clients at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  let before: ClientSnapshot;
  test.beforeAll(async () => {
    before = await clientSnapshot();
  });
  test.afterEach(async () => {
    await deleteClientsNamedLike(PREFIX);
    await restoreClientSnapshot(before);
  });

  test("select all 150 and assign them, then Undo", async ({ page }) => {
    const priya = await memberId("priya.shah@haleortiz.example");
    await page.goto("/clients");
    await expect(range(page)).toHaveText("1–25 of 150");
    const pageBox = table(page).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);
    await pageBox.click();

    // The bar takes the filters' place, and offers the rest of the list.
    const bar = bulk(page);
    await expect(bar.getByText("25 selected")).toBeVisible();
    await expect(filters(page)).toBeHidden();
    await bar.getByRole("button", { name: "Select all 150 clients" }).click();
    await expect(bar.getByText("All 150 selected")).toBeVisible();

    // Another page shows every row still chosen.
    await page.getByRole("link", { name: "Page 2" }).click();
    await expect(range(page)).toHaveText("26–50 of 150");
    await expect(table(page).getByRole("checkbox", { name: "Select all on this page" })).toBeChecked();
    await expect(bar.getByText("All 150 selected")).toBeVisible();

    await bar.getByRole("button", { name: "Assign attorney" }).click();
    await page.getByRole("menuitem", { name: "Priya Shah" }).click();
    await expect(toasts(page).getByText("Assigned 150 clients to Priya Shah")).toBeVisible();
    // Done, the selection clears and the filters come back.
    await expect(filters(page)).toBeVisible();
    await expect.poll(async () => (await clientSnapshot()).every((c) => c.responsible_id === priya)).toBe(true);

    // Undo puts back who had each one, not "nobody".
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Assignment undone")).toBeVisible();
    const after = await clientSnapshot();
    expect(after.map((c) => [c.id, c.responsible_id])).toEqual(before.map((c) => [c.id, c.responsible_id]));
  });

  test("Edit status on a page of leads", async ({ page }) => {
    await page.goto("/clients?view=leads");
    await expect(range(page)).toHaveText("1–15 of 15");
    const pageBox = table(page).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);

    // Esc lets go of a selection.
    await pageBox.click();
    const bar = bulk(page);
    await expect(bar.getByText("15 selected")).toBeVisible();
    // Every lead is on this page: there's no more to select.
    await expect(bar.getByRole("button", { name: /^Select all/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(bar).toBeHidden();
    await expect(filters(page)).toBeVisible();

    await pageBox.click();
    await bar.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit 15 clients" });
    await dialog.getByRole("combobox", { name: "Property" }).click();
    await page.getByRole("option", { name: "Status", exact: true }).click();
    await dialog.getByRole("combobox", { name: "Value" }).click();
    await page.getByRole("option", { name: "Client", exact: true }).click();
    await dialog.getByRole("button", { name: "Update 15 clients" }).click();

    await expect(toasts(page).getByText("Set Status to Client on 15 clients")).toBeVisible();
    await expect(page.getByText("No leads right now")).toBeVisible();
    const leads = before.filter((c) => c.status === "lead").map((c) => c.id);
    await expect
      .poll(async () => (await clientSnapshot()).filter((c) => leads.includes(c.id)).every((c) => c.status === "client"))
      .toBe(true);

    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Change undone")).toBeVisible();
    await expect(range(page)).toHaveText("1–15 of 15");
    expect((await clientSnapshot()).filter((c) => c.status === "lead").map((c) => c.id)).toEqual(leads);
  });

  test("Delete skips clients with matters, and Undo restores the rest", async ({ page }) => {
    await page.goto("/clients");
    const pageBox = table(page).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);
    // Past 25, Delete asks first; Cancel deletes nothing.
    await pageBox.click();
    const bar = bulk(page);
    await bar.getByRole("button", { name: "Select all 150 clients" }).click();
    await bar.getByRole("button", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Delete 150 clients?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(bar.getByText("All 150 selected")).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await clientSnapshot()).toHaveLength(150);

    await createTestClient(`${PREFIX} Alder LLC`, { status: "lead" });
    await createTestClient(`${PREFIX} Birch LLC`, { status: "lead" });
    const cedar = await createTestClient(`${PREFIX} Cedar LLC`);
    await addMatter(cedar, "BW-001", "Cedar lease");

    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–3 of 3");
    await expectHydrated(pageBox);
    await pageBox.click();
    await expect(bar.getByText("3 selected")).toBeVisible();
    await bar.getByRole("button", { name: "Delete" }).click();

    await expect(toasts(page).getByText("Deleted 2 clients. 1 wasn't: it has matters")).toBeVisible();
    await expect(range(page)).toHaveText("1–1 of 1");
    await expect(table(page).getByRole("link", { name: `${PREFIX} Cedar LLC` })).toBeVisible();
    expect(await clientsNamed(`${PREFIX} Alder LLC`)).toEqual([]);

    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Restored 2 clients")).toBeVisible();
    await expect(range(page)).toHaveText("1–3 of 3");
    expect(await clientsNamed(`${PREFIX} Alder LLC`)).toHaveLength(1);
  });

  test("Undo leaves what a colleague changed since, and says so", async ({ page }) => {
    const [rachel, marcus] = await Promise.all([memberId("rachel.lee@haleortiz.example"), memberId("marcus.ortiz@haleortiz.example")]);
    const ids = await addClientsWithTasks(PREFIX, 3, "rachel.lee@haleortiz.example");
    const colleague = await asMember("marcus.ortiz@haleortiz.example");
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–3 of 3");
    const pageBox = table(page).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);
    await pageBox.click();
    await bulk(page).getByRole("button", { name: "Assign attorney" }).click();
    await page.getByRole("menuitem", { name: "Priya Shah" }).click();
    await expect(toasts(page).getByText("Assigned 3 clients to Priya Shah")).toBeVisible();

    // Marcus takes one of them before Undo: Undo leaves his choice, and says it did.
    const taken = await colleague.from("clients").update({ responsible_id: marcus }).eq("id", ids[0]!).select("id");
    expect(taken.error).toBeNull();
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Assignment undone, except 1 client changed since")).toBeVisible();
    const after = await Promise.all(ids.map(async (id) => (await clientValues(id)).responsible_id));
    expect(after).toEqual([marcus, rachel, rachel]);
  });

  test("from the keyboard: the selection is announced, and focus comes back to the list when the bar goes", async ({ page }) => {
    await addClientsWithTasks(PREFIX, 3, "rachel.lee@haleortiz.example");
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–3 of 3");
    const pageBox = table(page).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);
    await pageBox.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("status", { name: "Selection" })).toHaveText("3 clients selected");

    // Clear selection takes the bar away: focus goes back to the list, not to the top of the page.
    await bulk(page).getByRole("button", { name: "Clear selection" }).focus();
    await page.keyboard.press("Enter");
    await expect(bulk(page)).toBeHidden();
    await expect(pageBox).toBeFocused();

    // So does finishing a change from its menu.
    await page.keyboard.press("Space");
    await bulk(page).getByRole("button", { name: "Assign attorney" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Priya Shah" }).focus();
    await page.keyboard.press("Enter");
    await expect(toasts(page).getByText("Assigned 3 clients to Priya Shah")).toBeVisible();
    await expect(pageBox).toBeFocused();
  });

  test("Select all is the list as it is when the change runs: Assign takes a newcomer, Delete asks to select again", async ({ page }) => {
    await addClientsWithTasks(PREFIX, 26, "rachel.lee@haleortiz.example");
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–25 of 26");
    const pageBox = table(page).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);
    await pageBox.click();
    const bar = bulk(page);
    await bar.getByRole("button", { name: "Select all 26 clients" }).click();
    await expect(bar.getByText("All 26 selected")).toBeVisible();

    // A colleague adds one that matches: Assign is for the list as it is now, so it's assigned too.
    await createTestClient(`${PREFIX} Newcomer LLC`);
    await bar.getByRole("button", { name: "Assign attorney" }).click();
    await page.getByRole("menuitem", { name: "Priya Shah" }).click();
    await expect(toasts(page).getByText("Assigned 27 clients to Priya Shah")).toBeVisible();

    // Delete can't be undone the same way: one more since selecting, and it asks to select again.
    await expect(range(page)).toHaveText("1–25 of 27");
    await pageBox.click();
    await bar.getByRole("button", { name: "Select all 27 clients" }).click();
    await createTestClient(`${PREFIX} Latecomer LLC`);
    await bar.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog", { name: "Delete 27 clients?" }).getByRole("button", { name: "Delete 27 clients" }).click();
    await expect(toasts(page).getByText("The list changed since you selected it: 28 match now. Select them again.")).toBeVisible();
    expect(await clientsNamed(`${PREFIX} Latecomer LLC`)).toHaveLength(1);
    expect(await clientsNamed(`${PREFIX} 001`)).toHaveLength(1);
  });
});

test.describe("bulk work on people at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    await deleteClientsNamedLike(PREFIX);
  });

  test("Undo puts back contact roles chosen in any order", async ({ page }) => {
    const at = await createTestClient(`${PREFIX} Roles LLC`);
    const people = [await addPerson(at, "Avery", `${PREFIX}`, { roles: ["billing_contact"] }), await addPerson(at, "Blake", `${PREFIX}`)];
    await page.goto(`/clients/people?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–2 of 2");
    const pageBox = page.getByRole("table", { name: "People" }).getByRole("checkbox", { name: "Select all on this page" });
    await expectHydrated(pageBox);
    await pageBox.click();
    const bar = page.getByRole("toolbar", { name: "Selected people" });
    await bar.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit 2 people" });
    await dialog.getByRole("combobox", { name: "Property" }).click();
    await page.getByRole("option", { name: "Contact roles", exact: true }).click();
    // Chosen out of their usual order.
    await dialog.getByRole("checkbox", { name: "Decision maker" }).click();
    await dialog.getByRole("checkbox", { name: "Primary contact" }).click();
    await dialog.getByRole("button", { name: "Update 2 people" }).click();
    await expect(toasts(page).getByText("Set Contact roles to Decision maker, Primary contact on 2 people")).toBeVisible();
    await expect.poll(async () => (await personRow(people[1]!)).client_roles).toEqual(["primary_contact", "decision_maker"]);

    // Nobody changed them since: Undo puts each one back, and blames no one.
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Change undone", { exact: true })).toBeVisible();
    expect((await personRow(people[0]!)).client_roles).toEqual(["billing_contact"]);
    expect((await personRow(people[1]!)).client_roles).toEqual([]);
  });
});
