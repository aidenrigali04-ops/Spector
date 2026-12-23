import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The recovery list (F track, slice 3), as the people of local mode's seeded firm use it. No product has a
 * background consumer yet, so the test-data route stops one job of a stub consumer on the Bellhaven dispute.
 *
 *   Dana (owner)       sees the stopped job with why it stopped, retries it, and it leaves the list
 *   Priya (paralegal)  finds no such page
 */
const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

test.describe.configure({ mode: "serial" });

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("retries a stopped job", async ({ page }) => {
    const made = await page.request.post("/api/workflows/e2e", { data: { op: "stoppedJob", matter: "contractDispute" } });
    expect([made.status(), made.status() === 200 ? "" : await made.text()]).toEqual([200, ""]);
    await page.goto("/workflows/recovery");
    await expect(page.getByRole("heading", { name: "Stopped background work" })).toBeVisible();
    const row = page.getByTestId("stopped-job").filter({ hasText: "Bellhaven contract dispute" }).first();
    await expectHydrated(row.getByRole("button", { name: /Retry/ }));
    await expect(row).toContainText("It failed on every try.");
    await expect(row).toContainText("after 1 try");
    await expectAccessible(page);
    await shot(page, "recovery-1-stopped");
    const before = await page.getByTestId("stopped-job").count();
    await row.getByRole("button", { name: /Retry/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 job sent back to the queue." })).toBeVisible();
    await expect(page.getByTestId("stopped-job")).toHaveCount(before - 1);
    await shot(page, "recovery-2-retried");
    await page.reload();
    await expect(page.getByTestId("stopped-job")).toHaveCount(before - 1);
  });
});

test.describe("as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("finds no recovery list", async ({ page }) => {
    await page.goto("/workflows/recovery");
    await expect(page.getByText("Page not found")).toBeVisible();
    expect((await page.request.get("/api/workflows/recovery")).status()).toBe(404);
  });
});
