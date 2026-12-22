import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";

/*
 * Case theory and intake assumptions (O: firm operations, slice 7), on local mode's seeded firm. Dana writes a theory,
 * publishes a second version and restores the first, which comes back as version 3. An insurance limit unknown at
 * intake and later known shows both values. Priya, a paralegal, sees the assumptions but not the theory, and the
 * walled matter's Theory page isn't there for her. That tasks and deadlines stay put is proven in
 * packages/db/test/case-theory.test.ts.
 */

const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });

async function pick(page: Page, combobox: ReturnType<Page["getByRole"]>, option: string) {
  await combobox.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test.describe("case theory, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });
  // The dev server compiles the Theory page and its dialogs on first open.
  test.setTimeout(180_000);

  test("versions with reasons, a restore that adds an entry, and an assumption's original beside its current", async ({ page }) => {
    const matterId = await matterIdByNumber(CONTRACT.number);
    await page.goto(`/matters/${matterId}`);
    await expectHydrated(page.getByRole("link", { name: "Theory" }));
    await page.getByRole("link", { name: "Theory" }).click();
    await expect(page.getByRole("heading", { name: "Theory", level: 1 })).toBeVisible();

    // Version 1.
    await expectHydrated(page.getByRole("button", { name: "Write the case theory" }));
    await page.getByRole("button", { name: "Write the case theory" }).click();
    let editor = dialog(page, "Case theory");
    await editor.getByRole("textbox", { name: "Issue 1", exact: true }).fill("Breach of the supply contract");
    await editor.getByLabel("Assumptions").fill("Orbit received the March notice");
    await editor.getByLabel("Why it changed").fill("First theory after intake");
    await editor.getByRole("button", { name: "Publish" }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByText("Version 1 ·")).toBeVisible();

    // Version 2 changes the issue; the review list appears.
    await page.getByRole("button", { name: "Publish a new version" }).click();
    editor = dialog(page, "Version 2");
    await editor.getByRole("textbox", { name: "Issue 1", exact: true }).fill("Anticipatory repudiation");
    await editor.getByLabel("Why it changed").fill("Orbit's April letter refused delivery");
    await editor.getByRole("button", { name: "Publish" }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole("heading", { name: "Review after version 2" })).toBeVisible();
    await expect(page.getByText("Anticipatory repudiation").first()).toBeVisible();

    // Restoring version 1 publishes it again as version 3.
    await page.getByText(/^Earlier versions/).click();
    await page.getByRole("button", { name: "Restore" }).last().click();
    const restore = dialog(page, "Restore version 1");
    await restore.getByLabel("Why").fill("The letter was withdrawn");
    await restore.getByRole("button", { name: "Restore" }).click();
    await expect(restore).toBeHidden();
    await expect(page.getByText(/Version 3 \(restored from version 1\)/)).toBeVisible();
    await expect(page.getByText(/^Earlier versions \(2\)/)).toBeVisible();

    // An insurance limit, unknown at intake, later known: both values show.
    await page.getByRole("button", { name: "Add an assumption" }).click();
    const add = dialog(page, "Add an assumption");
    await add.getByLabel("Assumption").fill("Orbit's insurance limit");
    await pick(page, add.getByRole("combobox", { name: "State" }), "Unknown");
    await add.getByRole("button", { name: "Save" }).click();
    await expect(add).toBeHidden();
    await page.getByRole("button", { name: "Update" }).click();
    const update = dialog(page, "Orbit's insurance limit");
    await pick(page, update.getByRole("combobox", { name: "State" }), "Known");
    await update.getByLabel("What is known").fill("$2,000,000 per occurrence");
    await update.getByRole("button", { name: "Save" }).click();
    await expect(update).toBeHidden();
    await expect(page.getByText("$2,000,000 per occurrence")).toBeVisible();
    await expect(page.getByText("At intake: Unknown")).toBeVisible();

    // A revisit at a milestone is recorded.
    await page.getByRole("button", { name: "Revisit at a milestone" }).click();
    const revisit = dialog(page, "Revisit at a milestone");
    await revisit.getByLabel("Milestone").fill("Close of discovery");
    await revisit.getByRole("button", { name: "Record" }).click();
    await expect(revisit).toBeHidden();
    await expect(page.getByText(/^Revisited: Close of discovery/)).toBeVisible();
    await expectAccessible(page);
  });
});

test.describe("case theory, as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });
  test.setTimeout(120_000);

  test("a paralegal sees the assumptions but not the theory; a walled matter's page isn't there", async ({ page }) => {
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}/theory`);
    await expect(page.getByText("Only the matter's lawyers see its case theory.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Write the case theory|Publish a new version/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Intake assumptions" })).toBeVisible();

    await page.goto(`/matters/${await matterIdByNumber(ACQUISITION.number)}/theory`);
    await expect(page.getByRole("heading", { name: "This matter isn't available" })).toBeVisible();
  });
});
