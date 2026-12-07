import { expect, test, type Locator, type Page } from "@playwright/test";
import { addNotes, AUTH_STATE, clientIdByName, createTestClient, deleteClientsNamed, expectAccessible } from "./support";

/*
 * A client's record, modeled on HubSpot's: who they are and their properties on the left, what
 * has happened and what's due in the middle, their matters and people on the right. Acme Corp at
 * Hale & Ortiz LLP has two open matters, two contacts, a pinned note, three email threads in
 * Rachel's mailbox and two open tasks, one of them overdue.
 */

const NOT_FOUND = "This client doesn't exist, or you don't have access to it.";

/** A property in a description list: the value beside its label. */
const field = (scope: Locator, label: string) => scope.locator(`dt:text-is("${label}") + dd`);
const card = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });

async function openAcme(page: Page) {
  await page.goto("/clients?q=acme");
  await page.getByRole("table", { name: "Clients" }).getByRole("link", { name: "Acme Corp", exact: true }).click();
  await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Acme Corp");
}

test.describe("a client's record, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("clicking a client in the index opens its record", async ({ page }) => {
    await openAcme(page);
    await expect(page).toHaveTitle("Acme Corp · Spector");
    await expect(page.getByText("Organization · Client", { exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Clients" })).toHaveAttribute("aria-current", "page");

    const about = card(page, "About this client");
    await expect(field(about, "Responsible attorney")).toHaveText("Rachel Lee");
    await expect(field(about, "Originating attorney")).toHaveText("Marcus Ortiz");
    await expect(field(about, "Practice area")).toHaveText("Commercial");
    await expect(field(about, "Client since")).toHaveText("Mar 15, 2021");

    await expect(card(page, "Matters").getByRole("listitem")).toHaveText([/1001\.009.*Office lease renewal/, /1001\.014.*Vendor NDA/]);
    await expect(card(page, "People").getByRole("listitem")).toHaveText([/Jordan Park.*General counsel/, /Sam Ito.*Facilities manager/]);

    const overview = page.getByRole("tabpanel", { name: "Overview" });
    const nda = overview.getByRole("listitem").filter({ hasText: "Send Jordan the Northwind NDA draft" });
    await expect(nda).toContainText(/Overdue, due Dec 4/);
    await expectAccessible(page);
  });

  test("the timeline lists what happened by month, newest first, and filters by type", async ({ page }) => {
    await openAcme(page);
    await page.getByRole("tab", { name: "Activities" }).click();
    const activities = page.getByRole("tabpanel", { name: "Activities" });
    await expect(activities.getByRole("heading", { level: 3 })).toHaveText(["Pinned", "December 2026", "November 2026"]);
    await expect(activities.getByRole("article")).toHaveText([
      /Jordan prefers email/,
      /400 Harbor Street lease: landlord.s counter/,
      /Northwind kickoff: NDA first/,
      /Where to send Acme invoices/,
    ]);

    await activities.getByRole("radio", { name: "Notes" }).click();
    await expect(activities.getByRole("article")).toHaveText([/Jordan prefers email/]);
    await activities.getByRole("radio", { name: "Emails" }).click();
    await expect(activities.getByRole("article")).toHaveCount(3);
    await expectAccessible(page);
  });

  test("the tabs work by keyboard, and Clients goes back to the list as it was", async ({ page }) => {
    await openAcme(page);
    await page.getByRole("tab", { name: "Overview" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Activities" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: /^Matters/ })).toHaveAttribute("aria-selected", "true");
    const matters = page.getByRole("tabpanel", { name: /^Matters/ });
    await expect(matters.getByRole("row").filter({ hasText: "1001.009" })).toContainText("Negotiating");
    await expectAccessible(page);

    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Clients" }).click();
    await expect(page).toHaveURL(/\/clients\?q=acme$/);
    await expect(page.getByRole("searchbox", { name: "Search clients" })).toHaveValue("acme");
  });

  test("an address that isn't a client says so, with a way back", async ({ page }) => {
    for (const id of ["not-a-client", "00000000-0000-4000-8000-000000000000"]) {
      await page.goto(`/clients/${id}`);
      await expect(page.getByText(NOT_FOUND)).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to clients" })).toHaveAttribute("href", /^\/clients/);
    }
    await expectAccessible(page);
  });
});

test.describe("the summary behind the preview", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("gives the firm's client, and nothing for an address that isn't one", async ({ page }) => {
    const acme = await clientIdByName("Acme Corp");
    const found = await page.request.get(`/api/crm/clients/${acme}`);
    expect(found.status()).toBe(200);
    const summary = await found.json();
    expect(summary.client.name).toBe("Acme Corp");
    expect(summary.matters.map((m: { number: string }) => m.number)).toEqual(["1001.009", "1001.014"]);
    for (const id of ["not-a-client", "00000000-0000-4000-8000-000000000000"]) {
      const missing = await page.request.get(`/api/crm/clients/${id}`);
      expect(missing.status()).toBe(404);
      expect(await missing.json()).toEqual({ error: "not_found" });
    }
  });
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the summary answers 401 rather than sending the sign-in page", async ({ page }) => {
    const response = await page.request.get(`/api/crm/clients/${await clientIdByName("Acme Corp")}`, { maxRedirects: 0 });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ error: "signed_out" });
  });
});

