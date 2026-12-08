import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  addMatter,
  addPartyClient,
  AUTH_STATE,
  clientValues,
  createTestClient,
  deleteClientsNamed,
  expectAccessible,
  expectHydrated,
  followersOf,
  markClientDeleted,
  markMatterDeleted,
  memberId,
} from "./support";

/*
 * A client's Actions, as HubSpot's: Follow, Copy link and Delete. Delete has Undo, and a deleted
 * client stays restorable for 90 days, from its own address or from Recently deleted. A client the
 * firm has represented can't be deleted: it's kept for conflict checks, and offered as a former
 * client instead. Every client here is made for the test, and removed.
 */

const NY = "America/New_York";
const DAY = 86_400_000;

const FOLLOWED = "Gannet Rigging Co.";
const DELETED = "Bluefin Cafe";
const ZED = "Osprey Tile Works";
const BANNER = "Corvid Letterpress";
const KEPT = "Heronsgate Mills";
const LISTED = "Plover Signworks";
const OWNER = "Fernhill Cooperage";
const PARTY = "Redwing Salvage";

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const actions = (page: Page) => page.getByRole("button", { name: "Actions", exact: true });
const clientsTable = (page: Page) => page.getByRole("table", { name: "Clients" });
/** A dialog's buttons by what a screen reader calls them, in order: the X is "Close". */
const buttonNames = (within: Locator) =>
  within.getByRole("button").evaluateAll((all) => all.map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? ""));

/** "Dec 7", or "Mar 7, 2027" when it isn't this year, in the firm's zone. */
function day(at: Date): string {
  const year = (d: Date) => new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: NY }).format(d);
  const sameYear = year(at) === year(new Date());
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: NY }).format(at);
}

async function openRecord(page: Page, id: string) {
  await page.goto(`/clients/${id}`);
  await expectHydrated(actions(page));
}

