import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { startOfDayBefore } from "@spector/core";
import { expectAccessible, expectHydrated } from "./docs-support";
import { arrowTo, AUTH_STATE, clientId, EMAIL, FIRM, indexRows, memberId, param, range, shown, tabTo, TIME_ZONE, toasts } from "./acceptance-support";

/*
 * M1's acceptance list (docs/phases/m1-clients-and-matters.md, "Acceptance list (demo)"), as browser tests at Hale &
 * Ortiz LLP with its 150 synthetic clients. The tests run in this order: the import comes last but one and is undone,
 * so the counts the others read are the seeded firm's.
 *
 * Every flow runs by keyboard alone (Tab to a control, then Enter, Space, arrows or typing), as the list asks. The one
 * exception is the drag, which is the mouse's half of moving a matter; its keyboard half follows it.
 */

/** Opens the focused menu button and picks one item by arrows and Enter; a menu kept open is closed with Escape. */
async function pick(page: Page, button: Locator, role: "menuitemcheckbox" | "menuitemradio" | "option", name: string): Promise<void> {
  await tabTo(page, button);
  await page.keyboard.press("Enter");
  await arrowTo(page, page.getByRole(role, { name, exact: true }));
  await page.keyboard.press("Enter");
  const menu = page.getByRole(role === "option" ? "listbox" : "menu");
  if (await menu.isVisible()) await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
}

const clientFilters = (page: Page) => page.getByRole("search", { name: "Filter clients" });
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
const board = (page: Page) => page.getByRole("region", { name: /board$/ });
/** A stage's column: its heading is the stage's name and its count. */
const column = (page: Page, stage: string) => board(page).getByRole("region", { name: new RegExp(`^${stage} \\d+$`) });
const card = (page: Page, name: string) => board(page).getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
const region = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
const field = (scope: Locator, label: string) => scope.locator(`dt:text-is("${label}") + dd`);
const NOT_FOUND = "This client doesn't exist, or you don't have access to it.";

/** The 200-row file: 198 new clients, and two the firm already has (by name, and by email). */
function importFile(): string {
  const lines = ["Name,Email"];
  for (let i = 1; i <= 198; i += 1) {
    const n = String(i).padStart(3, "0");
    lines.push(`Quarrystone Imports ${n} LLC,office@quarrystone-${n}.example`);
  }
  lines.push("Acme Corp,");
  lines.push("Orbit Robotics (new address),sana@orbit.example");
  return `${lines.join("\n")}\n`;
}

async function as(browser: Browser, who: keyof typeof AUTH_STATE): Promise<Page> {
  const context = await browser.newContext({ storageState: AUTH_STATE[who] });
  return context.newPage();
}

// Tabbing to each control takes longer than clicking it.
test.describe.configure({ timeout: 180_000 });

