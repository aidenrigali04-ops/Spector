import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, clientIdByName, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * Formatting in the data quality list (Task 33c), on local mode's seeded firm with two clients whose names are written in
 * small letters: accepting one fix, or all of them, saves them, and Undo puts each one back as it was. HubSpot isn't
 * mentioned, as nothing here came from it. The rules are tested in @spector/core, and Cleanup in local-cleanup.spec.ts.
 */

const HERON = "heron quay marine llc";
const HERON_FIXED = "Heron Quay Marine LLC";
const PLOVER = "plover street books";
const PLOVER_FIXED = "Plover Street Books";

const list = (page: Page) => page.getByRole("table", { name: "Formatting fixes" });
const accept = (page: Page, name: string) => page.getByRole("button", { name: `Accept the Name fix for ${name}` });
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true });
async function open(page: Page): Promise<void> {
  await page.goto("/clients/data-quality");
  await expectHydrated(page.getByRole("tab", { name: /^Formatting/ }));
}

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

const remove = async () => {
  for (const name of [HERON, HERON_FIXED, PLOVER, PLOVER_FIXED]) await deleteClientsWithDocumentsNamed(name);
};
test.beforeAll(async () => {
  await remove();
  await createTestClient(HERON);
  await createTestClient(PLOVER);
});
test.afterAll(remove);

test("a fix is saved when it's accepted, and Undo puts it back", async ({ page }) => {
  await open(page);
  await expect(accept(page, HERON)).toBeVisible();
  await expect(page.getByRole("tab", { name: /HubSpot/ })).toHaveCount(0);
  await expectAccessible(page);
  await accept(page, HERON).click();
  await expect(page.getByText(`Fixed the name on ${HERON}`)).toBeVisible();
  await expect(accept(page, HERON)).toHaveCount(0);
  await undo(page).click();
  await expect(accept(page, HERON)).toBeVisible();
  expect(await clientIdByName(HERON)).toBeTruthy();

  await accept(page, HERON).click();
  await expect(page.getByText(`Fixed the name on ${HERON}`)).toBeVisible();
  await open(page);
  await expect(accept(page, PLOVER)).toBeVisible();
  await expect(accept(page, HERON)).toHaveCount(0);
  expect(await clientIdByName(HERON_FIXED)).toBeTruthy();
});

test("Accept all saves every one, and Undo puts every one back", async ({ page }) => {
  await open(page);
  await expect(accept(page, PLOVER)).toBeVisible();
  const before = await list(page).getByRole("row").count();
  await page.getByRole("button", { name: "Accept all" }).click();
  await expect(page.getByText(`Fixed ${before - 1} ${before === 2 ? "value" : "values"}`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Nothing to fix")).toBeVisible();
  expect(await clientIdByName(PLOVER_FIXED)).toBeTruthy();
  await undo(page).click();
  await expect(list(page).getByRole("row")).toHaveCount(before, { timeout: 60_000 });
  await open(page);
  await expect(list(page).getByRole("row")).toHaveCount(before);
  expect(await clientIdByName(PLOVER)).toBeTruthy();
});

test("on a phone every tab can be reached, and nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(accept(page, PLOVER)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const last = page.getByRole("tab").last();
  await last.click();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expectAccessible(page);
  await shot(page, "data-quality-phone");
});
