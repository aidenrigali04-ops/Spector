import { expect, test, type Page } from "@playwright/test";
import {
  addIntakeMatter,
  AUTH_STATE,
  clientIdByName,
  createTestClient,
  deleteClientsNamed,
  expectAccessible,
  expectHydrated,
  matterIdByNumber,
  matterLeadName,
  mattersOn,
  stalledMatterCount,
} from "./support";

/*
 * Matters, as HubSpot's deals index: the firm's matters by number, each with the stage it shows and
 * whether it has sat there too long. Hale & Ortiz LLP has 235 seeded matters (9 in intake, 87 open,
 * 139 closed) led by Rachel Lee (115), Marcus Ortiz (66) and Priya Shah (54); every name is invented.
 */

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const table = (page: Page) => page.getByRole("table", { name: "Matters" });
/** "1–25 of 235": which rows are showing, out of how many match. */
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
const nameLink = (page: Page, name: string) => table(page).getByRole("link", { name, exact: true });
const row = (page: Page, name: string) => table(page).locator("tbody tr").filter({ has: page.getByRole("link", { name, exact: true }) });
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });
const filters = (page: Page) => page.getByRole("search", { name: "Filter matters" });
const preview = (page: Page) => page.getByRole("complementary", { name: "Preview" });

test.describe("at a firm with 235 matters, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });

  test("Matters lists the firm's matters, 25 to a page", async ({ page }) => {
    await page.goto("/matters");
    await expect(page).toHaveTitle("Matters · Spector");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Matters 235");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Matters" })).toHaveAttribute("aria-current", "page");

    await expect(views(page).getByRole("link")).toHaveText(["All matters", "My matters", "Intake", /^Stalled/]);
    await expect(views(page).getByRole("link", { name: "All matters" })).toHaveAttribute("aria-current", "page");
    await expect(table(page).getByRole("columnheader")).toHaveText(["", "Number", "Matter", "Client", "Stage", "Lead attorney", "Practice area", "Opened", "Last activity", ""]);
    await expect(table(page).getByRole("columnheader", { name: /^Number/ })).toHaveAttribute("aria-sort", "ascending");
    await expect(range(page)).toHaveText("1–25 of 235");
    await expect(table(page).getByRole("row")).toHaveCount(26);

    // By number, so a client's matters sit together. An open matter shows its work stage; a closed one, Closed.
    const rows = table(page).locator("tbody tr");
    await expect(rows.nth(0).locator("[data-row-focus]")).toHaveText("Office lease renewal");
    await expect(row(page, "Office lease renewal")).toContainText("1001.009");
    await expect(row(page, "Office lease renewal")).toContainText("Acme Corp");
    await expect(row(page, "Office lease renewal")).toContainText("Negotiating");
    await expect(row(page, "Office lease renewal")).toContainText("Marcus Ortiz");
    await expect(row(page, "Office lease renewal")).toContainText("Real estate");
    await expect(row(page, "Office lease renewal")).toContainText("Oct 6, 2026");
    await expect(row(page, "Vendor NDA")).toContainText("Drafting");
    await expect(row(page, "Probate: Estate of Samuel Delgado")).toContainText("Closed");
    // The client is a link to its record.
    await expect(row(page, "Vendor NDA").getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${await clientIdByName("Acme Corp")}`);
    await expectAccessible(page);

    await page.getByRole("link", { name: "Next page" }).click();
    await expect(range(page)).toHaveText("26–50 of 235");
    await expect.poll(() => param(page, "page")).toBe("2");
  });

  test("tabs and filters narrow it, and the URL keeps them", async ({ page }) => {
    const stalled = await stalledMatterCount();
    await page.goto("/matters");
    await expect(range(page)).toHaveText("1–25 of 235");
    await expect(views(page).getByRole("link", { name: /^Stalled/ })).toHaveText(`Stalled ${stalled}`);

    await views(page).getByRole("link", { name: "My matters" }).click();
    await expect.poll(() => param(page, "view")).toBe("mine");
    await expect(range(page)).toHaveText("1–25 of 115");

    await views(page).getByRole("link", { name: "Intake" }).click();
    await expect.poll(() => param(page, "view")).toBe("intake");
    await expect(range(page)).toHaveText("1–9 of 9");
    await expect(row(page, "Divorce")).toContainText("In intake · Consultation");

    // A stalled matter says how many days it has sat in its stage.
    await views(page).getByRole("link", { name: /^Stalled/ }).click();
    await expect.poll(() => param(page, "view")).toBe("stalled");
    await expect(range(page)).toHaveText(`1–${stalled} of ${stalled}`);
    await expect(row(page, "Greystone Construction v. Beacon Pharmacy")).toContainText(/Settlement talks\s*\d+d/);
    await expect(row(page, "Foxglove Metalworks v. Douglas")).toContainText(/In intake · New lead\s*\d+d/);

    await views(page).getByRole("link", { name: "All matters" }).click();
    await expect(range(page)).toHaveText("1–25 of 235");
    await filters(page).getByRole("button", { name: "Practice area" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Litigation" }).click();
    await page.keyboard.press("Escape");
    await expect(range(page)).toHaveText("1–18 of 18");
    await filters(page).getByRole("button", { name: "Status" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Open" }).click();
    await page.keyboard.press("Escape");
    await expect(range(page)).toHaveText("1–6 of 6");
    await filters(page).getByRole("button", { name: "Lead attorney" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Marcus Ortiz" }).click();
    await page.keyboard.press("Escape");
    await expect(filters(page).getByRole("button", { name: "Lead attorney: Marcus Ortiz" })).toBeVisible();
    await expect(range(page)).toHaveText("1–1 of 1");
    await expect(nameLink(page, "Greystone Construction v. Beacon Pharmacy")).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.getAll("practice")).toEqual(["Litigation"]);
    await expect.poll(() => new URL(page.url()).searchParams.getAll("status")).toEqual(["open"]);

    // The address is the list: a reload shows the same one.
    await page.reload();
    await expect(filters(page).getByRole("button", { name: "Lead attorney: Marcus Ortiz" })).toBeVisible();
    await expect(range(page)).toHaveText("1–1 of 1");
    await expectAccessible(page);

    await filters(page).getByRole("button", { name: "Clear filters" }).click();
    await expect(range(page)).toHaveText("1–25 of 235");
  });

  test("search finds a matter by name, number or client", async ({ page }) => {
    await page.goto("/matters");
    const search = page.getByRole("searchbox", { name: "Search matters" });
    await expect(search).toHaveAttribute("placeholder", "Name, number or client");
    await expectHydrated(search);
    const cases: [string, string][] = [
      ["vendor nda", "Vendor NDA"],
      ["1001.014", "Vendor NDA"],
      ["ruth delgado", "Probate: Estate of Samuel Delgado"],
      ["acme", "Office lease renewal"],
    ];
    for (const [typed, name] of cases) {
      await search.fill(typed);
      await expect.poll(() => param(page, "q")).toBe(typed);
      await expect(nameLink(page, name)).toBeVisible();
    }
    await search.fill("ruth delgado");
    await expect.poll(() => param(page, "q")).toBe("ruth delgado");
    await expect(range(page)).toHaveText("1–4 of 4");

    for (const typed of ["Smith, Jones & Co.", "100%"]) {
      await search.fill(typed);
      await expect.poll(() => param(page, "q")).toBe(typed);
      await expect(table(page).getByText("No matters match")).toBeVisible();
    }
    await expect(page.getByText(/Couldn.t load matters/)).toHaveCount(0);
    await expectAccessible(page);
  });

  test("Preview shows a matter beside the list", async ({ page }) => {
    const nda = await matterIdByNumber("1001.014");
    await page.goto("/matters?q=1001.014");
    await table(page).getByRole("button", { name: "Preview Vendor NDA" }).click();
    await expect(preview(page).getByRole("tab", { name: "Vendor NDA" })).toBeVisible();
    const panel = preview(page).getByRole("tabpanel");
    await expect(panel.getByRole("heading", { name: "Vendor NDA" })).toBeVisible();
    await expect(panel.getByRole("link", { name: "Acme Corp" })).toHaveAttribute("href", `/clients/${await clientIdByName("Acme Corp")}`);
    await expect(panel.getByText("Commercial · Drafting", { exact: true })).toBeVisible();
    await expect(panel.getByRole("region", { name: /^Parties/ }).getByRole("listitem")).toHaveText([/Northwind Logistics.*Related party/]);
    await expect(panel.getByRole("region", { name: /^Upcoming/ })).toContainText("Send Jordan the Northwind NDA draft");
    await expect(panel.getByRole("link", { name: "Open record" })).toHaveAttribute("href", `/matters/${nda}`);
    await expect(row(page, "Vendor NDA")).toHaveAttribute("data-open", "true");
    await expect(page).toHaveURL(/\/matters\?q=1001\.014$/);
    await expectAccessible(page);

    // Esc closes it, and the keyboard is back on the row.
    await page.keyboard.press("Escape");
    await expect(preview(page)).toHaveCount(0);
    await expect(nameLink(page, "Vendor NDA")).toBeFocused();
  });

  test("the index works by keyboard and passes axe", async ({ page }) => {
    await page.goto("/matters");
    const rows = table(page).locator("tbody tr");
    await expect(rows).toHaveCount(25);
    await expect(rows.nth(0).locator("[data-row-focus]")).toHaveText("Office lease renewal");
    await expect(rows.nth(1).locator("[data-row-focus]")).toHaveText("Vendor NDA");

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
    await expect(preview(page).getByRole("tab", { name: "Vendor NDA" })).toBeVisible();
    await expect(rows.nth(1).locator("[data-row-focus]")).toBeFocused();
    await page.keyboard.press("k");
    await expect(preview(page).getByRole("tab", { name: "Office lease renewal" })).toBeVisible();
    await expect(rows.nth(0)).toHaveAttribute("data-open", "true");
    await expectAccessible(page);

    // Enter opens the record, and its top bar goes back to Matters as it was.
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Office lease renewal");
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Matters" }).click();
    await expect(page).toHaveURL(/\/matters$/);
    await expect(range(page)).toHaveText("1–25 of 235");
  });

  test.describe("with a client made for the test", () => {
    const CLIENT = "Quillfeather Studios LLC";
    test.afterEach(async () => {
      await deleteClientsNamed(CLIENT);
    });

    test("Create matter from the index picks a client and lands in New lead", async ({ page }) => {
      const client = await createTestClient(CLIENT, { practice_area: "Intellectual property" });
      await page.goto("/matters");
      await page.getByRole("button", { name: "Create matter" }).click();
      const sheet = page.getByRole("dialog", { name: "Create matter" });
      const picker = sheet.getByRole("combobox", { name: "Client" });
      await expect(picker).toBeFocused();
      await picker.fill("quillfeather");
      await sheet.getByRole("option", { name: /^Quillfeather Studios LLC/ }).click();
      await expect(picker).toHaveValue(CLIENT);
      // The client's practice area comes with it.
      await expect(sheet.getByRole("combobox", { name: "Practice area" })).toHaveText("Intellectual property");

      // Nothing is created without a name and a number.
      await sheet.getByRole("button", { name: "Create matter" }).click();
      await expect(sheet.getByText("Give the matter a name.")).toBeVisible();
      await sheet.getByRole("textbox", { name: "Name", exact: true }).fill("Trademark filing");
      await sheet.getByRole("textbox", { name: "Number" }).fill("QS-001");
      await sheet.getByRole("button", { name: "Create matter" }).click();

      await expect(page).toHaveURL(/\/matters\/[0-9a-f-]{36}$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trademark filing");
      await expect(page.getByRole("toolbar", { name: "Intake stages" }).getByRole("button", { name: "New lead" })).toHaveAttribute("aria-current", "step");
      expect(await mattersOn(client)).toMatchObject([{ number: "QS-001", name: "Trademark filing", status: "intake", practice_area: "Intellectual property" }]);
    });

    test("Lead attorney is edited in place", async ({ page }) => {
      const client = await createTestClient(CLIENT);
      const matter = await addIntakeMatter(client, "QS-002", "Licensing review");
      await page.goto("/matters?q=QS-002");
      await expect(range(page)).toHaveText("1–1 of 1");
      await row(page, "Licensing review").getByRole("button", { name: "Edit Lead attorney for Licensing review" }).click();
      await page.getByRole("option", { name: "Marcus Ortiz" }).click();
      await expect(row(page, "Licensing review")).toContainText("Marcus Ortiz");
      await expect.poll(() => matterLeadName(matter)).toBe("Marcus Ortiz");
    });
  });
});

test.describe("at a firm with no matters, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });

  test("an empty firm says so, and offers Create matter", async ({ page }) => {
    await page.goto("/matters");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Matters 0");
    await expect(table(page).getByText("No matters yet")).toBeVisible();
    await expect(table(page).getByRole("button", { name: "Create matter" })).toBeVisible();
    await expectAccessible(page);
  });
});
