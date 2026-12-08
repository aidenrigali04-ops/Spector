import { expect, test, type Locator, type Page } from "@playwright/test";
import { addIntakeMatter, AUTH_STATE, createTestClient, deleteClientsNamed, expectAccessible, expectHydrated, resetViews, savedViewParams } from "./support";

/*
 * A table's columns and a board's card fields, as HubSpot's Edit columns and its board cards: chosen,
 * ordered and resized, in the address and so in a saved view. At Hale & Ortiz LLP. Every name is invented.
 */

const CLIENT = "Cardfield Test Partners LLC";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CLIENT_DEFAULT = ["Name", "Status", "Attorney", "Practice area", "Open matters", "Last activity", "Email", "Phone", "Created"];

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
/** The headers that say something: not the select-all box, nor the last cell's Edit columns. */
const headers = (table: Locator) => table.getByRole("columnheader").filter({ hasText: /\S/ });
const handle = (table: Locator, column: string) => table.getByRole("separator", { name: `Resize ${column}` });
const saveAsNew = async (page: Page, bar: Locator, name: string) => {
  await bar.getByRole("button", { name: "Save as new view" }).click();
  const save = page.getByRole("dialog", { name: "Save as new view" });
  await save.getByLabel("Name").fill(name);
  await save.getByRole("button", { name: "Save view" }).click();
  await expect.poll(() => param(page, "view")).toMatch(UUID);
  return param(page, "view")!;
};
const savedParam = async (id: string, name: string) => new URLSearchParams((await savedViewParams(id)) ?? "").get(name);

