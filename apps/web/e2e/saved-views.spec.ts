import { expect, test, type Browser, type Page } from "@playwright/test";
import { addSavedView, AUTH_STATE, expectAccessible, expectHydrated, resetViews, savedViewParams, signIn } from "./support";

/*
 * Views saved as tabs, as HubSpot's: private or shared with the firm, opened from All views, with
 * Save view and Reset once their filters change, dragged into order. At Hale & Ortiz LLP. Every test
 * starts and ends with no saved views and everyone's built-in tabs. Every name is invented.
 */

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
/** "1–25 of 150": which rows are showing, out of how many match. */
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });
const filters = (page: Page) => page.getByRole("search", { name: "Filter clients" });
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const tabItem = (page: Page, name: string) => views(page).getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
const BUILT_IN = ["All clients", "My clients", "Leads", /^Needs attention/];
const RACHEL = "rachel.lee@haleortiz.example";

/** A colleague in a browser of their own, signed in the real way: an empty session, not Rachel's. */
async function colleague(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await signIn(page, email);
  return page;
}

test.describe("saved views at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.beforeEach(resetViews);
  test.afterAll(resetViews);

  test("Rachel saves her commercial clients with no activity in 30 days, shares it with the firm, and Marcus opens it from All views", async ({
    page,
    browser,
  }) => {
    test.slow(); // Marcus signs in for real
    await page.goto("/clients");
    const bar = filters(page);
    await expectHydrated(bar.getByRole("button", { name: "Attorney" }));
    await expect(bar.getByRole("button", { name: "Save as new view" })).toHaveCount(0);

    await bar.getByRole("button", { name: "Attorney" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Rachel Lee" }).click();
    await page.keyboard.press("Escape");
    await bar.getByRole("button", { name: "Practice area" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Commercial" }).click();
    await page.keyboard.press("Escape");
    await bar.getByRole("button", { name: "Last activity" }).click();
    await page.getByRole("menuitemradio", { name: "More than 30 days ago" }).click();
    await expect.poll(() => param(page, "activity")).toBe("over30d");
    await expect(range(page)).not.toHaveText(/of 150$/);
    const stale = await range(page).innerText();

    // All clients is built in, so its changes are saved as a new view.
    await expect(bar.getByRole("button", { name: "Reset" })).toBeVisible();
    await bar.getByRole("button", { name: "Save as new view" }).click();
    const dialog = page.getByRole("dialog", { name: "Save as new view" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("Stale commercial clients");
    await dialog.getByRole("radio", { name: "Everyone at Hale & Ortiz LLP" }).check();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Save view" }).click();

    await expect(toasts(page)).toContainText("View created");
    await expect(views(page).getByRole("link", { name: "Stale commercial clients" })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => param(page, "view")).toMatch(/^[0-9a-f-]{36}$/);
    const id = param(page, "view")!;
    // The view holds its filters, so its address is just the view.
    expect(param(page, "edited")).toBeNull();
    expect(param(page, "attorney")).toBeNull();
    await expect(range(page)).toHaveText(stale);
    await expect(bar.getByRole("button", { name: "Attorney: Rachel Lee" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Reset" })).toHaveCount(0);

    // Marcus hasn't opened it, so it's in All views but not among his tabs, until he picks it.
    const marcus = await colleague(browser, "marcus.ortiz@haleortiz.example");
    await marcus.goto("/clients");
    await expect(views(marcus).getByRole("link")).toHaveText(BUILT_IN);
    const allViews = views(marcus).getByRole("button", { name: "All views" });
    await expectHydrated(allViews);
    await allViews.click();
    const all = marcus.getByRole("dialog", { name: "All views" });
    await all.getByRole("searchbox", { name: "Search views" }).fill("stale");
    const row = all.getByRole("row", { name: /Stale commercial clients/ });
    await expect(row).toContainText("Rachel Lee");
    await expect(row).toContainText("Everyone");
    await expectAccessible(marcus);
    const kept = marcus.waitForResponse((r) => r.request().method() === "POST" && !!r.request().headers()["next-action"]);
    await row.getByRole("button", { name: "Stale commercial clients" }).click();
    await expect(all).toBeHidden();
    await expect(views(marcus).getByRole("link", { name: "Stale commercial clients" })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => param(marcus, "view")).toBe(id);
    // It's Rachel's clients, for Marcus too: her name is in the view, not "me".
    await expect(range(marcus)).toHaveText(stale);

    // It stays among his tabs.
    expect((await kept).ok()).toBe(true);
    await marcus.goto("/clients");
    await expect(views(marcus).getByRole("link")).toHaveText([...BUILT_IN, "Stale commercial clients"]);
    await marcus.context().close();
  });

  test("a saved view's changed filters offer Save view and Reset", async ({ page }) => {
    const id = await addSavedView(RACHEL, { object: "client", name: "Commercial leads", params: "status=lead&practice=Commercial" });
    await page.goto(`/clients?view=${id}`);
    const bar = filters(page);
    await expect(views(page).getByRole("link", { name: "Commercial leads" })).toHaveAttribute("aria-current", "page");
    const status = bar.getByRole("button", { name: "Status: Lead" });
    await expectHydrated(status);
    const saved = await range(page).innerText();
    await expect(bar.getByRole("button", { name: "Save view" })).toHaveCount(0);
    await expect(bar.getByRole("button", { name: "Reset" })).toHaveCount(0);

    // A change shows at once and in the address, and the view offers to keep it or go back.
    await status.click();
    await page.getByRole("menuitemcheckbox", { name: "Client", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(() => param(page, "edited")).toBe("1");
    await expect(range(page)).not.toHaveText(saved);
    const changed = await range(page).innerText();
    // Clicking the tab you're on keeps what you changed: only Reset goes back.
    await views(page).getByRole("link", { name: "Commercial leads", exact: true }).click();
    await expect(bar.getByRole("button", { name: "Reset" })).toBeVisible();
    expect(param(page, "edited")).toBe("1");
    await expect(range(page)).toHaveText(changed);
    await bar.getByRole("button", { name: "Reset" }).click();
    await expect.poll(() => param(page, "edited")).toBeNull();
    expect(param(page, "status")).toBeNull();
    await expect(range(page)).toHaveText(saved);
    await expect(bar.getByRole("button", { name: "Reset" })).toHaveCount(0);

    // Save view keeps the change in the view, with Undo.
    await bar.getByRole("button", { name: "Status: Lead" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Client", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(range(page)).toHaveText(changed);
    await bar.getByRole("button", { name: "Save view" }).click();
    await expect(toasts(page)).toContainText("View saved");
    await expect.poll(() => param(page, "edited")).toBeNull();
    expect(param(page, "status")).toBeNull();
    await expect.poll(() => savedViewParams(id)).toBe("status=lead&status=client&practice=Commercial");
    await expect(bar.getByRole("button", { name: "Status: Lead +1" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Save view" })).toHaveCount(0);

    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => savedViewParams(id)).toBe("status=lead&practice=Commercial");
    await expect(range(page)).toHaveText(saved);

    await page.reload();
    await expect(bar.getByRole("button", { name: "Status: Lead" })).toBeVisible();
    await expect(range(page)).toHaveText(saved);
  });

  test("tabs drag into order and keep it", async ({ page }) => {
    await page.goto("/clients");
    const tabs = views(page).getByRole("link");
    await expect(tabs).toHaveText(BUILT_IN);
    await expectHydrated(views(page).getByRole("button", { name: "All views" }));

    await tabItem(page, "Leads").dragTo(tabItem(page, "My clients"));
    await expect(tabs).toHaveText(["All clients", "Leads", "My clients", /^Needs attention/]);
    await page.reload();
    await expect(tabs).toHaveText(["All clients", "Leads", "My clients", /^Needs attention/]);

    // By keyboard, a tab's menu moves it; nothing goes before All clients.
    await views(page).getByRole("button", { name: "Leads options" }).click();
    await expect(page.getByRole("menuitem", { name: "Move left" })).toBeDisabled();
    await page.getByRole("menuitem", { name: "Move right" }).click();
    await expect(tabs).toHaveText(BUILT_IN);
    await views(page).getByRole("button", { name: "All clients options" }).click();
    await expect(page.getByRole("menuitem", { name: "Close tab" })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // A closed tab is gone from the bar until it's opened again from All views.
    await views(page).getByRole("button", { name: "Leads options" }).click();
    await page.getByRole("menuitem", { name: "Close tab" }).click();
    await expect(tabs).toHaveText(["All clients", "My clients", /^Needs attention/]);
    await page.reload();
    await expect(tabs).toHaveText(["All clients", "My clients", /^Needs attention/]);
    await views(page).getByRole("button", { name: "All views" }).click();
    await page.getByRole("dialog", { name: "All views" }).getByRole("button", { name: "Leads", exact: true }).click();
    await expect(tabs).toHaveText(["All clients", "My clients", /^Needs attention/, "Leads"]);
    await expect(views(page).getByRole("link", { name: "Leads" })).toHaveAttribute("aria-current", "page");
  });

  test("Priya can't see or open Rachel's private view", async ({ browser }) => {
    test.slow(); // Priya signs in for real
    const id = await addSavedView(RACHEL, { object: "client", name: "Rachel's pipeline", params: "status=lead" });
    const priya = await colleague(browser, "priya.shah@haleortiz.example");
    await priya.goto(`/clients?view=${id}`);
    await expect(toasts(priya)).toContainText("That view isn't available");
    await expect(views(priya).getByRole("link", { name: "All clients" })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => param(priya, "view")).toBeNull();
    await expect(range(priya)).toHaveText("1–25 of 150");
    await expect(views(priya).getByRole("link")).toHaveText(BUILT_IN);

    await views(priya).getByRole("button", { name: "All views" }).click();
    const all = priya.getByRole("dialog", { name: "All views" });
    await all.getByRole("searchbox", { name: "Search views" }).fill("pipeline");
    await expect(all.getByText("No views match “pipeline”")).toBeVisible();
    await priya.context().close();
  });
});
