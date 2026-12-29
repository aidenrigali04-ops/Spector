import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  addIntakeMatter,
  addPerson,
  AUTH_STATE,
  auditEventsFor,
  createTestClient,
  deleteClientsNamed,
  deletePeopleNamed,
  expectAccessible,
  expectHydrated,
  makeReadyToOpen,
  matterRow,
  memberId,
  partiesOn,
} from "./support";

/*
 * A matter's parties, from its record's Parties card: found by search, typed as a new organization,
 * or created in People, each in a role; a role changed, or a party removed with Undo, from its menu.
 * A name the last conflict search didn't cover puts cleared conflicts on hold for the conflicts reviewer,
 * who reopens the check with a reason. Every record here is made for the test, on a client no seed uses.
 */

const CLIENT = "Brackenfold Ironmongers";
const WITNESS = ["Ilsabet", "Varnock"] as const;
const NEWCOMER = ["Marit", "Olsenby"] as const;

const card = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
const field = (scope: Locator, label: string) => scope.locator(`dt:text-is("${label}") + dd`);
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });

async function openMatter(page: Page, id: string) {
  await page.goto(`/matters/${id}`);
  await expectHydrated(page.getByRole("button", { name: "Actions", exact: true }));
}

/** Add party, from the Parties card. */
async function addParty(page: Page) {
  await card(page, "Parties").getByRole("button", { name: "Add party" }).click();
  return page.getByRole("dialog", { name: "Add party" });
}

async function chooseRole(page: Page, sheet: Locator, role: string) {
  await sheet.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: role, exact: true }).click();
}

