import { expect, test, type Locator, type Page } from "@playwright/test";
import { addMatter, AUTH_STATE, createTestClient, deleteClientsWithDocumentsNamed, expectAccessible, expectHydrated } from "./docs-support";

/*
 * A conflict search reads other names, on local mode's seeded firm. Dana notes that a carrier on the other side of one
 * matter also goes by another name. A search for that name finds the carrier, on a second matter and as a new client is
 * typed, and says why it's there. A name added after a matter's search asks for another. Which names are read, and what
 * stays behind a wall, is proven in packages/db/test/other-names.test.ts.
 */

test.setTimeout(180_000);
test.use({ storageState: AUTH_STATE.dana });

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const CLIENT = `Brackenfold Quay ${Date.now()}`;
const CARRIER = "Thornquill Freight LLC";
const ALSO = "Wexcombe Haulage";

test.afterAll(() => deleteClientsWithDocumentsNamed(CLIENT));

const card = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });

async function openMatter(page: Page, id: string) {
  await page.goto(`/matters/${id}`);
  await expectHydrated(page.getByRole("button", { name: "Actions", exact: true }));
}

/** Adds an organization to the matter being looked at, on the other side. */
async function addOpponent(page: Page, name: string) {
  await card(page, "Parties").getByRole("button", { name: "Add party" }).click();
  const sheet = page.getByRole("dialog", { name: "Add party" });
  await sheet.getByRole("searchbox", { name: "Who" }).fill(name);
  await sheet.getByRole("radio", { name: new RegExp(`${name}.*new organization`) }).click();
  await sheet.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Adverse party", exact: true }).click();
  await sheet.getByRole("button", { name: "Add party" }).click();
  await expect(sheet).toBeHidden();
}

/** Notes another name of a party, from its menu. */
async function alsoKnownAs(page: Page, party: string, name: string) {
  await card(page, "Parties").getByRole("button", { name: `Actions for ${party}, Adverse party` }).click();
  await page.getByRole("menuitem", { name: "Also known as…" }).click();
  const names = page.getByRole("dialog", { name: "Also known as" });
  await expect(names).toContainText(`Other names for ${party}. Conflict searches use them too.`);
  await names.getByRole("textbox", { name: "Another name" }).fill(name);
  await names.getByRole("button", { name: "Add" }).click();
  await expect(names.getByRole("listitem")).toHaveText([name]);
  await names.getByRole("button", { name: "Done" }).click();
  await expect(names).toBeHidden();
}

const hit = (scope: Locator) => scope.getByRole("listitem").filter({ hasText: CARRIER });

test("somebody the firm knows by another name is found by it, and the search says why", async ({ page }) => {
  await createTestClient(CLIENT);
  // The second is in intake, never searched yet.
  const [berth, haul] = [await addMatter(CLIENT, "Berth lease", "open"), await addMatter(CLIENT, "Haulage dispute")];
  await openMatter(page, berth.id);
  await addOpponent(page, CARRIER);
  await alsoKnownAs(page, CARRIER, ALSO);
  await expect(card(page, "Parties")).toContainText(`Also known as ${ALSO}`);

  // On another matter, a party by that name: the search finds the carrier, and says which name it was.
  await openMatter(page, haul.id);
  const conflicts = card(page, "Conflicts");
  await conflicts.getByRole("button", { name: "Run conflict search" }).click();
  await expect(conflicts.getByText("In review", { exact: true })).toBeVisible();
  await expect(hit(conflicts)).toHaveCount(0);
  await addOpponent(page, ALSO);
  await expect(conflicts.getByText("Parties or their names changed after the last search. Search again before clearing.")).toBeVisible();
  await conflicts.getByRole("button", { name: "Search again" }).click();
  await expect(hit(conflicts)).toContainText(`Also known as ${ALSO}`);
  await expect(hit(conflicts)).toContainText(`Adverse party on Berth lease (${berth.number})`);
  await expect(conflicts.getByText(/Parties or their names changed/)).toHaveCount(0);

  // Another name since: that search didn't look for it.
  await alsoKnownAs(page, ALSO, "Wexcombe Lines");
  await expect(conflicts.getByText("Parties or their names changed after the last search. Search again before clearing.")).toBeVisible();
  await expectAccessible(page);
  await hit(conflicts).scrollIntoViewIfNeeded();
  await shot(page, "names-1-matter");

  // And as a new client's name is typed.
  await page.goto("/clients");
  const create = page.getByRole("button", { name: "Create client" }).first();
  await expectHydrated(create);
  await create.click();
  const sheet = page.getByRole("dialog", { name: "Create client" });
  await sheet.getByRole("textbox", { name: "Name", exact: true }).fill(ALSO);
  await expect(hit(sheet)).toContainText(`Also known as ${ALSO}`);
  await expectAccessible(page);
  await shot(page, "names-2-new-client");
});
