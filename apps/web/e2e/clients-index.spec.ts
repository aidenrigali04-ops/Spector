import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./support";

/*
 * The clients index, modeled on HubSpot's companies index: view tabs, search, quick filters,
 * sorting, pages, the keyboard and the preview, at Hale & Ortiz LLP (150 seeded clients) and at
 * Northgate Law PLLC, which has none.
 */

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
/** "1–25 of 150": which rows are showing, out of how many match. */
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
/** A client's name in the table, a link to their record. */
const nameLink = (page: Page, name: string) => table(page).getByRole("link", { name, exact: true });
/** The search box and quick filters. The column headers have buttons with the same names, to sort. */
const filters = (page: Page) => page.getByRole("search", { name: "Filter clients" });
/** A column header's sort button. */
const sortBy = (page: Page, name: RegExp) => table(page).getByRole("columnheader", { name }).getByRole("button");

test.describe("at a firm with 150 clients, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("the index lists the firm's 150 clients, 25 to a page", async ({ page }) => {
    await page.goto("/clients");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Clients 150");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Clients" })).toHaveAttribute("aria-current", "page");

    const views = page.getByRole("navigation", { name: "Views" });
    await expect(views.getByRole("link")).toHaveText(["All clients", "My clients", "Leads", /^Needs attention/]);
    await expect(views.getByRole("link", { name: "All clients" })).toHaveAttribute("aria-current", "page");

    await expect(range(page)).toHaveText("1–25 of 150");
    await expect(table(page).getByRole("row")).toHaveCount(26);
    await expect(table(page).getByRole("columnheader", { name: /^Name/ })).toHaveAttribute("aria-sort", "ascending");
    await expectAccessible(page);

    await page.getByRole("button", { name: "25 per page" }).click();
    await expect(page.getByRole("menuitemradio")).toHaveText(["25 per page", "50 per page", "100 per page"]);
    await page.getByRole("menuitemradio", { name: "50 per page" }).click();
    await expect(range(page)).toHaveText("1–50 of 150");
    await expect.poll(() => param(page, "pageSize")).toBe("50");

    await page.getByRole("link", { name: "Next page" }).click();
    await expect(range(page)).toHaveText("51–100 of 150");
    await expect(page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
  });

  test("a space typed before a pause stays, so a two-word search works at any typing speed", async ({ page }) => {
    await page.goto("/clients");
    const search = page.getByRole("searchbox", { name: "Search clients" });
    await expectHydrated(search);

    await search.pressSequentially("smith ", { delay: 50 });
    await expect.poll(() => param(page, "q")).toBe("smith");
    await expect(nameLink(page, "Smith Dental Group PLLC")).toBeVisible();
    await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
    await expect(search).toHaveValue("smith ");

    await search.pressSequentially("dental", { delay: 50 });
    await expect.poll(() => param(page, "q")).toBe("smith dental");
    await expect(search).toHaveValue("smith dental");
    await expect(nameLink(page, "Smith Dental Group PLLC")).toBeVisible();
  });

  test("search finds a client by name, email, phone or matter number, with accents folded", async ({ page }) => {
    await page.goto("/clients");
    const search = page.getByRole("searchbox", { name: "Search clients" });
    const cases: [string, string][] = [
      ["acme", "Acme Corp"],
      ["jordan.park@acme", "Acme Corp"],
      ["555-0142", "Acme Corp"],
      ["1030.003", "Smith Dental Group PLLC"],
      ["jose", "José Álvarez"],
      ["ÁLVAREZ", "José Álvarez"],
    ];
    for (const [typed, name] of cases) {
      await search.fill(typed);
      await expect.poll(() => param(page, "q")).toBe(typed);
      await expect(nameLink(page, name)).toBeVisible();
    }

    // Text that means something to PostgREST is only ever text.
    for (const typed of ["Smith, Jones & Co.", "O'Brien (NY)", "100%", "back\\slash"]) {
      await search.fill(typed);
      await expect.poll(() => param(page, "q")).toBe(typed);
      await expect(table(page).getByText("No clients match")).toBeVisible();
    }
    await expect(page.getByText(/Couldn.t load clients/)).toHaveCount(0);
    await expectAccessible(page);
  });

  test("a search typed while the list is still loading hydrates cleanly, and the pager follows it", async ({ page }) => {
    const mismatches: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" && /hydrated but some attributes/.test(m.text())) mismatches.push(m.text());
    });
    // A slow machine: the rows hydrate well after the search box does, so the search lands in between.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 12 });
    await page.goto("/clients");
    const search = page.getByRole("searchbox", { name: "Search clients" });
    await expectHydrated(search);
    await search.fill("an");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

    await expect.poll(() => param(page, "q")).toBe("an");
    await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
    await expect(range(page)).toHaveText(/^1–25 of \d+$/);
    await expect(page.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/clients?q=an&page=2");
    expect(mismatches).toEqual([]);
  });

  test("quick filters and tabs narrow the list, and the URL keeps them", async ({ page }) => {
    await page.goto("/clients");
    await expect(range(page)).toHaveText("1–25 of 150");

    await filters(page).getByRole("button", { name: "Attorney" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Rachel Lee" }).click();
    await page.keyboard.press("Escape");
    await expect(filters(page).getByRole("button", { name: "Attorney: Rachel Lee" })).toBeVisible();
    await expect(range(page)).not.toHaveText(/of 150$/);
    const rachels = await range(page).innerText();

    await filters(page).getByRole("button", { name: "Last activity" }).click();
    await page.getByRole("menuitemradio", { name: "More than 30 days ago" }).click();
    await expect(filters(page).getByRole("button", { name: "Last activity: More than 30 days ago" })).toBeVisible();
    await expect.poll(() => param(page, "activity")).toBe("over30d");
    await expect(range(page)).not.toHaveText(rachels);
    const quiet = await range(page).innerText();
    expect(param(page, "attorney")).toMatch(/^[0-9a-f-]{36}$/);

    await page.reload();
    await expect(filters(page).getByRole("button", { name: "Attorney: Rachel Lee" })).toBeVisible();
    await expect(filters(page).getByRole("button", { name: "Last activity: More than 30 days ago" })).toBeVisible();
    await expect(range(page)).toHaveText(quiet);
    await expectAccessible(page);

    // My clients is the same list as Attorney: Rachel Lee.
    await filters(page).getByRole("button", { name: "Clear filters" }).click();
    await expect(range(page)).toHaveText("1–25 of 150");
    await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "My clients" }).click();
    await expect(page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "My clients" })).toHaveAttribute("aria-current", "page");
    await expect(range(page)).toHaveText(rachels);

    // Leads shows only leads.
    await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Leads" }).click();
    await expect.poll(() => param(page, "view")).toBe("leads");
    await expect(table(page).locator('td[data-col="status"]').first()).toHaveText("Lead");
    await expect(table(page).locator('td[data-col="status"]').filter({ hasNotText: "Lead" })).toHaveCount(0);
  });

  test("Needs attention lists a client whose matter has stalled, and says so", async ({ page }) => {
    // Greystone's lawsuit has sat in Settlement talks past its limit; nothing else about Greystone is waiting.
    await page.goto("/clients?view=attention&q=greystone");
    await expect(range(page)).toHaveText("1–1 of 1");
    const greystone = table(page).getByRole("row").filter({ has: page.getByRole("link", { name: "Greystone Construction Corp.", exact: true }) });
    await expect(greystone.locator('td[data-col="attention"]')).toHaveText("1 stalled matter");
    await expectAccessible(page);
  });

  test("sorting by a header, and shift-click adds a second sort", async ({ page }) => {
    await page.goto("/clients");
    const header = (name: RegExp) => table(page).getByRole("columnheader", { name });

    await sortBy(page, /^Last activity/).click();
    await expect.poll(() => param(page, "sort")).toBe("-last_activity");
    await expect(header(/^Last activity/)).toHaveAttribute("aria-sort", "descending");
    await expect(header(/^Name/)).not.toHaveAttribute("aria-sort", /.+/);
    const times = await table(page).locator('td[data-col="last_activity"] time').evaluateAll((els) => els.map((e) => e.getAttribute("datetime")!));
    expect(times.length).toBeGreaterThan(10);
    expect(times).toEqual([...times].sort().reverse());

    await sortBy(page, /^Status/).click({ modifiers: ["Shift"] });
    await expect.poll(() => param(page, "sort")).toBe("-last_activity,status");
    await expect(header(/^Status/)).toHaveAttribute("data-sort-rank", "2");
    await expect(header(/^Last activity/)).toHaveAttribute("aria-sort", "descending");

    // A second click turns the primary sort around; a plain click elsewhere starts over.
    await sortBy(page, /^Last activity/).click();
    await expect.poll(() => param(page, "sort")).toBe("last_activity,status");
    await sortBy(page, /^Name/).click();
    await expect.poll(() => param(page, "sort")).toBeNull();
    await expect(header(/^Name/)).toHaveAttribute("aria-sort", "ascending");
    await expectAccessible(page);
  });

  test("the keyboard works the table", async ({ page }) => {
    await page.goto("/clients");
    const rows = table(page).locator("tbody tr");
    await expect(rows).toHaveCount(25);
    const nameOf = async (i: number) => (await rows.nth(i).locator("[data-row-focus]").innerText()).trim();
    const first = await nameOf(0);
    const second = await nameOf(1);

    // The rows come with the page; the keys work once its script has loaded, so the first press may need a second try.
    await expect(async () => {
      await page.keyboard.press("j");
      await expect(rows.nth(0).locator("[data-row-focus]")).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await page.keyboard.press("j");
    await expect(rows.nth(1).locator("[data-row-focus]")).toBeFocused();
    await page.keyboard.press("k");
    await expect(rows.nth(0).locator("[data-row-focus]")).toBeFocused();

    await page.keyboard.press("x");
    await expect(rows.nth(0).getByRole("checkbox")).toBeChecked();
    await expect(page.getByText("1 selected")).toBeVisible();

    // Space previews and keeps you in the list; with the preview open, j follows along.
    const preview = page.getByRole("complementary", { name: "Preview" });
    await page.keyboard.press("Space");
    await expect(preview.getByRole("tab", { name: first })).toBeVisible();
    await expect(rows.nth(0).locator("[data-row-focus]")).toBeFocused();
    await page.keyboard.press("j");
    await expect(preview.getByRole("tab", { name: second })).toBeVisible();
    await expect(rows.nth(1)).toHaveAttribute("data-open", "true");

    await expectAccessible(page);

    // Enter opens the client's record.
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(second);
  });

  test("Preview opens the client beside the list", async ({ page }) => {
    await page.goto("/clients?q=acme");
    // As in HubSpot, the name opens the record and Preview, beside it, opens the panel.
    await table(page).getByRole("button", { name: "Preview Acme Corp" }).click();
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByRole("tab", { name: "Acme Corp" })).toBeVisible();
    const panel = preview.getByRole("tabpanel");
    await expect(panel.getByRole("heading", { name: "Acme Corp" })).toBeVisible();
    await expect(panel.getByText("Organization · Client", { exact: true })).toBeVisible();
    await expect(panel.getByRole("region", { name: /^Matters/ }).getByRole("listitem")).toHaveText([/1001\.009.*Office lease renewal/, /1001\.014.*Vendor NDA/]);
    await expect(panel.getByRole("region", { name: /^People/ })).toContainText(/Jordan Park.*General counsel/);
    await expect(panel.getByRole("region", { name: /^Upcoming/ })).toContainText(/Send Jordan the Northwind NDA draft.*Overdue, due Dec 4/);
    await expect(panel.getByRole("link", { name: "Open record" })).toHaveAttribute("href", /^\/clients\/[0-9a-f-]{36}$/);
    await expect(table(page)).toBeVisible();
    await expect(table(page).locator("tbody tr").filter({ has: page.getByRole("link", { name: "Acme Corp", exact: true }) })).toHaveAttribute("data-open", "true");
    await expect(page).toHaveURL(/\/clients\?q=acme$/);
    await expectAccessible(page);

    // Esc closes it, and the keyboard is back on the row.
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(nameLink(page, "Acme Corp")).toBeFocused();
  });

  test("a preview that can't load says so, and Try again loads it", async ({ page }) => {
    await page.route("**/api/crm/clients/*", (route) => route.fulfill({ status: 500, json: { error: "unavailable" } }));
    await page.goto("/clients?q=acme");
    await table(page).getByRole("button", { name: "Preview Acme Corp" }).click();
    const panel = page.getByRole("complementary", { name: "Preview" }).getByRole("tabpanel");
    await expect(panel.getByText("Couldn't load this client.")).toBeVisible();
    await expectAccessible(page);

    await page.unroute("**/api/crm/clients/*");
    await panel.getByRole("button", { name: "Try again" }).click();
    await expect(panel.getByRole("heading", { name: "Acme Corp" })).toBeVisible();
  });

  test("a preview after the session ended asks to sign in again", async ({ page }) => {
    await page.route("**/api/crm/clients/*", (route) => route.fulfill({ status: 401, json: { error: "signed_out" } }));
    await page.goto("/clients?q=acme");
    await table(page).getByRole("button", { name: "Preview Acme Corp" }).click();
    const panel = page.getByRole("complementary", { name: "Preview" }).getByRole("tabpanel");
    await expect(panel.getByText("Your session ended. Sign in again to see this client.")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Sign in again" })).toBeVisible();
  });

  test("no matches offers Clear filters", async ({ page }) => {
    await page.goto("/clients?q=no-such-client&status=former");
    await expect(table(page).getByText("No clients match")).toBeVisible();
    await expectAccessible(page);
    await table(page).getByRole("button", { name: "Clear filters" }).click();
    await expect(range(page)).toHaveText("1–25 of 150");
    await expect(page.getByRole("searchbox", { name: "Search clients" })).toHaveValue("");
    expect(param(page, "status")).toBeNull();
  });
});

test.describe("at a firm with no clients, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });

  test("a firm with no clients still shows the whole index", async ({ page }) => {
    await page.goto("/clients");
    await expect(page).toHaveURL(/\/clients$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Clients 0");
    await expect(page.getByRole("navigation", { name: "Views" }).getByRole("link")).toHaveCount(4);
    await expect(page.getByRole("searchbox", { name: "Search clients" })).toBeVisible();
    for (const name of ["Attorney", "Status", "Practice area", "Last activity"]) await expect(filters(page).getByRole("button", { name })).toBeVisible();
    await expect(table(page).getByRole("columnheader", { name: /^Name/ })).toBeVisible();
    await expect(table(page).getByRole("button", { name: "Create client" })).toBeVisible();
    await expect(table(page).getByRole("button", { name: "Import" })).toBeVisible();
    await expectAccessible(page);
  });
});
