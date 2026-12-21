import { expect, test, type Page } from "@playwright/test";
import { DOC_SCHEMA } from "@spector/core/docs";
import {
  ACQUISITION,
  AUTH_STATE,
  createTestDocument,
  deleteDocuments,
  documentIdByTitle,
  expectAccessible,
  expectHydrated,
  matterIdByNumber,
  SEEDED,
} from "./docs-support";

/*
 * The matter walls, on Docs. "Due diligence request list" is filed on the Ridgeway acquisition review (2026-0003),
 * a walled matter whose team is Dana and Sam: Priya, a paralegal at the same firm, can't find it in Docs, in ⌘K or
 * by its address, and a document behind a wall reads exactly as one that isn't there. Dana can.
 */

const WALLED = SEEDED.diligence.title;
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Search documents, clients and matters" });
const recents = (page: Page) => page.getByRole("region", { name: "Recent documents" });
const palette = (page: Page) => page.getByRole("combobox", { name: /^Search chats/ });
const row = (page: Page, title: string) =>
  page.locator("[data-doc]").filter({ has: page.getByRole("link", { name: title, exact: true }) });

async function openHome(page: Page, address = "/docs") {
  await page.goto(address);
  await expectHydrated(search(page));
}

/** ⌘K, and what the Documents group lists for these words. */
async function paletteDocuments(page: Page, q: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await palette(page).fill(q);
  return page.getByRole("option");
}