test.describe("edit columns and card fields at Hale & Ortiz LLP", () => {
  test.use({ storageState: AUTH_STATE.rachel });
  test.beforeEach(resetViews);
  test.afterAll(async () => {
    await resetViews();
    await deleteClientsNamed(CLIENT);
  });

  test("columns are chosen, ordered and resized, and saved with the view", async ({ page }) => {
    await page.goto("/clients");
    const table = page.getByRole("table", { name: "Clients" });
    await expect(headers(table)).toHaveText(CLIENT_DEFAULT);
    const actions = page.getByRole("button", { name: "Actions" });
    await expectHydrated(actions);
    await actions.click();
    await page.getByRole("menuitem", { name: "Edit columns" }).click();

    // Properties on the left, found by typing; the columns on the right, Name always first.
    const dialog = page.getByRole("dialog", { name: "Edit columns" });
    const chosen = dialog.getByRole("list", { name: "Columns" });
    await expect(chosen.getByRole("listitem")).toHaveText(CLIENT_DEFAULT);
    await dialog.getByRole("searchbox", { name: "Search properties" }).fill("indus");
    await expect(dialog.getByRole("checkbox")).toHaveText(["Industry"]);
    await dialog.getByRole("checkbox", { name: "Industry" }).click();
    await dialog.getByRole("searchbox", { name: "Search properties" }).fill("");
    await dialog.getByRole("checkbox", { name: "Phone" }).click();
    await chosen.getByRole("button", { name: "Move Industry up" }).click();
    await expect(chosen.getByRole("listitem")).toHaveText(["Name", "Status", "Attorney", "Practice area", "Open matters", "Last activity", "Email", "Industry", "Created"]);
    await expect(chosen.getByRole("button", { name: "Move Status up" })).toBeDisabled();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(dialog).toBeHidden();
    await expect(headers(table)).toHaveText(["Name", "Status", "Attorney", "Practice area", "Open matters", "Last activity", "Email", "Industry", "Created"]);
    await expect.poll(() => param(page, "cols")).toBe("status,attorney,practice,matters,last_activity,email,industry,created");

    // Narrower by dragging the header's edge, never under 96; wider by the keyboard, in 16-pixel steps.
    const status = handle(table, "Status");
    const box = (await status.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(status).toHaveAttribute("aria-valuenow", "96");
    await expect.poll(() => param(page, "cols")).toBe("status:96,attorney,practice,matters,last_activity,email,industry,created");
    const industry = handle(table, "Industry");
    await expect(industry).toHaveAttribute("aria-valuenow", "168");
    await industry.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(industry).toHaveAttribute("aria-valuenow", "200");
    await expect.poll(() => param(page, "cols")).toBe("status:96,attorney,practice,matters,last_activity,email,industry:200,created");

    // A view keeps its columns, their order and their widths.
    const id = await saveAsNew(page, page.getByRole("search", { name: "Filter clients" }), "Industry desk");
    expect(await savedParam(id, "cols")).toBe("status:96,attorney,practice,matters,last_activity,email,industry:200,created");
    await page.reload();
    await expect(headers(table)).toHaveText(["Name", "Status", "Attorney", "Practice area", "Open matters", "Last activity", "Email", "Industry", "Created"]);
    await expect(handle(table, "Industry")).toHaveAttribute("aria-valuenow", "200");
  });

  test("a board's card fields are chosen and kept", async ({ page }) => {
    const client = await createTestClient(CLIENT);
    await addIntakeMatter(client, "CF-001", "Cardfield lease", { stage: "Consultation", practice_area: "Real estate", jurisdiction: "New York" });
    await page.goto("/matters?layout=board&q=cardfield");
    const card = page.getByRole("region", { name: /board$/ }).getByRole("listitem").filter({ has: page.getByRole("link", { name: "Cardfield lease", exact: true }) });
    await expect(card).toContainText(`CF-001 · ${CLIENT}`);
    await expect(card).not.toContainText("Real estate");

    // Up to four, the defaults checked: once four are chosen, the rest wait for one to go.
    const open = page.getByRole("button", { name: "Card fields" });
    await expectHydrated(open);
    await open.click();
    const fields = page.getByRole("menu", { name: "Card fields" });
    await expect(fields.getByRole("menuitemcheckbox", { checked: true })).toHaveText(["Client", "Lead attorney", "Next task", "Conflicts"]);
    await expect(fields.getByRole("menuitemcheckbox", { name: "Practice area" })).toBeDisabled();
    await fields.getByRole("menuitemcheckbox", { name: "Next task" }).click();
    await fields.getByRole("menuitemcheckbox", { name: "Practice area" }).click();
    await fields.getByRole("menuitemcheckbox", { name: "Lead attorney" }).click();
    await fields.getByRole("menuitemcheckbox", { name: "Jurisdiction" }).click();
    await expect(fields.getByRole("menuitemcheckbox", { name: "Opened" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(fields).toBeHidden();
    await expect(card).toContainText("Real estate");
    await expect(card).toContainText("New York");
    await expect(card).toContainText(`CF-001 · ${CLIENT}`);
    await expect.poll(() => param(page, "card")).toBe("client,practice,conflicts,jurisdiction");

    // Kept on the way to the table and back, and in a view.
    await page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: "Table" }).click();
    await page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: "Board" }).click();
    await expect(card).toContainText("New York");
    const id = await saveAsNew(page, page.getByRole("search", { name: "Filter matters" }), "Where it's filed");
    expect(await savedParam(id, "card")).toBe("client,practice,conflicts,jurisdiction");
    await page.reload();
    await expect(card).toContainText("Real estate");
  });

  test("Reset to default", async ({ page }) => {
    // A table's own Edit columns, in its header's last cell.
    await page.goto("/matters?cols=opened:200,client");
    const table = page.getByRole("table", { name: "Matters" });
    await expect(headers(table)).toHaveText(["Number", "Matter", "Opened", "Client"]);
    const edit = table.getByRole("button", { name: "Edit columns" });
    await expectHydrated(edit);
    await edit.click();
    const dialog = page.getByRole("dialog", { name: "Edit columns" });
    await dialog.getByRole("button", { name: "Reset to default" }).click();
    await expect(dialog.getByRole("list", { name: "Columns" }).getByRole("listitem")).toHaveText([
      "Number",
      "Matter",
      "Client",
      "Stage",
      "Lead attorney",
      "Practice area",
      "Opened",
      "Last activity",
    ]);
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(headers(table)).toHaveText(["Number", "Matter", "Client", "Stage", "Lead attorney", "Practice area", "Opened", "Last activity"]);
    await expect.poll(() => param(page, "cols")).toBeNull();
    await expect(handle(table, "Opened")).toHaveAttribute("aria-valuenow", "128");

    // A board's card fields go back to theirs.
    await page.goto("/matters?layout=board&card=practice");
    const open = page.getByRole("button", { name: "Card fields" });
    await expectHydrated(open);
    await open.click();
    const fields = page.getByRole("menu", { name: "Card fields" });
    await expect(fields.getByRole("menuitemcheckbox", { checked: true })).toHaveText(["Practice area"]);
    await fields.getByRole("menuitem", { name: "Reset to default" }).click();
    await expect(fields.getByRole("menuitemcheckbox", { checked: true })).toHaveText(["Client", "Lead attorney", "Next task", "Conflicts"]);
    await expect.poll(() => param(page, "card")).toBeNull();
  });
});
