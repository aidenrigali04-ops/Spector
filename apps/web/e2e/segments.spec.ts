import { expect, test, type Page } from "@playwright/test";
import {
  addSegment,
  AUTH_STATE,
  createTestClient,
  deleteClientsNamedLike,
  deleteSegmentsNamed,
  expectAccessible,
  expectHydrated,
  segmentMembers,
} from "./support";

/*
 * Segments, as HubSpot's lists: fixed ones that hold the records people add, and ones from filters
 * that hold whatever their filters find. Listed under the Clients index's Actions, each opening its
 * index filtered by it. At Hale & Ortiz LLP; every name is invented.
 */

const PREFIX = "Segwork";
const SEGMENTS = ["Spring mailing", "Open leads", "Holiday cards", "Holiday cards 2026", "Gala guests", "Gala leads", "Busy clients"];
const bulk = (page: Page) => page.getByRole("toolbar", { name: "Selected clients" });
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
const segmentRow = (page: Page, name: string) =>
  page.getByRole("table", { name: "Segments" }).getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });

async function selectPage(page: Page) {
  const box = table(page).getByRole("checkbox", { name: "Select all on this page" });
  await expectHydrated(box);
  await box.click();
}

test.describe("segments at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  const clean = async () => {
    await deleteSegmentsNamed(SEGMENTS);
    await deleteClientsNamedLike(PREFIX);
  };
  test.beforeEach(clean);
  test.afterAll(clean);

  test("add a page of clients to a new segment, then filter by it", async ({ page }) => {
    for (const name of ["Alder", "Birch", "Cedar"]) await createTestClient(`${PREFIX} ${name} LLC`);
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–3 of 3");
    await selectPage(page);
    await bulk(page).getByRole("button", { name: "Add to segment" }).click();
    await page.getByRole("menuitem", { name: "New segment…" }).click();
    const create = page.getByRole("dialog", { name: "New segment" });
    await create.getByLabel("Name").fill("Spring mailing");
    await create.getByRole("button", { name: "Create and add 3 clients" }).click();
    await expect(toasts(page).getByText("Added 3 clients to Spring mailing")).toBeVisible();
    await expect.poll(async () => (await segmentMembers("Spring mailing")).length).toBe(3);

    // A fourth, with three already in it: Undo takes out only the one it added.
    await createTestClient(`${PREFIX} Dogwood LLC`);
    await page.goto(`/clients?q=${PREFIX}`);
    await expect(range(page)).toHaveText("1–4 of 4");
    await selectPage(page);
    await bulk(page).getByRole("button", { name: "Add to segment" }).click();
    await page.getByRole("menuitem", { name: "Spring mailing" }).click();
    const added = toasts(page).getByText("Added 1 client to Spring mailing. 3 were already in it");
    await expect(added).toBeVisible();
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Removed 1 client from Spring mailing")).toBeVisible();
    await expect.poll(async () => (await segmentMembers("Spring mailing")).length).toBe(3);

    // Segments, from Actions, opens the list filtered by it.
    await page.goto("/clients");
    await page.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Segments" }).click();
    await expect(page).toHaveURL(/\/clients\/segments$/);
    await expect(page.getByRole("heading", { name: "Segments" })).toBeVisible();
    const row = segmentRow(page, "Spring mailing");
    await expect(row.getByRole("cell")).toContainText(["Spring mailing", "Clients", "Fixed", "3", "Rachel Lee"]);
    await expectAccessible(page);
    await row.getByRole("link", { name: "Spring mailing" }).click();
    await expect(range(page)).toHaveText("1–3 of 3");
    await expect(page.getByRole("button", { name: /^Segment/ })).toBeVisible();
  });

  test("a segment from filters follows its filters", async ({ page }) => {
    await page.goto("/clients?view=leads");
    await expect(range(page)).toHaveText("1–15 of 15");
    const open = page.getByRole("button", { name: "Advanced filters" });
    await expectHydrated(open);
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Advanced filters" });
    await sheet.getByRole("button", { name: "Save as segment" }).click();
    await sheet.getByLabel("Segment name").fill("Open leads");
    await sheet.getByRole("button", { name: "Save segment" }).click();
    await expect(toasts(page).getByText("Saved Open leads as a segment")).toBeVisible();

    // A new lead joins it by itself.
    await createTestClient(`${PREFIX} Elm LLC`, { status: "lead" });
    await page.goto("/clients/segments");
    const row = segmentRow(page, "Open leads");
    await expect(row.getByRole("cell")).toContainText(["Open leads", "Clients", "From filters", "16"]);
    await row.getByRole("link", { name: "Open leads" }).click();
    await expect(range(page)).toHaveText("1–16 of 16");
  });

  test("removing members with Undo", async ({ page }) => {
    const ids: string[] = [];
    for (const name of ["Fir", "Gum", "Hazel"]) ids.push(await createTestClient(`${PREFIX} ${name} LLC`));
    await addSegment("Holiday cards", "client", ids);

    await page.goto("/clients/segments");
    await segmentRow(page, "Holiday cards").getByRole("link", { name: "Holiday cards" }).click();
    await expect(range(page)).toHaveText("1–3 of 3");
    await selectPage(page);
    await bulk(page).getByRole("button", { name: "Remove from Holiday cards" }).click();
    await expect(toasts(page).getByText("Removed 3 clients from Holiday cards")).toBeVisible();
    await expect(page.getByText("No clients match")).toBeVisible();
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Put 3 clients back in Holiday cards")).toBeVisible();
    await expect(range(page)).toHaveText("1–3 of 3");

    // Renamed, and deleted with Undo, from Segments.
    await page.goto("/clients/segments");
    await segmentRow(page, "Holiday cards").getByRole("button", { name: "More actions for Holiday cards" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const rename = page.getByRole("dialog", { name: "Rename segment" });
    await rename.getByLabel("Name").fill("Holiday cards 2026");
    await rename.getByRole("button", { name: "Rename" }).click();
    const renamed = segmentRow(page, "Holiday cards 2026");
    await expect(renamed).toBeVisible();
    await renamed.getByRole("button", { name: "More actions for Holiday cards 2026" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(toasts(page).getByText("Deleted Holiday cards 2026")).toBeVisible();
    await expect(renamed).toBeHidden();
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Restored Holiday cards 2026")).toBeVisible();
    await expect(renamed).toBeVisible();
    expect(await segmentMembers("Holiday cards 2026")).toHaveLength(3);
  });

  test("a fixed segment inside one from filters counts, the search isn't kept, and a deleted segment holds no one", async ({ page }) => {
    const ids: string[] = [];
    for (const name of ["Ivy", "Juniper"]) ids.push(await createTestClient(`${PREFIX} ${name} LLC`, { status: "lead" }));
    await createTestClient(`${PREFIX} Kapok LLC`, { status: "lead" });
    const guests = await addSegment("Gala guests", "client", ids);
    const inGuests = new URLSearchParams({ more: JSON.stringify([["segment", "in", guests]]) }).toString();

    // The leads among the gala guests, found with a search too, kept as a segment from filters.
    await page.goto(`/clients?view=leads&q=${PREFIX}&${inGuests}`);
    await expect(range(page)).toHaveText("1–2 of 2");
    const open = page.getByRole("button", { name: /^Advanced filters/ });
    await expectHydrated(open);
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Advanced filters" });
    await sheet.getByRole("button", { name: "Save as segment" }).click();
    await expect(sheet.getByText(`The search for “${PREFIX}” isn't kept: a segment keeps the filters only.`)).toBeVisible();
    await sheet.getByLabel("Segment name").fill("Gala leads");
    await sheet.getByRole("button", { name: "Save segment" }).click();
    await expect(toasts(page).getByText("Saved Gala leads as a segment")).toBeVisible();

    // It keeps Gala guests inside it: two leads, not every lead in the firm.
    await page.goto("/clients/segments");
    const row = segmentRow(page, "Gala leads");
    await expect(row.getByRole("cell")).toContainText(["Gala leads", "Clients", "From filters", "2"]);

    // A segment from filters can't go inside another one.
    await row.getByRole("link", { name: "Gala leads" }).click();
    await expect(range(page)).toHaveText("1–2 of 2");
    await expectHydrated(open);
    await open.click();
    const save = sheet.getByRole("button", { name: "Save as segment" });
    await expect(save).toBeDisabled();
    await save.locator("..").hover();
    await expect(page.getByRole("tooltip")).toHaveText("A segment from filters can't include another segment from filters. Add its filters instead.");
    await page.keyboard.press("Escape");

    // Deleted since the list was opened, Gala guests holds no one: exporting says why, and the list is empty.
    await page.goto(`/clients?${inGuests}`);
    await expect(range(page)).toHaveText("1–2 of 2");
    await deleteSegmentsNamed(["Gala guests"]);
    const actions = page.getByRole("button", { name: "Actions" });
    await expectHydrated(actions);
    await actions.click();
    await page.getByRole("menuitem", { name: "Export view" }).click();
    const dialog = page.getByRole("dialog", { name: "Export view" });
    await dialog.getByRole("button", { name: "Export" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("A segment in these filters was deleted, so there's nothing to export. Remove it and try again.");
    await page.goto(`/clients?${inGuests}`);
    await expect(page.getByText("No clients match")).toBeVisible();
  });

  test("a decimal in a count filter reads as whole numbers, in the list and in a segment", async ({ page }) => {
    const more = (n: number) => new URLSearchParams({ more: JSON.stringify([["open_matters", "gt", n]]) }).toString();
    await page.goto(`/clients?${more(1)}`);
    const whole = await range(page).textContent();
    expect(whole).toMatch(/^1–\d+ of \d+$/);
    // More than 1.5 open matters is more than 1: the same clients, not an error.
    await page.goto(`/clients?${more(1.5)}`);
    await expect(range(page)).toHaveText(whole!);
    const open = page.getByRole("button", { name: /^Advanced filters/ });
    await expectHydrated(open);
    await open.click();
    const sheet = page.getByRole("dialog", { name: "Advanced filters" });
    await sheet.getByRole("button", { name: "Save as segment" }).click();
    await sheet.getByLabel("Segment name").fill("Busy clients");
    await sheet.getByRole("button", { name: "Save segment" }).click();
    await expect(toasts(page).getByText("Saved Busy clients as a segment")).toBeVisible();

    // Segments lists it with its count, beside the rest.
    await page.goto("/clients/segments");
    const total = whole!.split(" of ")[1]!;
    await expect(segmentRow(page, "Busy clients").getByRole("cell")).toContainText(["Busy clients", "Clients", "From filters", total]);
  });
});