test.describe("a client's actions, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(async () => {
    // The matter's client goes before the party on it.
    for (const name of [FOLLOWED, DELETED, ZED, BANNER, KEPT, LISTED, OWNER, PARTY]) await deleteClientsNamed(name);
  });

  test("Follow in Actions marks the client followed, and pressing it again stops", async ({ page, context }) => {
    const id = await createTestClient(FOLLOWED);
    const rachel = await memberId("rachel.lee@haleortiz.example");
    await openRecord(page, id);

    await actions(page).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "Follow" })).toHaveAttribute("aria-checked", "false");
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Copy link", "Delete"]);
    await page.getByRole("menuitemcheckbox", { name: "Follow" }).click();
    await expect(toasts(page).getByText(`Following ${FOLLOWED}`)).toBeVisible();
    await expect.poll(() => followersOf(id)).toEqual([rachel]);

    // The record says so after a reload too: it's read from the database.
    await page.reload();
    await expectHydrated(actions(page));
    await actions(page).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "Follow" })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitemcheckbox", { name: "Follow" }).click();
    await expect(toasts(page).getByText(`Stopped following ${FOLLOWED}`)).toBeVisible();
    await expect.poll(() => followersOf(id)).toEqual([]);
    await expect(actions(page)).toBeFocused();

    // Copy link puts the record's address on the clipboard.
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Copy link" }).click();
    await expect(toasts(page).getByText("Link copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`/clients/${id}`, page.url()).toString());
  });

  test("deleting a client returns to the list with Undo, and Undo brings it back", async ({ page }) => {
    const id = await createTestClient(DELETED);
    // The list as it was left: searched for the client.
    await page.goto("/clients?q=Bluefin");
    await clientsTable(page).getByRole("link", { name: DELETED, exact: true }).click();
    await expect(page).toHaveURL(`/clients/${id}`);
    await expectHydrated(actions(page));

    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page).toHaveURL("/clients?q=Bluefin");
    await expect(toasts(page).getByText(`${DELETED} deleted`)).toBeVisible();
    await expect(clientsTable(page).getByText("No clients match")).toBeVisible();
    expect((await clientValues(id)).deleted_at).not.toBeNull();

    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText(`${DELETED} restored`)).toBeVisible();
    await expect(clientsTable(page).getByRole("link", { name: DELETED, exact: true })).toBeVisible();
    expect((await clientValues(id)).deleted_at).toBeNull();
  });

  test("Z undoes while the toast shows", async ({ page }) => {
    const id = await createTestClient(ZED);
    await openRecord(page, id);
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page).toHaveURL("/clients");
    await expect(toasts(page).getByText(`${ZED} deleted`)).toBeVisible();

    await page.keyboard.press("z");
    await expect(toasts(page).getByText(`${ZED} restored`)).toBeVisible();
    await expect.poll(async () => (await clientValues(id)).deleted_at).toBeNull();
  });

  test("a deleted client's address shows the banner, and Restore brings the record back", async ({ page }) => {
    const id = await createTestClient(BANNER);
    const at = new Date(Date.now() - 2 * DAY);
    await markClientDeleted(id, "rachel.lee@haleortiz.example", at);
    await page.goto(`/clients/${id}`);

    const banner = page.getByRole("region", { name: "Deleted client" });
    await expect(banner).toHaveText(
      `Rachel Lee deleted this client on ${day(at)}. Restore it by ${day(new Date(at.getTime() + 90 * DAY))}. After that it's removed for good.Restore`,
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(BANNER);
    // The rest is read-only: nothing to edit, log or add.
    await expect(page.getByRole("button", { name: "Edit name" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Quick actions" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add person" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(actions(page)).toHaveCount(0);
    await expectAccessible(page);

    await expectHydrated(banner.getByRole("button", { name: "Restore" }));
    await banner.getByRole("button", { name: "Restore" }).click();
    await expect(toasts(page).getByText(`${BANNER} restored`)).toBeVisible();
    await expect(banner).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Quick actions" })).toBeVisible();
    expect((await clientValues(id)).deleted_at).toBeNull();

    // After 90 days it's gone for good: the address reads as any missing client's.
    await markClientDeleted(id, "rachel.lee@haleortiz.example", new Date(Date.now() - 91 * DAY));
    await page.goto(`/clients/${id}`);
    await expect(page.getByRole("heading", { name: "Client not found" })).toBeVisible();
  });

  test("a client with matters can't be deleted, and Mark as former is offered", async ({ page }) => {
    const id = await createTestClient(KEPT);
    await addMatter(id, "7781.001", "Mill lease");
    await addMatter(id, "7781.002", "Water rights");
    await openRecord(page, id);

    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: `${KEPT} can't be deleted` });
    await expect(dialog).toContainText(
      "It has 2 matters. Spector keeps every client the firm has represented so conflict checks can find them. Mark it as a former client instead.",
    );
    expect(await buttonNames(dialog)).toEqual(["Cancel", "Mark as former", "Close"]);
    await expect(dialog.getByRole("button", { name: "Mark as former" })).toBeFocused();
    await expectAccessible(page);

    await dialog.getByRole("button", { name: "Mark as former" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(toasts(page).getByText("Marked as a former client")).toBeVisible();
    await expect(page.getByText("Organization · Former client")).toBeVisible();
    const saved = await clientValues(id);
    expect({ status: saved.status, deleted_at: saved.deleted_at }).toEqual({ status: "former", deleted_at: null });

    // Already a former client, the dialog only explains.
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(dialog).toContainText("It has 2 matters. Spector keeps every client the firm has represented so conflict checks can find them.");
    await expect(dialog.getByRole("button", { name: "OK" })).toBeFocused();
    expect(await buttonNames(dialog)).toEqual(["OK", "Close"]);
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(actions(page)).toBeFocused();
  });

  test("a client whose matters are deleted says until when they can be restored, and where", async ({ page }) => {
    const id = await createTestClient(KEPT);
    const lease = await addMatter(id, "7781.001", "Mill lease");
    const rights = await addMatter(id, "7781.002", "Water rights");
    const last = new Date(Date.now() - 2 * DAY);
    await markMatterDeleted(lease, "rachel.lee@haleortiz.example", new Date(Date.now() - 10 * DAY));
    await markMatterDeleted(rights, "rachel.lee@haleortiz.example", last);
    await openRecord(page, id);

    // Its record lists no matters, so the dialog says where they went, and until when the last can come back.
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: `${KEPT} can't be deleted` });
    await expect(dialog).toContainText(
      `Its 2 matters are deleted, and can be restored from Recently deleted until ${day(new Date(last.getTime() + 90 * DAY))}. Spector keeps every client the firm has represented so conflict checks can find them. Mark it as a former client instead.`,
    );
    await expectAccessible(page);
    await dialog.getByRole("link", { name: "Recently deleted" }).click();
    await expect(page.getByRole("heading", { name: "Recently deleted" })).toBeVisible();
    expect((await clientValues(id)).deleted_at).toBeNull();
  });

  test("a client that's a party on a matter can't be deleted, and the dialog says why", async ({ page }) => {
    const owner = await createTestClient(OWNER);
    const matter = await addMatter(owner, "7782.001", "Salvage claim");
    const id = await createTestClient(PARTY, { status: "lead" });
    await addPartyClient(matter, id);
    await openRecord(page, id);

    // Its own record has no matters: the database refuses, and the dialog says why.
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: `${PARTY} can't be deleted` });
    await expect(dialog).toContainText("It's a party on 1 matter. Spector keeps every party to a matter so conflict checks can find them.");
    expect(await buttonNames(dialog)).toEqual(["OK", "Close"]);
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(actions(page)).toBeFocused();
    expect((await clientValues(id)).deleted_at).toBeNull();
  });

  test("Recently deleted lists the client with Restore", async ({ page }) => {
    const id = await createTestClient(LISTED);
    const at = new Date(Date.now() - 3 * DAY);
    await markClientDeleted(id, "rachel.lee@haleortiz.example", at);

    await page.goto("/clients");
    await expectHydrated(actions(page));
    await actions(page).click();
    await page.getByRole("menuitem", { name: "Recently deleted" }).click();
    await expect(page).toHaveURL("/clients/deleted");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recently deleted");

    const table = page.getByRole("table", { name: "Recently deleted" });
    await expect(table.getByRole("columnheader")).toHaveText(["Name", "Type", "Deleted by", "Deleted", "Removed for good on", "Actions"]);
    const row = table.getByRole("row", { name: new RegExp(LISTED) });
    await expect(row.getByRole("cell")).toHaveText([LISTED, "Client", "Rachel Lee", day(at), day(new Date(at.getTime() + 90 * DAY)), "Restore"]);
    await expect(row.getByRole("link", { name: LISTED })).toHaveAttribute("href", `/clients/${id}`);
    await expectAccessible(page);

    await expectHydrated(row.getByRole("button", { name: `Restore ${LISTED}` }));
    await row.getByRole("button", { name: `Restore ${LISTED}` }).click();
    await expect(toasts(page).getByText(`${LISTED} restored`)).toBeVisible();
    await expect(row).toHaveCount(0);
    expect((await clientValues(id)).deleted_at).toBeNull();
  });
});