test.describe("at Hale & Ortiz LLP, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("Rachel's commercial clients with no activity in 30 days are built from filters, saved as a view and shared as a tab", async ({
    page,
    browser,
  }) => {
    const rachel = await memberId(EMAIL.rachel);
    const since = startOfDayBefore(new Date(), 30, TIME_ZONE);
    const expected = (await indexRows("client_index")).filter(
      (r) =>
        r.responsible_id === rachel &&
        r.practice_area === "Commercial" &&
        typeof r.last_activity_at === "string" &&
        new Date(r.last_activity_at) < since,
    ).length;
    expect(expected).toBeGreaterThan(0);

    await page.goto("/clients");
    await expect(range(page)).toHaveText(shown(150));
    const bar = clientFilters(page);
    await expectHydrated(bar.getByRole("button", { name: "Attorney" }));
    await pick(page, bar.getByRole("button", { name: "Attorney" }), "menuitemcheckbox", "Rachel Lee");
    await pick(page, bar.getByRole("button", { name: "Practice area" }), "menuitemcheckbox", "Commercial");
    await pick(page, bar.getByRole("button", { name: "Last activity" }), "menuitemradio", "More than 30 days ago");
    await expect.poll(() => param(page, "activity")).toBe("over30d");
    await expect(range(page)).toHaveText(shown(expected));

    // All clients is built in, so the filters are saved as a new view, shared with the firm.
    await tabTo(page, bar.getByRole("button", { name: "Save as new view" }));
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Save as new view" });
    await tabTo(page, dialog.getByRole("textbox", { name: "Name" }));
    await page.keyboard.type("Stale commercial clients");
    // A radio group is one Tab stop: Tab reaches its checked radio, and arrows choose.
    await tabTo(page, dialog.getByRole("radio", { checked: true }));
    await arrowTo(page, dialog.getByRole("radio", { name: `Everyone at ${FIRM}` }));
    await page.keyboard.press("Space");
    await expect(dialog.getByRole("radio", { name: `Everyone at ${FIRM}` })).toBeChecked();
    await expectAccessible(page);
    await tabTo(page, dialog.getByRole("button", { name: "Save view" }));
    await page.keyboard.press("Enter");
    await expect(toasts(page)).toContainText("View created");
    await expect(views(page).getByRole("link", { name: "Stale commercial clients" })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => param(page, "view")).toMatch(/^[0-9a-f-]{36}$/);
    const id = param(page, "view")!;
    await expect(range(page)).toHaveText(shown(expected));

    // Marcus finds it in All views, and opening it makes it one of his tabs: Rachel's clients, for him too.
    const marcus = await as(browser, "marcus");
    await marcus.goto("/clients");
    await expect(views(marcus).getByRole("link", { name: "Stale commercial clients" })).toHaveCount(0);
    const allViews = views(marcus).getByRole("button", { name: "All views" });
    await expectHydrated(allViews);
    await tabTo(marcus, allViews);
    await marcus.keyboard.press("Enter");
    const all = marcus.getByRole("dialog", { name: "All views" });
    await tabTo(marcus, all.getByRole("searchbox", { name: "Search views" }));
    await marcus.keyboard.type("stale");
    const row = all.getByRole("row", { name: /Stale commercial clients/ });
    await expect(row).toContainText("Rachel Lee");
    await expect(row).toContainText("Everyone");
    await expectAccessible(marcus);
    await tabTo(marcus, row.getByRole("button", { name: "Stale commercial clients" }));
    await marcus.keyboard.press("Enter");
    await expect(all).toBeHidden();
    await expect.poll(() => param(marcus, "view")).toBe(id);
    await expect(range(marcus)).toHaveText(shown(expected));
    await marcus.goto("/clients");
    await expect(views(marcus).getByRole("link", { name: "Stale commercial clients" })).toBeVisible();
    await marcus.context().close();
  });
});

