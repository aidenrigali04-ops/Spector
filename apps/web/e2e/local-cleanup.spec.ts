import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * Cleanup (M1, Slice 6), on local mode's seeded firm with one client on file a second time, misspelled. Dana has Spector
 * look through the records from Data quality: each proposal waits for Dana, a pair opens in the merge sheet, and a role
 * is added with Undo. The answers are recordings (packages/evals/fixtures/features/clients-cleanup.json), so this is the
 * list and the saves, not what a model would say. Which records are read, and what's left out, is proven in
 * src/server/crm/cleanup.test.ts.
 */

const TWICE = "Bellhaven Marine Suply";
const PAIR = `${BELLHAVEN} and ${TWICE}`;

const list = (page: Page) => page.getByRole("table", { name: "Proposed fixes" });

async function look(page: Page): Promise<void> {
  await page.goto("/clients/data-quality");
  const tab = page.getByRole("tab", { name: "Cleanup" });
  await expectHydrated(tab);
  await tab.click();
  await page.getByRole("button", { name: "Look for more to fix" }).click();
  await expect(list(page)).toBeVisible();
}

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
test.beforeAll(() => createTestClient(TWICE));
test.afterAll(() => deleteClientsWithDocumentsNamed(TWICE));

test("a client on file twice and a missing role are proposed, and change only when Dana says so", async ({ page }) => {
  await look(page);
  const pair = list(page).getByRole("row").filter({ hasText: TWICE });
  await expect(pair).toContainText("May be the same client");
  await expect(pair).toContainText("The second name leaves a letter out of Supply.");
  const jordan = list(page).getByRole("row").filter({ hasText: "Jordan Pike" });
  await expect(jordan).toContainText("Decision maker");
  await expect(jordan).toContainText("Job title: Director of operations.");
  await expectAccessible(page);
  await shot(page, "cleanup-1-found");

  await jordan.getByRole("button", { name: "Add role for Jordan Pike: Decision maker" }).click();
  await expect(page.getByText(`Jordan Pike is now Decision maker at ${BELLHAVEN}`)).toBeVisible();
  await expect(jordan).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(jordan).toBeVisible();

  // Reviewing is the merge sheet Manage duplicates opens, and closing it merges nothing.
  await pair.getByRole("button", { name: `Review ${PAIR}` }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: /^Merge/ })).toBeVisible();
  await shot(page, "cleanup-2-review");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await pair.getByRole("button", { name: `Not duplicates: ${PAIR}` }).click();
  await expect(page.getByText(`${BELLHAVEN} and ${TWICE} marked as not duplicates`)).toBeVisible();
  await expect(pair).toHaveCount(0);
  // Said once, it stays said.
  await look(page);
  await expect(list(page).getByRole("row").filter({ hasText: "Jordan Pike" })).toBeVisible();
  await expect(pair).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the proposals fit, each with why", async ({ page }) => {
    await look(page);
    const jordan = list(page).getByRole("row").filter({ hasText: "Jordan Pike" });
    await expect(jordan.getByText("Job title: Director of operations.").filter({ visible: true })).toBeVisible();
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await shot(page, "cleanup-3-phone");
  });
});
