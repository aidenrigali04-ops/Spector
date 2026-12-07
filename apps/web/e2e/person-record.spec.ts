import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  activitiesOn,
  addMatter,
  addPartyPerson,
  addPerson,
  AUTH_STATE,
  clientIdByName,
  createTestClient,
  deleteClientsNamed,
  deletePeopleNamed,
  expectAccessible,
  expectHydrated,
  markPersonDeleted,
  personIdByName,
  personRow,
} from "./support";

/*
 * A person's record, as HubSpot's contact record: who they are and their properties on the left,
 * what's due and what happened with them in the middle, their client and the matters they're a
 * party on at the right. Acme Corp's general counsel, Jordan Park, and Evan Brooks, opposing
 * counsel on Acme's lease renewal, are seeded; every other client and person is made for the test.
 */

const NY = "America/New_York";
const DAY = 86_400_000;

const EMPLOYER = "Kestrel Joinery";
const CALLED = "Larkhill Ceramics";
const LEFT = "Wrenfield Optics";
const OWNER = "Dockside Chandlery";
const RESTORED = "Quillon Bindery";
const PEOPLE: [string, string][] = [
  ["Bram", "Okafor"],
  ["Odile", "Fenwick"],
];

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const actions = (page: Page) => page.getByRole("button", { name: "Actions", exact: true });
const card = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
/** A property's value: the dd beside its label. */
const field = (scope: Locator, label: string) => scope.locator(`dt:text-is("${label}") + dd`);
/** A dialog's buttons by what a screen reader calls them, in order: the X is "Close". */
const buttonNames = (within: Locator) =>
  within.getByRole("button").evaluateAll((all) => all.map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? ""));
/** A day as the record writes it, in the firm's time zone: the year only when it isn't this one. */
function day(at: Date): string {
  const parts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: NY, year: "numeric", month: "short", day: "numeric" }).formatToParts(d).map((p) => [p.type, p.value]));
  const p = parts(at);
  return p.year === parts(new Date()).year ? `${p.month} ${p.day}` : `${p.month} ${p.day}, ${p.year}`;
}

async function openPerson(page: Page, id: string) {
  await page.goto(`/clients/people/${id}`);
  await expectHydrated(actions(page));
}