test.describe("at Hale & Ortiz LLP, as Rachel Lee, without leaving the list", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("Acme Corp is previewed from the index by keyboard, a call is logged from rough notes and a task is created", async ({ page }) => {
    await page.goto("/clients?q=acme");
    const rows = table(page).locator("tbody tr");
    await expect(rows).toHaveCount(1);
    // The keys work once the page's script has loaded, so the first press may need a second try.
    await expect(async () => {
      await page.keyboard.press("j");
      await expect(rows.nth(0).locator("[data-row-focus]")).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await page.keyboard.press("Space");
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByRole("tab", { name: "Acme Corp" })).toBeVisible();

    const logCall = preview.getByRole("button", { name: "Log call" });
    await expectHydrated(logCall);
    await tabTo(page, logCall);
    await page.keyboard.press("Enter");
    const call = page.getByRole("dialog", { name: "Log call" });
    await pick(page, call.getByRole("combobox", { name: "Outcome" }), "option", "Connected");
    await tabTo(page, call.getByRole("textbox", { name: "Notes" }));
    await page.keyboard.type("jordan - nda redlines back fri, wants call re northwind terms");
    await expectAccessible(page);
    await tabTo(page, call.getByRole("button", { name: "Log call" }));
    await page.keyboard.press("Enter");
    await expect(toasts(page).getByText("Call logged")).toBeVisible();
    await expect(call).toHaveCount(0);
    // A pinned note stays on top; the call is the newest of the rest.
    const logged = preview.getByRole("region", { name: "Recent activity" }).getByRole("article").filter({ hasText: "jordan - nda redlines back fri" });
    await expect(logged).toContainText(/^Call .*by Rachel Lee/);

    await tabTo(page, preview.getByRole("button", { name: "Task", exact: true }));
    await page.keyboard.press("Enter");
    const task = page.getByRole("dialog", { name: "Create task" });
    await expect(task.getByRole("textbox", { name: "Title" })).toBeFocused();
    await page.keyboard.type("Send Jordan the NDA redlines");
    await tabTo(page, task.getByRole("button", { name: "Create task" }));
    await page.keyboard.press("Enter");
    await expect(toasts(page).getByText("Task created")).toBeVisible();
    await expect(preview.getByRole("region", { name: /^Upcoming/ })).toContainText("Send Jordan the NDA redlines");

    // All of it from the list: the address never changed, and the table is still there.
    await expect(page).toHaveURL(/\/clients\?q=acme$/);
    await expect(table(page)).toBeVisible();
    await expectAccessible(page);
  });

  test("dragging a matter to Open is refused with the reason until its engagement is signed and its conflicts are cleared", async ({ page }) => {
    await page.goto("/matters?layout=board&q=1150.001");
    await expect(card(page, "Employment claim")).toHaveCount(1);
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(1);

    await column(page, "Open").scrollIntoViewIfNeeded();
    await card(page, "Employment claim").dragTo(column(page, "Open"));
    const refused = card(page, "Employment claim").getByRole("alert");
    await expect(refused).toContainText("Can't open yet");
    await expect(refused).toContainText("Conflicts aren't cleared.");
    await expect(refused).toContainText("The engagement isn't signed.");
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(1);
    await expectAccessible(page);

    // By keyboard, Move to Open is refused the same way.
    const link = () => board(page).getByRole("link", { name: "Employment claim", exact: true });
    await page.reload();
    await tabTo(page, link());
    await page.keyboard.press("m");
    await arrowTo(page, page.getByRole("menu", { name: "Move Employment claim" }).getByRole("menuitemradio", { name: "Open" }));
    await page.keyboard.press("Enter");
    await expect(card(page, "Employment claim").getByRole("alert")).toContainText("Conflicts aren't cleared.");
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(1);

    // On its record (Enter opens it; Space previews it): the search's one name is looked at and cleared, and the
    // engagement is signed.
    await tabTo(page, link());
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}$/);
    const conflicts = region(page, "Conflicts");
    await expect(field(conflicts, "Status")).toHaveText("In review");
    await tabTo(page, conflicts.getByRole("button", { name: "Mark cleared" }));
    await page.keyboard.press("Enter");
    await expect(field(conflicts, "Status")).toHaveText("Cleared");
    const about = region(page, "About this matter");
    await tabTo(page, about.getByRole("button", { name: "Edit Engagement" }));
    await page.keyboard.press("Enter");
    await arrowTo(page, page.getByRole("option", { name: "Signed" }));
    await page.keyboard.press("Enter");
    await expect(field(about, "Engagement")).toHaveText("Signed");

    // Back on the board, it moves to Open.
    await page.goto("/matters?layout=board&q=1150.001");
    await tabTo(page, link());
    await page.keyboard.press("m");
    await arrowTo(page, page.getByRole("menu", { name: "Move Employment claim" }).getByRole("menuitemradio", { name: "Open" }));
    await page.keyboard.press("Enter");
    await expect(column(page, "Open").getByRole("link", { name: "Employment claim" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Moved Employment claim to Open" })).toHaveCount(1);
  });

  test("importing a 200-row CSV flags the 2 duplicates, creates the rest, and shows the run in import history", async ({ page }) => {
    // A dry run, the run and its undo, each over 200 rows on PGlite.
    test.setTimeout(600_000);
    await page.goto("/clients");
    await expect(range(page)).toHaveText(shown(150));
    const open = page.getByRole("button", { name: "Import", exact: true });
    await expectHydrated(open);
    await tabTo(page, open);
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Import clients" });
    // The file input is visually hidden in its drop box; Tab reaches it and Space opens the chooser.
    await tabTo(page, sheet.locator('input[type="file"]'));
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Space");
    await (await chooser).setFiles({ name: "quarrystone.csv", mimeType: "text/csv", buffer: Buffer.from(importFile()) });
    await expect(sheet.locator('[aria-current="step"]')).toContainText("Map columns");
    await expectAccessible(page);
    await tabTo(page, sheet.getByRole("button", { name: "Review" }));
    await page.keyboard.press("Enter");

    // Review is a dry run of every row against the firm, which takes a while on the test server's database.
    const will = sheet.getByRole("region", { name: "What the import will do" });
    await expect(will).toContainText("198 will be created", { timeout: 180_000 });
    await expect(will).toContainText("2 skipped");
    const skipped = sheet.getByRole("list", { name: "Rows not imported" }).getByRole("listitem");
    await expect(skipped).toHaveCount(2);
    // Each says which client it matches: Acme Corp by its name, Orbit Robotics by its email.
    await expect(skipped).toHaveText([/^Row 200\s*Already in Spector: Acme Corp$/, /^Row 201\s*Already in Spector: Orbit Robotics Inc\.$/]);
    await expectAccessible(page);

    await tabTo(page, sheet.getByRole("button", { name: "Import 198 clients" }));
    await page.keyboard.press("Enter");
    await expect(sheet).toContainText("Imported 198 clients from quarrystone.csv", { timeout: 180_000 });
    await tabTo(page, sheet.getByRole("link", { name: "View in Import history" }));
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/clients\/imports\/[0-9a-f-]{36}$/);
    await expect(page.getByText("quarrystone.csv").first()).toBeVisible();
    await expectAccessible(page);

    await page.goto("/clients");
    await expect(range(page)).toHaveText(shown(348));

    // Undo puts the firm back as it was for the tests after this one.
    await page.goBack();
    await tabTo(page, page.getByRole("button", { name: "Undo import" }));
    await page.keyboard.press("Enter");
    await tabTo(page, page.getByRole("dialog", { name: "Undo the import of quarrystone.csv?" }).getByRole("button", { name: "Undo import" }));
    await page.keyboard.press("Enter");
    await expect(page.getByText(/^Undid the import: 198 clients went to Recently deleted\./)).toBeVisible({ timeout: 60_000 });
    await page.goto("/clients");
    await expect(range(page)).toHaveText(shown(150));
  });
});

