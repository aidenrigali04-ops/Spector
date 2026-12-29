import { expect, test, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, clientIdByName, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Two things on a client's own page, on local mode's seeded firm. What else a client or a contact goes by is kept on
 * their page, with no matter needed. And a client's next matter takes a number no other client's matter has: the seeded
 * firm numbers across its clients, so what's offered follows the firm's latest. Which number is offered is proven in
 * packages/core/src/crm/matter-number.test.ts; whose matters it goes by, in matters/numbers-and-names.test.ts.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);
test.use({ storageState: AUTH_STATE.dana });

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const run = Date.now();
const CLIENT = `Thornbury Cold Storage ${run}`;
const OTHER = `Aldermoor Quarries ${run}`;
let id = "";

test.beforeAll(async () => {
  for (const name of [CLIENT, OTHER]) await createTestClient(name);
  id = await clientIdByName(CLIENT);
});
test.afterAll(async () => {
  for (const name of [CLIENT, OTHER]) await deleteClientsWithDocumentsNamed(name);
});

async function openClient(page: Page) {
  await page.goto(`/clients/${id}`);
  await expectHydrated(page.getByRole("button", { name: "Actions", exact: true }));
}

/** Adds another name from the record's own page, by keyboard, and comes back to where it was opened. */
async function alsoKnownAs(page: Page, of: string, name: string) {
  const pencil = page.getByRole("button", { name: "Edit other names" });
  await expectHydrated(pencil);
  await pencil.focus();
  await page.keyboard.press("Enter");
  const names = page.getByRole("dialog", { name: "Also known as" });
  await expect(names).toContainText(`Other names for ${of}. Conflict searches use them too.`);
  await names.getByRole("textbox", { name: "Another name" }).fill(name);
  await page.keyboard.press("Enter");
  await expect(names.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  await expectAccessible(page);
}

async function done(page: Page) {
  const names = page.getByRole("dialog", { name: "Also known as" });
  await names.getByRole("button", { name: "Done" }).click();
  await expect(names).toBeHidden();
  await expect(page.getByRole("button", { name: "Edit other names" })).toBeFocused();
}

/** What a record's page says beside "Also known as". The page before it stays in the document, hidden. */
const known = (page: Page) =>
  page.locator("dt:visible", { hasText: /^Also known as$/ }).locator("xpath=following-sibling::dd[1]");

test("a client and a contact say what else they go by, on their own pages", async ({ page }) => {
  await openClient(page);
  await alsoKnownAs(page, CLIENT, "Tidemark Refrigeration");
  await shot(page, "details-1-names");
  await done(page);
  await expect(known(page)).toHaveText("Tidemark Refrigeration");
  await alsoKnownAs(page, CLIENT, "TCS");
  await done(page);
  await expect(known(page)).toHaveText("Tidemark Refrigeration, TCS");
  await shot(page, "details-2-client");

  await page.getByRole("button", { name: "Add person" }).click();
  const sheet = page.getByRole("dialog", { name: "Add person" });
  await sheet.getByRole("textbox", { name: "First name" }).fill("Imogen");
  await sheet.getByRole("textbox", { name: "Last name" }).fill("Farrow");
  await sheet.getByRole("button", { name: "Create person" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("link", { name: "Imogen Farrow" }).first().click();
  await expect(page).toHaveURL(/\/clients\/people\//);
  await alsoKnownAs(page, "Imogen Farrow", "Imogen Delacroix");
  await done(page);
  await expect(known(page)).toHaveText("Imogen Delacroix");
  await expectAccessible(page);
  await shot(page, "details-3-contact");
});

test("a client's first matter takes the firm's next number, at the first try", async ({ page }) => {
  const latest = await addMatter(OTHER, "Haul road easement");
  await openClient(page);
  await page.getByRole("button", { name: "Add matter" }).click();
  const sheet = page.getByRole("dialog", { name: "Create matter" });
  const number = sheet.getByRole("textbox", { name: "Number" });
  await expect(number).toHaveValue(/^\d{4}-\d{4}$/);
  await expect(number).toHaveAccessibleDescription("Next in the firm's numbering. You can change it.");
  const offered = await number.inputValue();
  expect(offered > latest.number, `${offered} comes after ${latest.number}`).toBe(true);
  await expectAccessible(page);
  await shot(page, "details-4-number");
  await sheet.getByRole("textbox", { name: "Name" }).fill("Freezer plant lease");
  await sheet.getByRole("button", { name: "Create matter" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: offered })).toContainText("Freezer plant lease");
});