test.describe("a matter's parties, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    await deleteClientsNamed(CLIENT);
    await deletePeopleNamed(...WITNESS);
    await deletePeopleNamed(...NEWCOMER);
  });

  test("add a party by search with a role, change the role, remove with Undo", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    await addPerson(null, ...WITNESS, { title: "Surveyor", company: "Fallowmere Surveys" });
    const id = await addIntakeMatter(client, "BI-201", "Boundary dispute");
    await openMatter(page, id);
    const parties = card(page, "Parties");
    const rows = parties.getByRole("listitem");
    await expect(parties).toContainText("No parties on this matter yet.");

    let sheet = await addParty(page);
    await sheet.getByRole("searchbox", { name: "Who" }).fill("Varnock");
    await sheet.getByRole("radio", { name: /^Ilsabet Varnock/ }).click();
    await chooseRole(page, sheet, "Witness");
    await sheet.getByRole("button", { name: "Add party" }).click();
    await expect(sheet).toBeHidden();
    await expect(toasts(page).getByText("Party added")).toBeVisible();
    await expect(rows).toHaveText([/^Ilsabet Varnock\s*Surveyor at Fallowmere Surveys · Witness$/]);
    await expect(parties.getByRole("link", { name: "Ilsabet Varnock" })).toHaveAttribute("href", /^\/clients\/people\//);

    // The same person can hold a second role, but not the same one twice.
    sheet = await addParty(page);
    await sheet.getByRole("searchbox", { name: "Who" }).fill("Varnock");
    await sheet.getByRole("radio", { name: /^Ilsabet Varnock/ }).click();
    await chooseRole(page, sheet, "Witness");
    await sheet.getByRole("button", { name: "Add party" }).click();
    await expect(sheet.getByText("Ilsabet Varnock is already a witness on this matter.")).toBeVisible();
    await chooseRole(page, sheet, "Expert");
    await sheet.getByRole("button", { name: "Add party" }).click();
    await expect(sheet).toBeHidden();
    await expect(rows).toHaveText([/· Witness$/, /· Expert$/]);

    // Change role, from the party's menu.
    await parties.getByRole("button", { name: "Actions for Ilsabet Varnock, Witness" }).click();
    await page.getByRole("menuitemradio", { name: "Related party" }).click();
    await expect(rows).toHaveText([/· Related party$/, /· Expert$/]);
    await expect.poll(async () => (await partiesOn(id)).map((p) => p.role)).toEqual(["related_party", "expert"]);

    // Remove, dated and signed by the database; Undo brings the same party back.
    await parties.getByRole("button", { name: "Actions for Ilsabet Varnock, Expert" }).click();
    await page.getByRole("menuitem", { name: "Remove from matter" }).click();
    await expect(rows).toHaveText([/· Related party$/]);
    const rachel = await memberId("rachel.lee@haleortiz.example");
    await expect.poll(async () => (await partiesOn(id))[1]?.removed_by).toBe(rachel);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Added back to Boundary dispute")).toBeVisible();
    await expect(rows).toHaveText([/· Related party$/, /· Expert$/]);
    expect(await partiesOn(id)).toEqual([
      expect.objectContaining({ role: "related_party", name: "Ilsabet Varnock", removed_at: null }),
      expect.objectContaining({ role: "expert", name: "Ilsabet Varnock", removed_at: null, removed_by: null }),
    ]);
  });

  test("a new organization becomes a party, and so does someone new to People", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-202", "Freight claim");
    await openMatter(page, id);
    const parties = card(page, "Parties");

    let sheet = await addParty(page);
    await sheet.getByRole("searchbox", { name: "Who" }).fill("Thornquill Freight LLC");
    await sheet.getByRole("radio", { name: /Thornquill Freight LLC.*new organization/ }).click();
    await chooseRole(page, sheet, "Adverse party");
    // Nothing was searched on this matter yet: the first search will include it.
    await expect(sheet.getByText(/Conflicts go on hold|A new conflict search is due/)).toHaveCount(0);
    await sheet.getByRole("button", { name: "Add party" }).click();
    await expect(sheet).toBeHidden();
    await expect(parties.getByRole("listitem")).toHaveText([/^Thornquill Freight LLC\s*Adverse party$/]);
    await expect(parties.getByRole("link", { name: "Thornquill Freight LLC" })).toHaveCount(0);

    // Someone new: the typed name starts the form, and they join People with no client.
    sheet = await addParty(page);
    await sheet.getByRole("searchbox", { name: "Who" }).fill(NEWCOMER.join(" "));
    await sheet.getByRole("radio", { name: /^Create a person/ }).click();
    await expect(sheet.getByRole("textbox", { name: "First name" })).toHaveValue("Marit");
    await expect(sheet.getByRole("textbox", { name: "Last name" })).toHaveValue("Olsenby");
    await sheet.getByRole("textbox", { name: "Email" }).fill("marit.olsenby@thornquill.example");
    await sheet.getByRole("textbox", { name: "Company" }).fill("Thornquill Freight LLC");
    await chooseRole(page, sheet, "Opposing counsel");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: "Add party" }).click();
    await expect(sheet).toBeHidden();
    await expect(parties.getByRole("listitem")).toHaveText([/^Thornquill Freight LLC\s*Adverse party$/, /^Marit Olsenby\s*Thornquill Freight LLC · Opposing counsel$/]);
    await expect(parties.getByRole("link", { name: "Marit Olsenby" })).toHaveAttribute("href", /^\/clients\/people\/[0-9a-f-]{36}$/);
    expect(await partiesOn(id)).toEqual([
      expect.objectContaining({ role: "adverse_party", organization: "Thornquill Freight LLC", person_id: null, client_id: null }),
      expect.objectContaining({
        role: "opposing_counsel",
        name: "Marit Olsenby",
        email: "marit.olsenby@thornquill.example",
        company: "Thornquill Freight LLC",
        personClientId: null,
      }),
    ]);
  });

  test("adding an adverse party to a cleared matter holds it for the conflicts reviewer, who reopens the check", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-203", "Wharf lease", { stage: "Engagement", fee_terms: "hourly" });
    await makeReadyToOpen(id);
    await openMatter(page, id);
    const conflicts = card(page, "Conflicts");
    await expect(field(conflicts, "Status")).toHaveText("Cleared");

    const sheet = await addParty(page);
    await sheet.getByRole("searchbox", { name: "Who" }).fill("Pellmoor Docks");
    await sheet.getByRole("radio", { name: /Pellmoor Docks.*new organization/ }).click();
    await chooseRole(page, sheet, "Adverse party");
    // Said before it happens: the clearing didn't include this name.
    await expect(sheet.getByText("Conflicts go on hold: the conflicts reviewer decides whether to reopen the check.")).toBeVisible();
    await sheet.getByRole("button", { name: "Add party" }).click();
    await expect(sheet).toBeHidden();

    // Still cleared, on hold. With no reviewer named, the firm's owners are asked, so the person signed in is.
    await expect(field(conflicts, "Status")).toHaveText("Cleared");
    await expect(conflicts.getByText(/^On hold: a party was added after conflicts were cleared\. You're asked/)).toBeVisible();
    const asked = conflicts.getByRole("region", { name: "Party change: Pellmoor Docks" });
    await expect(asked).toContainText("No record, name or alias in common with the cleared parties.");
    expect(await matterRow(id)).toMatchObject({ conflicts_status: "cleared", conflicts_stale: true, conflicts_on_hold: true });
    expect((await auditEventsFor(id)).find((e) => e.action === "matter.conflicts_held")?.details).toEqual({
      party_id: expect.any(String),
      role: "adverse_party",
      recheck_id: expect.any(String),
    });

    // A reason first; then reopening puts the matter In review, and a new search is due before it clears again.
    await asked.getByRole("button", { name: "Reopen the check" }).click();
    await expect(asked.getByRole("alert")).toHaveText("Say why before you decide.");
    await asked.getByRole("textbox", { name: "Why, for Pellmoor Docks" }).fill("New landlord on the other side: search before we go on.");
    await asked.getByRole("button", { name: "Reopen the check" }).click();
    await expect(field(conflicts, "Status")).toHaveText("In review");
    await expect(conflicts.getByText(/^On hold/)).toHaveCount(0);
    await expect(conflicts.getByText("Parties or their names changed after the last search. Search again before clearing.")).toBeVisible();
    expect(await matterRow(id)).toMatchObject({ conflicts_status: "in_review", conflicts_stale: true, conflicts_on_hold: false });

    // A search that includes the new name lets the matter be cleared again.
    await conflicts.getByRole("button", { name: "Search again" }).click();
    await expect(conflicts.getByText(/Parties or their names changed after the last search/)).toHaveCount(0);
    await conflicts.getByRole("button", { name: "Mark cleared" }).click();
    await expect(field(conflicts, "Status")).toHaveText("Cleared");
    expect(await matterRow(id)).toMatchObject({ conflicts_status: "cleared", conflicts_stale: false });
  });
});