test.describe("Dana, on the team of the walled matter", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("finds the walled document in Docs, by search, in ⌘K, and opens it by its address", async ({
    page,
  }) => {
    await openHome(page);
    const filed = row(page, WALLED).locator("[data-col='filed']");
    await expect(recents(page).getByRole("link", { name: WALLED, exact: true })).toBeVisible();
    await expect(filed).toHaveText(SEEDED.diligence.filed);

    await search(page).fill("diligence");
    await expect(
      page
        .getByRole("region", { name: "Search results" })
        .getByRole("link", { name: WALLED, exact: true }),
    ).toBeVisible();
    // A word in its text finds it too.
    await search(page).fill("audited financial statements");
    await expect(
      page
        .getByRole("region", { name: "Search results" })
        .getByRole("link", { name: WALLED, exact: true }),
    ).toBeVisible();

    await openHome(page);
    const options = await paletteDocuments(page, "due diligence");
    const option = options.filter({ hasText: WALLED });
    await expect(option).toBeVisible();
    await expect(page.getByRole("listbox").getByText("Documents", { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");
    const id = await documentIdByTitle(WALLED);
    await expect(page).toHaveURL(`/docs/${id}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(WALLED);
    await expect(page.getByRole("textbox", { name: "Document text" })).toContainText(
      "Ridgeway Holdings LLC asks the target",
    );
  });

  test("a document Dana files on the walled matter is there for her, and gone from Priya's Docs", async ({
    page,
    browser,
  }) => {
    const title = "Walls spec: Ridgeway side letter";
    const id = await createTestDocument({ title, matterNumber: ACQUISITION.number });
    try {
      await openHome(page);
      await expect(row(page, title).locator("[data-col='filed']")).toHaveText(ACQUISITION.label);

      const priyas = await browser.newContext({ storageState: AUTH_STATE.priya });
      const priya = await priyas.newPage();
      await openHome(priya);
      await expect(recents(priya).getByRole("link", { name: title, exact: true })).toHaveCount(0);
      await priyas.close();
    } finally {
      await deleteDocuments([id]);
    }
  });
});

test.describe("Priya, off the walled matter's team", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("can't find the walled document in Docs, by title, by a word in it, or by its matter", async ({
    page,
  }) => {
    await openHome(page);
    // The firm's other documents are here: the wall hides only the walled matter's. Named one by one, not
    // counted, so a document another spec left behind doesn't fail this one.
    for (const seeded of [SEEDED.demand, SEEDED.memo, SEEDED.lease, SEEDED.engagement, SEEDED.hold])
      await expect(recents(page).getByRole("link", { name: seeded.title, exact: true })).toBeVisible();
    for (const walled of [WALLED, SEEDED.diligence.title])
      await expect(recents(page).getByRole("link", { name: walled, exact: true })).toHaveCount(0);
    await expectAccessible(page);

    for (const q of [
      "due diligence",
      "audited financial statements",
      ACQUISITION.number,
      "Ridgeway",
    ]) {
      await search(page).fill(q);
      await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(q);
      const results = page.getByRole("region", { name: "Search results" });
      await expect(results.getByRole("heading", { name: "No documents match" })).toBeVisible();
      await expect(results.getByRole("link", { name: WALLED, exact: true })).toHaveCount(0);
    }
  });

  test("can't find the walled document in ⌘K, and the palette finds the ones she can see", async ({
    page,
  }) => {
    await openHome(page);
    // A document she can read is found first: the palette's document search works for her.
    const options = await paletteDocuments(page, "demand letter");
    await expect(options.filter({ hasText: SEEDED.demand.title })).toBeVisible();
    await expect(page.getByRole("listbox").getByText("Documents", { exact: true })).toBeVisible();

    // The same search, for the walled one: it has run (the first answer is gone), and finds nothing.
    await palette(page).fill("due diligence");
    await expect(options.filter({ hasText: SEEDED.demand.title })).toHaveCount(0);
    await expect(page.getByRole("listbox").getByText("Documents", { exact: true })).toHaveCount(0);
    await expect(options.filter({ hasText: WALLED })).toHaveCount(0);
    await expect(page.getByText(WALLED)).toHaveCount(0);
  });

  test("opening the walled document's address says it isn't available, and names nothing", async ({
    page,
  }) => {
    const id = await documentIdByTitle(WALLED);
    // The same page, word for word, as an address with no document behind it.
    for (const address of [
      `/docs/${id}`,
      "/docs/00000000-0000-4000-8000-000000000000",
      "/docs/not-a-document",
    ]) {
      await page.goto(address);
      await expect(
        page.getByRole("heading", { level: 1, name: "This document isn't available" }),
      ).toBeVisible();
      await expect(
        page.getByText("You don't have access to this document, or it doesn't exist."),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to Docs" })).toHaveAttribute(
        "href",
        "/docs",
      );
      await expect(page).toHaveTitle("Document not available · Spector");
      const main = page.getByRole("main");
      await expect(main).not.toContainText("Due diligence");
      await expect(main).not.toContainText("Ridgeway");
      await expect(page.getByRole("textbox", { name: "Document text" })).toHaveCount(0);
    }
    await expectAccessible(page);
  });

  test("can't save to the walled document either, and its save answers as a missing document does", async ({
    page,
  }) => {
    const walled = await documentIdByTitle(WALLED);
    const save = (id: string) =>
      page.request.post(`/api/docs/${id}/save`, {
        data: {
          schema: DOC_SCHEMA,
          revision: 0,
          attempt: crypto.randomUUID(),
          content: { type: "doc", content: [{ type: "paragraph" }] },
        },
      });
    const missing = await save("00000000-0000-4000-8000-000000000000");
    const behindWall = await save(walled);
    expect(missing.status()).toBe(404);
    expect(behindWall.status()).toBe(404);
    expect(await behindWall.json()).toEqual(await missing.json());
  });

  test("Priya's view of the walled matter's record is the same as a matter that isn't there", async ({
    page,
  }) => {
    const matter = await matterIdByNumber(ACQUISITION.number);
    const reads = await page.request.get(`/api/docs/records/matter/${matter}`);
    const none = await page.request.get(
      "/api/docs/records/matter/00000000-0000-4000-8000-000000000000",
    );
    expect(await reads.json()).toEqual(await none.json());
  });
});