test.describe("another firm's client, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });

  test("the preview's summary of Acme Corp is not found", async ({ page }) => {
    const response = await page.request.get(`/api/crm/clients/${await clientIdByName("Acme Corp")}`);
    expect(response.status()).toBe(404);
    // The route's own answer, which names nothing; not just a missing page.
    expect(await response.json()).toEqual({ error: "not_found" });
  });

  test("Acme Corp's timeline is not found, at any page", async ({ page }) => {
    const id = await clientIdByName("Acme Corp");
    for (const query of [`object=client&id=${id}`, `object=client&id=${id}&kind=note`, `object=client&id=${id}&before=bm90LWEtY3Vyc29y`]) {
      const res = await page.request.get(`/api/crm/timeline?${query}`);
      expect(res.status()).toBe(404);
      expect(await res.text()).not.toContain("Acme");
    }
  });

  test("Acme Corp's address shows nothing of Acme", async ({ page }) => {
    await page.goto(`/clients/${await clientIdByName("Acme Corp")}`);
    await expect(page.getByText(NOT_FOUND)).toBeVisible();
    await expect(page.getByText("Acme Corp")).toHaveCount(0);
    await expect(page).not.toHaveTitle(/Acme/);
    await expectAccessible(page);
  });
});

test.describe("a long timeline, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  const NAME = "Wrenfield Partners";
  test.beforeEach(() => deleteClientsNamed(NAME));
  test.afterEach(() => deleteClientsNamed(NAME));

  test("the Activities tab filters by colleague, and Show older activity pages back to the first item", async ({ page }) => {
    const id = await createTestClient(NAME);
    await addNotes(id, 40, "rachel.lee@haleortiz.example", new Date("2026-12-05T15:00:00Z"));
    await addNotes(id, 20, "marcus.ortiz@haleortiz.example", new Date("2026-11-20T15:00:00Z"));

    await page.goto(`/clients/${id}`);
    await page.getByRole("tab", { name: "Activities" }).click();
    const activities = page.getByRole("tabpanel", { name: "Activities" });
    await expect(activities.getByRole("article")).toHaveCount(50);
    await activities.getByRole("button", { name: "Show older activity" }).click();
    await expect(activities.getByRole("article")).toHaveCount(60);
    await expect(activities.getByText("No older activity")).toBeVisible();
    await expect(activities.getByRole("button", { name: "Show older activity" })).toHaveCount(0);

    await activities.getByRole("button", { name: /^Colleague/ }).click();
    await page.getByRole("menuitemradio", { name: "Marcus Ortiz" }).click();
    await expect(activities.getByRole("article")).toHaveCount(20);
    await expect(activities.getByRole("article").first()).toContainText("Note 1 by marcus.ortiz");
    await expectAccessible(page);
  });
});
