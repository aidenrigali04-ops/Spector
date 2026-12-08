import { expect, test, type Page } from "@playwright/test";
import {
  ACQUISITION,
  AUTH_STATE,
  BELLHAVEN,
  clientIdByName,
  CONTRACT,
  createTestClient,
  createTestDocument,
  deleteClientsWithDocumentsNamed,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentFiling,
  documentIdByTitle,
  expectAccessible,
  expectHydrated,
  matterIdByNumber,
  SEEDED,
} from "./docs-support";

/*
 * Documents on a client's and a matter's record, and in ⌘K. Seeded: Bellhaven's five documents (its contract
 * dispute has "Demand letter to Coastline Freight", "Research memo: notice and cure" and "Litigation hold
 * notice"), and "Due diligence request list" on the Ridgeway acquisition review (2026-0003). Documents the tests
 * make start "Records spec:"; ones made through the page are deleted by id.
 */

const PREFIX = "Records spec:";
const card = (page: Page) => page.getByRole("region", { name: /^Documents/ });
const actions = (page: Page) => page.getByRole("button", { name: "Actions", exact: true });
const palette = (page: Page) => page.getByRole("combobox", { name: /^Search chats/ });
const homeSearch = (page: Page) =>
  page.getByRole("searchbox", { name: "Search documents, clients and matters" });

test.describe("documents on records and in ⌘K, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("Bellhaven's record lists its documents, and New document from the contract dispute opens a document filed there", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await createTestDocument({ title: `${PREFIX} gone`, clientName: BELLHAVEN, removed: true });
    await createTestDocument({ title: `${PREFIX} today`, clientName: BELLHAVEN });
    await page.goto(`/clients/${await clientIdByName(BELLHAVEN)}`);
    await expectHydrated(actions(page));
    const docs = card(page);
    const demand = docs.getByRole("link", { name: SEEDED.demand.title });
    await expect(demand).toBeVisible();
    await expect(demand).toHaveAttribute(
      "href",
      `/docs/${await documentIdByTitle(SEEDED.demand.title)}`,
    );
    await expect(docs.getByText("Dana Okafor").first()).toBeVisible();
    // Today's documents show a time; the removed one is neither listed nor counted.
    await expect(docs.getByRole("link", { name: `${PREFIX} today` })).toBeVisible();
    await expect(docs.getByText(/^\d{1,2}:\d{2}\s[AP]M$/).first()).toBeVisible();
    await expect(docs.getByRole("link", { name: `${PREFIX} gone` })).toHaveCount(0);
    expect(await docs.locator("li").count()).toBeLessThanOrEqual(5);
    // Ridgeway's document isn't Bellhaven's.
    await expect(docs.getByRole("link", { name: SEEDED.diligence.title })).toHaveCount(0);
    await expectAccessible(page);

    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    await expectHydrated(actions(page));
    await expect(card(page).getByRole("link", { name: SEEDED.demand.title })).toBeVisible();
    await card(page).getByRole("button", { name: "New document" }).click();
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").pop()!;
    made.push(id);
    expect(await documentFiling(id)).toEqual({ client: BELLHAVEN, matter: CONTRACT.number });
  });

  test("a deleted client's record can't start a document there", async ({ page }) => {
    const name = `${PREFIX} Deleted Client LLC`;
    try {
      const client = await createTestClient(name, true);
      await page.setViewportSize({ width: 1500, height: 900 });
      await page.goto(`/clients/${client}`);
      await expect(card(page)).toBeVisible();
      await expect(card(page).getByText("No documents yet.")).toBeVisible();
      await expect(card(page).getByRole("button", { name: "New document" })).toBeDisabled();
    } finally {
      await deleteClientsWithDocumentsNamed(name);
    }
  });

  test("the client record reads its documents once", async ({ page }) => {
    const bellhaven = await clientIdByName(BELLHAVEN);
    const reads: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === `/api/docs/records/client/${bellhaven}`)
        reads.push(request.url());
    });
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto(`/clients/${bellhaven}`);
    await expectHydrated(actions(page));
    await expect(card(page).getByRole("link", { name: SEEDED.demand.title })).toBeVisible();
    expect(reads).toHaveLength(1);
  });

  test("See all opens the home filtered to the matter", async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    const matter = await matterIdByNumber(ACQUISITION.number);
    await page.goto(`/matters/${matter}`);
    await expectHydrated(actions(page));
    await expect(card(page).getByRole("link", { name: SEEDED.diligence.title })).toBeVisible();
    await expectAccessible(page);
    await card(page).getByRole("link", { name: "See all" }).click();
    await expect(page).toHaveURL(`/docs?matter=${matter}`);
  });

  test('⌘K finds "Research memo: notice and cure" by title and by a word in its text, and Enter opens it', async ({
    page,
  }) => {
    const id = await documentIdByTitle(SEEDED.memo.title);
    for (const q of ["notice and cure", "written notice"]) {
      await page.goto("/docs");
      await expectHydrated(homeSearch(page));
      await page.keyboard.press("ControlOrMeta+k");
      await palette(page).fill(q);
      const option = page.getByRole("option", { name: new RegExp(SEEDED.memo.title) });
      await expect(option).toBeVisible();
      await expect(page.getByRole("listbox").getByText("Documents", { exact: true })).toBeVisible();
      await expect(option).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(`/docs/${id}`);
    }
  });
});
