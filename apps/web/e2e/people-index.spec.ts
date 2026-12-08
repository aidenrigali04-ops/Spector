import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, clientIdByName, expectAccessible, expectHydrated, personIdByName } from "./support";

/*
 * People, as HubSpot's contacts index: everyone the firm deals with in one list. Hale & Ortiz LLP
 * has 227 people (159 contacts at its clients, 90 parties and counsel on its matters, some both)
 * and 58 individual clients, seeded; every name is invented.
 */

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const table = (page: Page) => page.getByRole("table", { name: "People" });
/** "1–25 of 285": which rows are showing, out of how many match. */
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
const nameLink = (page: Page, name: string) => table(page).getByRole("link", { name, exact: true });
const row = (page: Page, name: string) => table(page).locator("tbody tr").filter({ has: page.getByRole("link", { name, exact: true }) });
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });
const filters = (page: Page) => page.getByRole("search", { name: "Filter people" });
const preview = (page: Page) => page.getByRole("complementary", { name: "Preview" });

test.describe("at a firm with 285 people, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("People lists contacts, individual clients and parties, 25 to a page", async ({ page }) => {
    await page.goto("/clients/people");
    await expect(page).toHaveTitle("People · Spector");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("People 285");
    // Beside Clients and My tasks in the Clients switcher.
    const sections = page.getByRole("navigation", { name: "Clients" });
    await expect(sections.getByRole("link")).toHaveText(["Clients", "People", "My tasks"]);
    await expect(sections.getByRole("link", { name: "People" })).toHaveAttribute("aria-current", "page");

    await expect(views(page).getByRole("link")).toHaveText(["All people", "Client contacts", "Individual clients", "Parties and counsel"]);
    await expect(views(page).getByRole("link", { name: "All people" })).toHaveAttribute("aria-current", "page");
    await expect(table(page).getByRole("columnheader")).toHaveText(["", "Name", "Email", "Phone", "Client", "Roles", "Last activity", "Created", ""]);
    await expect(table(page).getByRole("columnheader", { name: /^Name/ })).toHaveAttribute("aria-sort", "ascending");
    await expect(range(page)).toHaveText("1–25 of 285");
    await expect(table(page).getByRole("row")).toHaveCount(26);

    // A contact names their client and their roles there; an individual client says so, with where they stand; a party their role.
    await expect(row(page, "Adrian Brennan")).toContainText("Lenox Logistics LLC");
    await expect(row(page, "Adrian Brennan")).toContainText("Primary contact, Decision maker");
    await expect(row(page, "Adrian Alvarado")).toContainText("Individual lead");
    await expect(row(page, "Adrian Alvarado")).toContainText("adrian.alvarado@mail.example");
    await expect(row(page, "Adrian Alvarado")).toContainText("(347) 555-0101");
    await expect(row(page, "Aisha O'Connor")).toContainText("Individual client");
    await expect(row(page, "Aaliyah Rossi")).toContainText("Opposing counsel");
    await expectAccessible(page);

    await page.getByRole("link", { name: "Next page" }).click();
    await expect(range(page)).toHaveText("26–50 of 285");
    await expect.poll(() => param(page, "page")).toBe("2");
  });

  test("the tabs and Role filter narrow the list, and the URL keeps them", async ({ page }) => {
    await page.goto("/clients/people");
    await expect(range(page)).toHaveText("1–25 of 285");

    await views(page).getByRole("link", { name: "Client contacts" }).click();
    await expect.poll(() => param(page, "view")).toBe("contacts");
    await expect(range(page)).toHaveText("1–25 of 159");
    await views(page).getByRole("link", { name: "Individual clients" }).click();
    await expect.poll(() => param(page, "view")).toBe("individuals");
    await expect(range(page)).toHaveText("1–25 of 58");
    await views(page).getByRole("link", { name: "Parties and counsel" }).click();
    await expect.poll(() => param(page, "view")).toBe("parties");
    await expect(range(page)).toHaveText("1–25 of 90");

    await filters(page).getByRole("button", { name: "Role" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Opposing counsel" }).click();
    await expect(range(page)).toHaveText("1–18 of 18");
    await page.getByRole("menuitemcheckbox", { name: "Adverse party" }).click();
    await page.keyboard.press("Escape");
    await expect(filters(page).getByRole("button", { name: "Role: Adverse party +1" })).toBeVisible();
    await expect(range(page)).toHaveText("1–25 of 53");
    await expect.poll(() => new URL(page.url()).searchParams.getAll("role")).toEqual(["opposing_counsel", "adverse_party"]);

    // The address is the list: a reload shows the same one.
    await page.reload();
    await expect(views(page).getByRole("link", { name: "Parties and counsel" })).toHaveAttribute("aria-current", "page");
    await expect(filters(page).getByRole("button", { name: "Role: Adverse party +1" })).toBeVisible();
    await expect(range(page)).toHaveText("1–25 of 53");
    await expectAccessible(page);

    // Clear filters starts over within the tab. Roles at a client count as well as roles on matters, and a row shows both.
    await filters(page).getByRole("button", { name: "Clear filters" }).click();
    await expect(range(page)).toHaveText("1–25 of 90");
    await views(page).getByRole("link", { name: "All people" }).click();
    await expect(range(page)).toHaveText("1–25 of 285");
    await filters(page).getByRole("button", { name: "Role" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Primary contact" }).click();
    await expect(range(page)).toHaveText("1–25 of 89");
    await page.getByRole("menuitemcheckbox", { name: "Primary contact" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Referral source" }).click();
    await page.keyboard.press("Escape");
    await expect(range(page)).toHaveText("1–22 of 22");
    await expect(row(page, "Nadia Sullivan")).toContainText("Primary contact, Decision maker, Referral source");
  });

  test("search finds a person by name, email or client", async ({ page }) => {
    await page.goto("/clients/people");
    const search = page.getByRole("searchbox", { name: "Search people" });
    await expectHydrated(search);
    const cases: [string, string][] = [
      ["jordan park", "Jordan Park"],
      ["jordan.park@acme", "Jordan Park"],
      ["555-0144", "Jordan Park"],
      ["acme corp", "Sam Ito"],
      ["brooks mercer", "Evan Brooks"],
      ["alvarez", "José Álvarez"],
    ];
    for (const [typed, name] of cases) {
      await search.fill(typed);
      await expect.poll(() => param(page, "q")).toBe(typed);
      await expect(nameLink(page, name)).toBeVisible();
    }
    await expect(range(page)).toHaveText(/^1–\d of \d$/);

    for (const typed of ["Smith, Jones & Co.", "O'Brien (NY)", "100%"]) {
      await search.fill(typed);
      await expect.poll(() => param(page, "q")).toBe(typed);
      await expect(table(page).getByText("No people match")).toBeVisible();
    }
    await expect(page.getByText(/Couldn.t load people/)).toHaveCount(0);
    await expectAccessible(page);
  });

  test("a contact opens their record and an individual client opens the client's", async ({ page }) => {
    await page.goto("/clients/people?q=jordan+park");
    await nameLink(page, "Jordan Park").click();
    await expect(page).toHaveURL(new RegExp(`/clients/people/${await personIdByName("Jordan", "Park")}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jordan Park");

    // The top bar goes back to People as it was; their client is one click away under their name.
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link")).toHaveText(["Clients", "People"]);
    await expect(page.getByRole("link", { name: "Acme Corp" }).first()).toHaveAttribute("href", `/clients/${await clientIdByName("Acme Corp")}`);
    await crumbs.getByRole("link", { name: "People" }).click();
    await expect(page).toHaveURL(/\/clients\/people\?q=jordan\+park$/);
    await expect(nameLink(page, "Jordan Park")).toBeVisible();

    await page.getByRole("searchbox", { name: "Search people" }).fill("adrian alvarado");
    await expect.poll(() => param(page, "q")).toBe("adrian alvarado");
    await nameLink(page, "Adrian Alvarado").click();
    await expect(page).toHaveURL(new RegExp(`/clients/${await clientIdByName("Adrian Alvarado")}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Adrian Alvarado");
  });

  test("Preview shows a person beside the list", async ({ page }) => {
    const evan = await personIdByName("Evan", "Brooks");
    await page.goto("/clients/people?q=brooks+mercer");
    await table(page).getByRole("button", { name: "Preview Evan Brooks" }).click();
    await expect(preview(page).getByRole("tab", { name: "Evan Brooks" })).toBeVisible();
    const panel = preview(page).getByRole("tabpanel");
    await expect(panel.getByRole("heading", { name: "Evan Brooks" })).toBeVisible();
    await expect(panel.getByText("Partner at Brooks Mercer LLP", { exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: "ebrooks@brooksmercer.example" })).toHaveAttribute("href", "mailto:ebrooks@brooksmercer.example");
    await expect(panel.getByText("Not a contact at any client.")).toBeVisible();
    await expect(panel.getByRole("region", { name: /^Matters/ }).getByRole("listitem")).toHaveText([/1001\.009.*Office lease renewal.*Opposing counsel/]);
    await expect(panel.getByRole("link", { name: "Open record" })).toHaveAttribute("href", `/clients/people/${evan}`);
    await expect(row(page, "Evan Brooks")).toHaveAttribute("data-open", "true");
    await expect(page).toHaveURL(/\/clients\/people\?q=brooks\+mercer$/);
    await expectAccessible(page);

    // Esc closes it, and the keyboard is back on the row.
    await page.keyboard.press("Escape");
    await expect(preview(page)).toHaveCount(0);
    await expect(nameLink(page, "Evan Brooks")).toBeFocused();

    // A contact's preview links their client; an individual client's is the client's own.
    await page.goto("/clients/people?q=jordan+park");
    await table(page).getByRole("button", { name: "Preview Jordan Park" }).click();
    await expect(panel.getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${await clientIdByName("Acme Corp")}`);
    await expect(panel.getByText("Primary contact", { exact: true })).toBeVisible();
    await page.goto("/clients/people?q=adrian+alvarado");
    await table(page).getByRole("button", { name: "Preview Adrian Alvarado" }).click();
    await expect(panel.getByText("Person · Lead", { exact: true })).toBeVisible();
  });

  test("the People index works by keyboard and passes axe", async ({ page }) => {
    await page.goto("/clients/people");
    const rows = table(page).locator("tbody tr");
    await expect(rows).toHaveCount(25);
    await expect(rows.nth(0).locator("[data-row-focus]")).toHaveText("Aaliyah Fitzgerald");
    await expect(rows.nth(1).locator("[data-row-focus]")).toHaveText("Aaliyah Rossi");

    // The keys work once the page's script has loaded, so the first press may need a second try.
    await expect(async () => {
      await page.keyboard.press("j");
      await expect(rows.nth(0).locator("[data-row-focus]")).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await page.keyboard.press("j");
    await expect(rows.nth(1).locator("[data-row-focus]")).toBeFocused();
    await page.keyboard.press("x");
    await expect(rows.nth(1).getByRole("checkbox")).toBeChecked();
    await expect(page.getByText("1 selected")).toBeVisible();

    // Space previews and keeps you in the list; k follows along.
    await page.keyboard.press("Space");
    await expect(preview(page).getByRole("tab", { name: "Aaliyah Rossi" })).toBeVisible();
    await expect(rows.nth(1).locator("[data-row-focus]")).toBeFocused();
    await page.keyboard.press("k");
    await expect(preview(page).getByRole("tab", { name: "Aaliyah Fitzgerald" })).toBeVisible();
    await expect(rows.nth(0)).toHaveAttribute("data-open", "true");
    await expectAccessible(page);

    // Enter opens the record.
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/clients\/people\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aaliyah Fitzgerald");
    await expectAccessible(page);
  });
});
