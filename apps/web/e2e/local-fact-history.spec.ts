import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, LEASE, matterIdByNumber } from "./docs-support";

/*
 * A fact's history (track D, slice 4), on local mode's seeded firm. Dana adds what the client said, corrects it
 * with a reason, sees both versions in its history, can't mark a typed-in note verified, retires it and brings it
 * back. Nothing is ever deleted.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;

test.describe("a fact's history, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("add, correct with a reason, label, retire and restore", async ({ page }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(15_000);
    await page.goto(`/matters/${await matterIdByNumber(LEASE.number)}/file`);
    const sheet = page.getByRole("region", { name: "Fact sheet" });
    const add = sheet.getByRole("form", { name: "Add a fact" });
    await expectHydrated(add.getByRole("button", { name: "Add a fact" }));

    const label = `First visit ${Date.now()}`;
    await add.getByLabel("Label", { exact: true }).fill(label);
    await add.getByLabel("Value").fill("March 12, 2026");
    await add.getByLabel("Type").selectOption("key_date");
    await add.getByLabel("Basis", { exact: true }).selectOption("client_reported");
    await add.getByRole("button", { name: "Add a fact" }).click();
    const row = sheet.getByRole("listitem").filter({ hasText: label }).first();
    await expect(row).toContainText("Key date · Client-reported");
    // The next fact starts unresolved again, never with the last one's basis.
    await expect(add.getByLabel("Basis", { exact: true })).toHaveValue("unresolved");

    // A correction needs a reason, and keeps the earlier value.
    await row.getByRole("button", { name: `Edit ${label}` }).click();
    // While it is edited the row shows its fields, not its text: the form is found by name.
    const edit = sheet.getByRole("form", { name: `Edit ${label}` });
    await edit.getByLabel("Value").fill("March 5, 2026");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit.getByRole("alert")).toHaveText("Say why, in a few words.");
    await edit.getByLabel("Reason for the change").fill("The ER note says March 5");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(row).toContainText("March 5, 2026");
    await row.getByText(/^History \(2\)$/).click();
    await expect(row).toContainText("Reason: The ER note says March 5");
    await expect(row).toContainText("March 12, 2026");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fact-history.png`, fullPage: true });

    // A note typed in has no source: an attorney can label it, but not as verified.
    await row.getByRole("button", { name: `Change basis: ${label}` }).click();
    await row.getByLabel("Basis", { exact: true }).selectOption("verified");
    await row.getByLabel("Reason for the change").fill("Checked");
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.getByRole("alert")).toContainText("add its source from the matter's records first");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fact-label.png`, fullPage: true });
    await expectAccessible(page);
    await row.getByRole("button", { name: "Cancel" }).click();

    await row.getByRole("button", { name: `Retire ${label}` }).click();
    await row.getByLabel("Reason for the change").fill("Duplicate of the intake date");
    await row.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(sheet.getByRole("button", { name: `Edit ${label}` })).toHaveCount(0);

    await sheet.getByText(/^Retired facts \(\d+\)$/).click();
    const gone = sheet.getByRole("listitem").filter({ hasText: label }).first();
    await expect(gone).toContainText("March 5, 2026");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fact-retired.png`, fullPage: true });
    await gone.getByRole("button", { name: `Restore ${label}` }).click();
    await gone.getByLabel("Reason for the change").fill("Retired by mistake");
    await gone.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(sheet.getByRole("button", { name: `Edit ${label}` })).toBeVisible();
  });
});