test.describe("at Hale & Ortiz LLP, behind a wall", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("a colleague off a walled matter's team sees nothing of it", async ({ page, browser }) => {
    const smith = await clientId("Smith Dental Group PLLC");
    // Rachel leads Smith v. Jones (1030.003) and walls it from its file page, by keyboard. Marcus isn't on its team.
    await page.goto("/matters?q=1030.003");
    const link = page.getByRole("link", { name: "Smith v. Jones", exact: true }).first();
    await expectHydrated(link);
    const href = await link.getAttribute("href");
    const id = href!.match(/[0-9a-f-]{36}/)![0];
    await page.goto(`/matters/${id}/file`);
    const remove = page.getByRole("button", { name: "Remove Marcus Ortiz from the team" });
    if (await remove.count()) {
      await tabTo(page, remove);
      await page.keyboard.press("Enter");
      await expect(remove).toHaveCount(0);
    }
    const walled = page.getByRole("radio", { name: /^Walled/ });
    await expectHydrated(walled);
    await tabTo(page, page.getByRole("radio", { checked: true }));
    await arrowTo(page, walled);
    await page.keyboard.press("Space");
    await tabTo(page, page.getByRole("button", { name: "Save access" }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("radio", { name: /^Walled/ })).toBeChecked();
    await page.reload();
    await expect(page.getByRole("radio", { name: /^Walled/ })).toBeChecked();

    const marcus = await as(browser, "marcus");
    await marcus.goto(`/matters/${id}`);
    await expect(marcus.getByText("Smith v. Jones")).toHaveCount(0);
    await marcus.goto("/matters?q=1030.003");
    await expect(marcus.getByRole("link", { name: "Smith v. Jones" })).toHaveCount(0);
    await marcus.goto("/matters?layout=board&q=1030.003");
    await expect(marcus.getByRole("link", { name: "Smith v. Jones" })).toHaveCount(0);
    // Its client has no other matter, so the wall hides the client too (as Ridgeway is hidden from Priya).
    await marcus.goto(`/clients/${smith}`);
    await expect(marcus.getByRole("heading", { name: "Client not found" })).toBeVisible();
    await expect(marcus.getByText("Smith v. Jones")).toHaveCount(0);
    await marcus.goto("/clients?q=Smith%20Dental");
    await expect(marcus.getByRole("link", { name: "Smith Dental Group PLLC" })).toHaveCount(0);
    await expectAccessible(marcus);
    await marcus.context().close();

    // Open to the firm again, for the tests after this one.
    await page.goto(`/matters/${id}/file`);
    await expectHydrated(page.getByRole("radio", { name: /^Open to firm/ }));
    await tabTo(page, page.getByRole("radio", { checked: true }));
    await arrowTo(page, page.getByRole("radio", { name: /^Open to firm/ }), { key: "ArrowUp" });
    await page.keyboard.press("Space");
    await tabTo(page, page.getByRole("button", { name: "Save access" }));
    await page.keyboard.press("Enter");
    await page.reload();
    await expect(page.getByRole("radio", { name: /^Open to firm/ })).toBeChecked();
  });
});

test.describe("from another firm", () => {
  test.use({ storageState: AUTH_STATE.avery });

  test("someone from another firm sees nothing of Hale & Ortiz's clients", async ({ page }) => {
    const acme = await clientId("Acme Corp");
    await page.goto("/clients");
    await expect(page.getByRole("heading", { name: "No clients yet" })).toBeVisible();
    await page.goto("/clients?q=acme");
    await expect(page.getByRole("link", { name: "Acme Corp" })).toHaveCount(0);
    await page.goto(`/clients/${acme}`);
    await expect(page.getByText(NOT_FOUND)).toBeVisible();
    await expect(page.getByText("Acme Corp")).toHaveCount(0);
    await expectAccessible(page);
  });
});
