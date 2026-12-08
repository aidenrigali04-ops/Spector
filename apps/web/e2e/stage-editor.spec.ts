import { expect, test, type Page } from "@playwright/test";
import {
  addIntakeMatter,
  AUTH_STATE,
  createTestClient,
  deleteClientsNamed,
  expectHydrated,
  matterRow,
  restorePipeline,
  signIn,
  snapshotPipeline,
  type PipelineSnapshot,
} from "./support";

/*
 * An admin edits a pipeline's stages, as in HubSpot's pipeline editor. At Northgate Law PLLC, whose
 * pipelines hold no matters but each test's own, so Hale & Ortiz's board is never touched; every edit
 * is put back after each test.
 */

const FIRM = "Northgate Law PLLC";
const CLIENT = "Quarry Hill Bakery";

const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });
const board = (page: Page) => page.getByRole("region", { name: /board$/ });
const headings = (page: Page) => board(page).getByRole("heading", { level: 2 });
const column = (page: Page, stage: string) => board(page).getByRole("region", { name: new RegExp(`^${stage} \\d+$`) });
const card = (page: Page, name: string) => board(page).getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });

async function openEditor(page: Page) {
  await page.goto("/matters?layout=board");
  const edit = page.getByRole("button", { name: "Edit stages" });
  await expectHydrated(edit);
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Edit stages: Intake" });
  await expect(dialog.getByRole("textbox", { name: "Name of stage 1" })).toHaveValue("New lead");
  return dialog;
}

test.describe("editing stages, as Avery Chen", () => {
  test.use({ storageState: AUTH_STATE.avery });
  let before: PipelineSnapshot;
  test.beforeEach(async () => {
    before = await snapshotPipeline(FIRM);
  });
  test.afterEach(async () => {
    await deleteClientsNamed(CLIENT);
    await restorePipeline(before);
  });

  test("an admin adds, renames, reorders and removes a stage, and the board follows", async ({ page }) => {
    const client = await createTestClient(CLIENT, { firm: FIRM });
    const id = await addIntakeMatter(client, "QH-101", "Bakery lease", { stage: "Engagement", firm: FIRM });

    const dialog = await openEditor(page);
    // Open and Closed end the pipeline as they are.
    await expect(dialog.getByRole("list", { name: "Stages" }).getByRole("listitem")).toHaveCount(6);
    await expect(dialog.getByRole("button", { name: "Remove Open" })).toHaveCount(0);

    await dialog.getByRole("textbox", { name: "Name of stage 2" }).fill("Intake call");
    await dialog.getByRole("button", { name: "Move Conflicts up" }).click();
    await expect(dialog.getByRole("textbox", { name: "Name of stage 2" })).toHaveValue("Conflicts");
    await expect(dialog.getByRole("button", { name: "Move Conflicts up" })).toBeFocused();

    await dialog.getByRole("button", { name: "Add stage" }).click();
    const added = dialog.getByRole("textbox", { name: "Name of stage 5" });
    await expect(added).toBeFocused();
    await added.fill("Referral review");
    await dialog.getByRole("spinbutton", { name: "Days before Referral review stalls" }).fill("5");

    // Engagement holds the bakery's matter: removing it asks where the matter goes.
    await dialog.getByRole("button", { name: "Remove Engagement" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    const where = dialog.getByRole("combobox", { name: "Where Engagement's matters go" });
    await expect(where).toBeFocused();
    await where.click();
    await page.getByRole("option", { name: "Conflicts" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(toasts(page).getByText("Stages saved")).toBeVisible();
    await expect(headings(page)).toHaveText(["New lead 0", "Conflicts 1", "Intake call 0", "Referral review 0", "Open 0", "Closed 0"]);
    await expect(card(page, "Bakery lease")).toBeVisible();
    await expect(column(page, "Conflicts").getByRole("listitem")).toHaveCount(1);
    expect(await matterRow(id)).toMatchObject({ intakeStage: "Conflicts" });
  });

  test("a stage can't take Open's or Closed's name", async ({ page }) => {
    const dialog = await openEditor(page);
    const first = dialog.getByRole("textbox", { name: "Name of stage 1" });
    await first.fill("open");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(first).toHaveAccessibleDescription("Another stage is called Open.");
    await expect(first).toBeFocused();

    await first.fill("Closed ");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(first).toHaveAccessibleDescription("Another stage is called Closed.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(headings(page)).toHaveText(["New lead 0", "Consultation 0", "Conflicts 0", "Engagement 0", "Open 0", "Closed 0"]);
  });

  test("a stage's required property is asked for on the next move", async ({ page }) => {
    const client = await createTestClient(CLIENT, { firm: FIRM });
    const id = await addIntakeMatter(client, "QH-102", "Oven permit", { firm: FIRM });

    const dialog = await openEditor(page);
    await dialog.getByRole("button", { name: "Consultation requires: None" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Jurisdiction" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("button", { name: "Consultation requires: Jurisdiction" })).toBeVisible();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);

    await column(page, "Consultation").scrollIntoViewIfNeeded();
    await card(page, "Oven permit").dragTo(column(page, "Consultation"));
    const ask = page.getByRole("dialog", { name: "Move to Consultation" });
    await ask.getByRole("textbox", { name: "Jurisdiction" }).fill("Vermont");
    await ask.getByRole("button", { name: "Save and move" }).click();
    await expect(ask).toHaveCount(0);
    await expect.poll(async () => (await matterRow(id)).intakeStage).toBe("Consultation");
    expect(await matterRow(id)).toMatchObject({ jurisdiction: "Vermont" });
  });
});

test.describe("as Priya Shah, an attorney", () => {
  test("only an admin sees Edit stages", async ({ page }) => {
    await signIn(page, "priya.shah@haleortiz.example");
    await page.goto("/matters?layout=board");
    await expect(page.getByRole("button", { name: "Pipeline: Intake" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit stages" })).toHaveCount(0);
  });
});
