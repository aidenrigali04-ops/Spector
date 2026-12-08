import { expect, test, type Page } from "@playwright/test";
import { addIntakeMatter, AUTH_STATE, createTestClient, deleteClientsNamed, expectHydrated, matterRow } from "./support";

/*
 * Deleting a matter, as a client is deleted: from its record's Actions, with Undo, and restorable for
 * 90 days from its record's banner or from Recently deleted. Made for the test, on a client no seed uses.
 */

const CLIENT = "Brackenfold Ironmongers";
const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const actions = (page: Page) => page.getByRole("button", { name: "Actions", exact: true });

async function deleteFromRecord(page: Page, id: string) {
  await page.goto(`/matters/${id}`);
  await expectHydrated(actions(page));
  await actions(page).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  // Delete leaves the record for the Matters list.
  await expect(page).toHaveURL(/\/matters(\?.*)?$/);
}

test.describe("deleting a matter, as Rachel Lee", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.afterEach(() => deleteClientsNamed(CLIENT));

  test("Delete matter with Undo; restore from Recently deleted", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    const id = await addIntakeMatter(client, "BI-301", "Kiln permit");

    await deleteFromRecord(page, id);
    await expect(toasts(page).getByText("Kiln permit deleted")).toBeVisible();
    await expect.poll(async () => (await matterRow(id)).deleted_at).not.toBeNull();
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(toasts(page).getByText("Kiln permit restored")).toBeVisible();
    expect((await matterRow(id)).deleted_at).toBeNull();

    await deleteFromRecord(page, id);
    await page.goto("/matters?q=kiln");
    await expect(page.getByRole("link", { name: "Kiln permit" })).toHaveCount(0);

    // Its record still opens, read-only, with who deleted it and Restore.
    await page.goto(`/matters/${id}`);
    const banner = page.getByRole("region", { name: "Deleted matter" });
    await expect(banner).toContainText("Rachel Lee deleted this matter on");
    await expect(banner.getByRole("button", { name: "Restore" })).toBeVisible();
    await expect(actions(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add party" })).toHaveCount(0);

    // Recently deleted lists it as a matter, with Restore, and says it keeps matters as well.
    await page.goto("/clients/deleted");
    await expect(page.getByText("Clients, people and matters deleted in the last 90 days.")).toBeVisible();
    const row = page.getByRole("table", { name: "Recently deleted" }).getByRole("row").filter({ hasText: "Kiln permit (BI-301)" });
    await expect(row).toContainText("Matter");
    await row.getByRole("button", { name: "Restore Kiln permit (BI-301)" }).click();
    await expect(toasts(page).getByText("Kiln permit (BI-301) restored")).toBeVisible();
    await expect(row).toHaveCount(0);
    expect((await matterRow(id)).deleted_at).toBeNull();

    await page.goto("/matters?q=kiln");
    await expect(page.getByRole("link", { name: "Kiln permit" })).toBeVisible();
  });
});