test.describe("a person's record, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    for (const name of [EMPLOYER, CALLED, LEFT, OWNER, RESTORED]) await deleteClientsNamed(name);
    for (const [first, last] of PEOPLE) await deletePeopleNamed(first, last);
  });

  test("a contact on Acme's People card opens their record in three columns", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const acme = await clientIdByName("Acme Corp");
    await page.goto(`/clients/${acme}`);
    await card(page, "People").getByRole("link", { name: "Jordan Park" }).click();
    await expect(page).toHaveURL(/\/clients\/people\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jordan Park");
    await expect(page).toHaveTitle("Jordan Park · Specter");
    await expect(page.getByText("General counsel at Acme Corp", { exact: true })).toBeVisible();

    // The way back is to People; the client they work for is one click away under their name.
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link")).toHaveText(["Clients", "People"]);
    await expect(crumbs.getByRole("link", { name: "People" })).toHaveAttribute("href", "/clients/people");
    await expect(page.getByText("General counsel at Acme Corp", { exact: true }).getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${acme}`);

    // Reaching them: email and phone, each with copy.
    await expect(page.getByRole("link", { name: "jordan.park@acme.example" })).toHaveAttribute("href", "mailto:jordan.park@acme.example");
    await expect(page.getByRole("link", { name: "(212) 555-0144" })).toHaveAttribute("href", "tel:2125550144");
    await expect(page.getByRole("button", { name: "Copy email" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy phone number" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Quick actions" }).locator("a, button")).toHaveText(["Note", "Email", "Call", "Task", "Meeting"]);

    const about = card(page, "About this person");
    await expect(field(about, "First name")).toHaveText("Jordan");
    await expect(field(about, "Last name")).toHaveText("Park");
    await expect(field(about, "Email")).toHaveText("jordan.park@acme.example");
    await expect(field(about, "Phone")).toHaveText("(212) 555-0144");
    await expect(field(about, "Job title")).toHaveText("General counsel");
    await expect(field(about, "Contact roles")).toHaveText("Primary contactBilling contact");
    await expect(about.getByRole("button", { name: "Edit Company" })).toBeVisible();

    await expect(page.getByRole("tablist", { name: "Person record" }).getByRole("tab")).toHaveText(["Overview", "Activities"]);
    await expect(card(page, "Client").getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${acme}`);
    await expect(card(page, "Matters")).toContainText("Not a party on any matter.");

    // Three columns side by side: who they are, what happened, and what they're connected to.
    const left = (await about.boundingBox())!;
    const middle = (await page.getByRole("tabpanel", { name: "Overview" }).boundingBox())!;
    const right = (await card(page, "Client").boundingBox())!;
    expect(left.x + left.width).toBeLessThanOrEqual(middle.x);
    expect(middle.x + middle.width).toBeLessThanOrEqual(right.x);
    expect(right.y).toBeLessThan(left.y + left.height);
    await expectAccessible(page);

    // Someone on the other side of a matter: no client, and the matter with their role.
    await openPerson(page, await personIdByName("Evan", "Brooks"));
    await expect(page.getByText("Partner at Brooks Mercer LLP", { exact: true })).toBeVisible();
    await expect(card(page, "Client")).toContainText("Not a contact at any client.");
    await expect(card(page, "Matters").getByRole("listitem")).toHaveText([/1001\.009.*Office lease renewal.*Opposing counsel/]);
    await expect(card(page, "About this person").locator('dt:text-is("Contact roles")')).toHaveCount(0);
  });

  test("a property edited on a person saves, with history", async ({ page }) => {
    const client = await createTestClient(EMPLOYER);
    const id = await addPerson(client, "Odile", "Marchetti", { title: "Office manager", email: "odile@kestreljoinery.example" });
    await openPerson(page, id);
    const about = card(page, "About this person");

    await about.getByRole("button", { name: "Edit Job title" }).click();
    const title = about.getByRole("textbox", { name: "Job title" });
    await expect(title).toHaveValue("Office manager");
    await title.fill("Operations director");
    await title.press("Enter");
    await expect(field(about, "Job title")).toHaveText("Operations director");
    await expect(page.getByText(`Operations director at ${EMPLOYER}`, { exact: true })).toBeVisible();

    // A new first name renames the record, and the tab.
    await about.getByRole("button", { name: "Edit First name" }).click();
    const first = about.getByRole("textbox", { name: "First name" });
    await first.fill("Odila");
    await first.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Odila Marchetti");
    await expect(page).toHaveTitle("Odila Marchetti · Specter");
    await expect.poll(() => personRow(id)).toMatchObject({ first_name: "Odila", title: "Operations director" });

    await page.reload();
    await field(about, "Job title").hover();
    await about.getByRole("button", { name: "Job title history" }).click();
    const history = page.getByRole("dialog", { name: "Job title history" });
    await expect(history.getByRole("listitem")).toHaveText([/Office manager → Operations director.*Rachel Lee/]);
    await page.keyboard.press("Escape");

    await about.getByRole("button", { name: "Company history" }).click();
    await expect(page.getByRole("dialog", { name: "Company history" })).toContainText("No changes since this person was added.");
  });

  test("a call logged on a person shows on the person's timeline and their client's", async ({ page }) => {
    const client = await createTestClient(CALLED, { phone: "(212) 555-0161" });
    const id = await addPerson(client, "Tomasz", "Brenner", { phone: "(212) 555-0163" });
    await openPerson(page, id);

    await page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name: "Call", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Log call" });
    await expect(sheet.getByText("Tomasz Brenner", { exact: true })).toBeVisible();
    // It dials the person, and it's with them: there's no one to pick.
    await expect(sheet.getByRole("link", { name: "Call (212) 555-0163" })).toHaveAttribute("href", "tel:2125550163");
    await expect(sheet.getByRole("combobox", { name: "Person" })).toHaveCount(0);
    await sheet.getByRole("combobox", { name: "Outcome" }).click();
    await page.getByRole("option", { name: "Connected" }).click();
    await sheet.getByRole("textbox", { name: "Notes" }).fill("Walked through the renewal terms.");
    await sheet.getByRole("button", { name: "Log call" }).click();
    await expect(toasts(page).getByText("Call logged")).toBeVisible();
    await expect(sheet).toHaveCount(0);

    const recent = page.getByRole("tabpanel", { name: "Overview" }).getByRole("article").first();
    await expect(recent).toContainText("Call by Rachel Lee");
    await expect(recent).toContainText("Walked through the renewal terms.");
    await page.getByRole("tab", { name: "Activities" }).click();
    await expect(page.getByRole("tabpanel", { name: "Activities" }).getByRole("article")).toHaveText([/Call by Rachel Lee.*Walked through the renewal terms\./]);

    // On the client's record it's there too, and says who it was with.
    await card(page, "Client").getByRole("link", { name: CALLED }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${client}$`));
    const latest = page.getByRole("tabpanel", { name: "Overview" }).getByRole("article").first();
    await expect(latest).toContainText("Call with Tomasz Brenner by Rachel Lee");
    await expect(latest).toContainText("Walked through the renewal terms.");
    expect(await activitiesOn(client)).toEqual([expect.objectContaining({ kind: "call", person_id: id, outcome: "connected", deleted_at: null })]);
  });

  test("deleting a contact goes back to their client, with Undo", async ({ page }) => {
    const client = await createTestClient(LEFT);
    const id = await addPerson(client, "Ilse", "Varga");
    await openPerson(page, id);
    await actions(page).click();
    await expect(page.getByRole("menu").locator('[role="menuitemcheckbox"], [role="menuitem"]')).toHaveText(["Follow", "Copy link", "Delete"]);
    await page.getByRole("menuitem", { name: "Delete" }).click();

    await expect(page).toHaveURL(new RegExp(`/clients/${client}$`));
    await expect(toasts(page).getByText("Ilse Varga deleted")).toBeVisible();
    await expect(card(page, "People")).toContainText("No one at this client is on file yet.");
    expect((await personRow(id)).deleted_at).not.toBeNull();

    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Ilse Varga restored")).toBeVisible();
    await expect(card(page, "People").getByRole("link", { name: "Ilse Varga" })).toBeVisible();
    expect((await personRow(id)).deleted_at).toBeNull();
  });

  test("deleting someone at no client goes back to People as it was", async ({ page }) => {
    const id = await addPerson(null, "Odile", "Fenwick");
    await page.goto("/clients/people?q=odile+fenwick");
    await page.getByRole("table", { name: "People" }).getByRole("link", { name: "Odile Fenwick", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/people/${id}$`));
    await expectHydrated(actions(page));
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    await expect(page).toHaveURL(/\/clients\/people\?q=odile\+fenwick$/);
    await expect(toasts(page).getByText("Odile Fenwick deleted")).toBeVisible();
    await expect(page.getByRole("table", { name: "People" }).getByText("No people match")).toBeVisible();
    expect((await personRow(id)).deleted_at).not.toBeNull();
  });

  test("a party on a matter can't be deleted, and the dialog says why", async ({ page }) => {
    const owner = await createTestClient(OWNER);
    const matter = await addMatter(owner, "7790.001", "Dockside lease");
    const id = await addPerson(null, "Bram", "Okafor");
    await addPartyPerson(matter, id, "opposing_counsel");
    await openPerson(page, id);
    await expect(card(page, "Matters").getByRole("listitem")).toHaveText([/7790\.001.*Dockside lease.*Opposing counsel/]);

    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: "Bram Okafor can't be deleted" });
    await expect(dialog).toContainText("Bram Okafor is a party on 1 matter. Specter keeps every party to a matter so conflict checks can find them.");
    expect(await buttonNames(dialog)).toEqual(["OK", "Close"]);
    await expect(dialog.getByRole("button", { name: "OK" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(actions(page)).toBeFocused();
    expect((await personRow(id)).deleted_at).toBeNull();
  });

  test("a deleted person opens from Recently deleted with the banner, and Restore brings the record back", async ({ page }) => {
    const client = await createTestClient(RESTORED);
    const id = await addPerson(client, "Hester", "Quill");
    const deletedAt = new Date(Date.now() - 2 * DAY);
    await markPersonDeleted(id, "marcus.ortiz@haleortiz.example", deletedAt);

    await page.goto("/clients/deleted");
    await page.getByRole("table", { name: "Recently deleted" }).getByRole("link", { name: "Hester Quill" }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/people/${id}$`));
    const banner = page.getByRole("region", { name: "Deleted person" });
    await expect(banner).toContainText(
      `Marcus Ortiz deleted this person on ${day(deletedAt)}. Restore them by ${day(new Date(deletedAt.getTime() + 90 * DAY))}. After that they're removed for good.`,
    );
    // Nothing changes on a deleted record until it's restored.
    await expect(actions(page)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Quick actions" })).toHaveCount(0);
    await expect(card(page, "About this person").getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expectAccessible(page);

    await banner.getByRole("button", { name: "Restore" }).click();
    await expect(toasts(page).getByText("Hester Quill restored")).toBeVisible();
    await expect(banner).toHaveCount(0);
    await expect(actions(page)).toBeVisible();
    expect((await personRow(id)).deleted_at).toBeNull();
  });

  test("an individual client's address under People opens the client's record, and no one's says so", async ({ page }) => {
    const greer = await clientIdByName("Helen Greer");
    await page.goto(`/clients/people/${greer}`);
    await expect(page).toHaveURL(new RegExp(`/clients/${greer}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Helen Greer");

    await page.goto("/clients/people/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Person not found");
    await expect(page.getByText("This person doesn't exist, or you don't have access to them.")).toBeVisible();
    await expect(page).toHaveTitle("Person not found · Specter");
  });
});

test.describe("another firm's contact, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });

  test("Jordan Park's address shows nothing of them", async ({ page }) => {
    await page.goto(`/clients/people/${await personIdByName("Jordan", "Park")}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Person not found");
    await expect(page.getByText("Jordan Park")).toHaveCount(0);
  });
});