test.describe("Recently deleted on a phone, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel, viewport: { width: 390, height: 844 } });
  test.afterEach(async () => deleteClientsNamed(LISTED));

  test("the rows stack, with Restore in reach", async ({ page }) => {
    const id = await createTestClient(LISTED);
    const at = new Date(Date.now() - 3 * DAY);
    await markClientDeleted(id, "rachel.lee@haleortiz.example", at);
    await page.goto("/clients/deleted");

    const item = page.getByRole("list", { name: "Recently deleted" }).getByRole("listitem").filter({ hasText: LISTED });
    await expect(item).toContainText(`Client, deleted ${day(at)} by Rachel Lee. Removed for good on ${day(new Date(at.getTime() + 90 * DAY))}.`);
    const restore = item.getByRole("button", { name: `Restore ${LISTED}` });
    const box = (await restore.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await expectHydrated(restore);
    await restore.click();
    await expect(toasts(page).getByText(`${LISTED} restored`)).toBeVisible();
    await expect(item).toHaveCount(0);
  });
});

test.describe("at a firm with nothing deleted, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });

  test("Recently deleted says so when it's empty", async ({ page }) => {
    await page.goto("/clients/deleted");
    await expect(page.getByText("Nothing deleted in the last 90 days.")).toBeVisible();
    await expectAccessible(page);
  });
});
