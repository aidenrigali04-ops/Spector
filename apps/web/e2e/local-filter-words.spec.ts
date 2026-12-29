import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, BELLHAVEN, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * Filters in words (M1, Slice 6), on local mode's seeded firm. Dana types what the client list should show in its search
 * box, and presses the row under it: the list gets filters Dana can see and change, and a line says what of the words
 * wasn't used. Undo puts the list and the words back. The answer is a recording
 * (packages/evals/fixtures/features/clients-filters.json), so this is the box, the filters and the list, not what a model
 * would say. What Spector is given, and what's refused, is proven in src/server/crm/filter-words.test.ts.
 */

const WORDS = "clients with a matter in intake called bellhaven who pay late";

const box = (page: Page) => page.getByRole("searchbox", { name: "Search clients" });
const table = (page: Page) => page.getByRole("table", { name: "Clients" });
const offer = (page: Page) => page.getByRole("button", { name: /^Make filters from this/ });
const made = (page: Page) => page.getByText(/^Filters made from/).filter({ visible: true }).last();

async function openClients(page: Page): Promise<void> {
  await page.goto("/clients");
  await expectHydrated(table(page));
  await expectHydrated(box(page));
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("what a list should show, typed in its search box, becomes filters that can be changed and undone", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/crm/filters") && asked.push(r.url())));
  await openClients(page);
  // A name is a search as it always was.
  await box(page).fill("Bellhaven");
  await expect(table(page).getByRole("link", { name: BELLHAVEN })).toBeVisible();
  await expect(offer(page)).toBeHidden();
  await box(page).fill(WORDS);
  await expect(offer(page)).toBeVisible();
  await shot(page, "filters-1-offer");
  expect(asked).toEqual([]);

  await offer(page).click();
  await expect(made(page)).toContainText(`Filters made from “${WORDS}”. Not used: “who pay late”.`);
  expect(asked).toHaveLength(1);
  await expect(box(page)).toHaveValue("");
  await expect(table(page).getByRole("link", { name: BELLHAVEN })).toBeVisible();
  await expect(table(page).getByRole("link", { name: "Ridgeway Holdings LLC" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Matters: intake$/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Name: contains bellhaven$/ }).first()).toBeVisible();
  await expectAccessible(page);
  await shot(page, "filters-2-made");

  // They're the address's own, so they last.
  await page.reload();
  await expectHydrated(table(page));
  await expect(page.getByRole("button", { name: /^Matters: intake$/ }).first()).toBeVisible();
});

test("Undo puts the list and the words back", async ({ page }) => {
  await openClients(page);
  await box(page).fill(WORDS);
  await box(page).press("ControlOrMeta+Enter");
  await expect(made(page)).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(box(page)).toHaveValue(WORDS);
  await expect(page.getByRole("button", { name: /^Matters: intake$/ })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the offer and what's made of the words fit", async ({ page }) => {
    await page.goto("/clients");
    await expectHydrated(box(page));
    await box(page).fill(WORDS);
    await expect(offer(page)).toBeVisible();
    // Once it has finished opening.
    await expect.poll(async () => Math.round((await offer(page).boundingBox())!.height)).toBeGreaterThanOrEqual(40);
    await offer(page).click();
    await expect(made(page)).toBeVisible();
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await shot(page, "filters-3-phone");
  });
});
