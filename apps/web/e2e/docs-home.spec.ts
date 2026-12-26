import { expect, test, type Locator, type Page } from "@playwright/test";
import { fold, startOfDayBefore } from "@spector/core";
import {
  ACQUISITION,
  addMatter,
  AUTH_STATE,
  BELLHAVEN,
  clientIdByName,
  CONTRACT,
  createTestClient,
  createTestDocument,
  createTestDocuments,
  deleteClientsWithDocumentsNamed,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentFiling,
  documentRow,
  expectAccessible,
  expectHydrated,
  LEASE,
  RIDGEWAY,
  SEEDED,
  setDocumentOpened,
  shot,
  templateUsesAt,
  type TestDocContent,
} from "./docs-support";

/*
 * The Docs home, as Google Docs': a search field, "Start a new document" with Blank document, Draft
 * with AI and the most used templates, then Recent documents grouped by when Dana last opened them.
 * Every document a test changes is made for it (titles start "Home spec:"); the six seeded ones are only
 * read. Documents the tests create through the page are deleted by id, so nothing else is touched.
 */

const PREFIX = "Home spec:";
const TZ = "America/New_York";
const STARTERS = [
  "Mutual NDA",
  "Engagement letter",
  "Demand letter",
  "Motion to dismiss",
  "Lease amendment",
];
const STARTERS_BY_NAME = [...STARTERS].sort();
const GROUPS = ["Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Earlier"];
/** The time a row shows: the time today, the date before ("Dec 2", with the year in another year). */
const TODAY_TIME = /^\d{1,2}:\d{2}\s[AP]M$/;
const SHORT_DATE = /^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/;

const text = (...lines: string[]): TestDocContent => ({
  type: "doc",
  content: lines.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});

const strip = (page: Page) => page.getByRole("region", { name: "Start a new document" });
const recents = (page: Page) => page.getByRole("region", { name: "Recent documents" });
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Search documents, clients and matters" });
const toast = (page: Page) => page.getByRole("status", { name: "Notifications" });
const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
/** A document's row (a table row, or a card in the grid), found by its title. */
const row = (scope: Locator, title: string) =>
  scope
    .locator("[data-doc]")
    .filter({ has: scope.page().getByRole("link", { name: title, exact: true }) });
const titles = (scope: Locator) =>
  scope.locator("[data-doc] [data-col='title'] a").allTextContents();
/** Titles as the database sorts them: case and accents aside, each run of digits by its value. */
const titleKey = (t: string) =>
  fold(t).replace(/\d+/g, (d) => d.padStart(Math.max(12, d.length), "0"));
const byTitle = (a: string, b: string) =>
  titleKey(a) < titleKey(b) ? -1 : titleKey(a) > titleKey(b) ? 1 : 0;
/** The templates in the strip, in order: each tile's name. */
const stripTemplates = (page: Page) =>
  strip(page)
    .getByRole("button")
    .filter({ hasText: /(Spector|Firm)$/ });

async function openHome(page: Page, address = "/docs") {
  await page.goto(address);
  await expectHydrated(search(page));
}

/**
 * Down the open menu one item at a time, as a person does. The menu moves focus a moment after each
 * key (in a timeout), so keys sent back to back can both start from the same item.
 */
async function menuDown(page: Page, names: string[]) {
  for (const name of names) {
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menu").getByRole("menuitem", { name, exact: true })).toBeFocused();
  }
}

/** The id of the document the editor has open. */
async function openedId(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname.split("/").pop()!;
}

test.describe("the Docs home, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  const make = async (
    doc: Parameters<typeof createTestDocument>[0],
    openedAt: Date | null = new Date(),
  ) => {
    const id = await createTestDocument(doc);
    made.push(id);
    if (openedAt) await setDocumentOpened(id, "dana", openedAt);
    return id;
  };
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
    await deleteDocumentsTitledLike(`Copy of ${PREFIX}`);
  });

  test("Dana sees the strip, every recents group and the seeded documents", async ({ page }) => {
    // One document Dana opened in each group, so the groups don't depend on when the seed ran.
    const now = new Date();
    const noonBefore = (days: number) =>
      new Date(startOfDayBefore(now, days, TZ).getTime() + 12 * 3_600_000);
    const planted: [group: string, at: Date][] = [
      ["Today", new Date(now.getTime() - 60_000)],
      ["Yesterday", noonBefore(1)],
      ["Previous 7 days", noonBefore(4)],
      ["Previous 30 days", noonBefore(20)],
      ["Earlier", noonBefore(90)],
    ];
    for (const [group, at] of planted)
      await make({ title: `${PREFIX} ${group}`, matterNumber: CONTRACT.number }, at);
    // One in the trash: it is nowhere on the home.
    await make(
      { title: `${PREFIX} superseded`, matterNumber: CONTRACT.number, removed: true },
      null,
    );

    await openHome(page);
    await expect(page).toHaveTitle("Docs · Spector");
    await expect(page.getByRole("heading", { level: 1, name: "Docs" })).toBeVisible();

    // The strip: Blank document, Draft with AI, then the starters, each labeled where it's from.
    const tiles = strip(page);
    await expect(tiles.getByRole("button", { name: "Blank document" })).toBeVisible();
    await expect(tiles.getByRole("button", { name: "Draft with AI" })).toBeVisible();
    for (const name of STARTERS)
      await expect(tiles.getByRole("button", { name: new RegExp(`^${name}`) })).toContainText(
        "Spector",
      );
    await expect(tiles.getByRole("button", { name: "Template gallery" })).toBeVisible();

    // Groups by when Dana last opened each document, in the firm's time zone.
    const list = recents(page);
    await expect(list.getByRole("heading", { level: 3 })).toHaveText(GROUPS);
    for (const [group, at] of planted) {
      const section = list
        .locator("tbody")
        .filter({ has: page.getByRole("heading", { level: 3, name: group, exact: true }) });
      const mine = row(section, `${PREFIX} ${group}`);
      await expect(mine).toBeVisible();
      await expect(mine.locator("[data-col='filed']")).toHaveText(CONTRACT.label);
      await expect(mine.locator("[data-col='owner']")).toHaveText("me");
      await expect(mine.locator("[data-col='time'] time")).toHaveAttribute(
        "datetime",
        at.toISOString(),
      );
      await expect(mine.locator("[data-col='time']")).toHaveText(
        group === "Today" ? TODAY_TIME : SHORT_DATE,
      );
    }

    // The seeded documents: Dana's own and her colleagues', each filed where it belongs. Dana is on every team,
    // so the walled one is here too.
    for (const d of Object.values(SEEDED)) {
      const seeded = row(list, d.title);
      await expect(seeded.locator("[data-col='filed']")).toHaveText(d.filed);
      await expect(seeded.locator("[data-col='owner']")).toHaveText(
        d.owner === "Dana Okafor" ? "me" : d.owner,
      );
    }
    // The one in the trash isn't here.
    await expect(list.getByRole("link", { name: `${PREFIX} superseded` })).toHaveCount(0);
    await expectAccessible(page);

    // The strip folds away, and stays folded for Dana after a reload.
    await tiles.getByRole("button", { name: "Hide templates" }).click();
    await expect(tiles.getByRole("button", { name: /^Mutual NDA/ })).toHaveCount(0);
    await expect(tiles.getByRole("button", { name: "Show templates" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await page.reload();
    await expectHydrated(search(page));
    await expect(strip(page).getByRole("button", { name: /^Mutual NDA/ })).toHaveCount(0);
    await strip(page).getByRole("button", { name: "Show templates" }).click();
    await expect(strip(page).getByRole("button", { name: /^Mutual NDA/ })).toBeVisible();
  });

  test("filters, sort and layout live in the address and survive a reload", async ({ page }) => {
    await make({ title: `${PREFIX} beta`, matterNumber: LEASE.number });
    await make({ title: `${PREFIX} Alpha`, clientName: BELLHAVEN });
    const bellhaven = await clientIdByName(BELLHAVEN);
    await openHome(page);
    const list = recents(page);

    // Client: Bellhaven, picked by typing part of its name.
    await list.getByRole("button", { name: "Client", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Filter by client" });
    await picker.getByRole("combobox", { name: "Client" }).fill("bellhaven");
    await picker.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
    await expect.poll(() => param(page, "client")).toBe(bellhaven);
    await expect(list.getByRole("button", { name: `Client: ${BELLHAVEN}` })).toBeVisible();
    await expect(row(list, SEEDED.diligence.title)).toHaveCount(0);
    await expect(row(list, SEEDED.demand.title)).toBeVisible();
    await expect(row(list, `${PREFIX} Alpha`).locator("[data-col='filed']")).toHaveText(BELLHAVEN);
    for (const filed of await list.locator("[data-col='filed']").allTextContents())
      expect(filed).toMatch(/^(2026-000[12] · .+|Bellhaven Marine Supply Inc\.)$/);

    // Owned by me.
    await list.getByRole("button", { name: "Owned by anyone" }).click();
    await page.getByRole("menuitemradio", { name: "Owned by me", exact: true }).click();
    await expect.poll(() => param(page, "owner")).toBe("me");
    await expect(list.getByRole("button", { name: "Owned by me" })).toBeVisible();
    await expect(row(list, `${PREFIX} beta`)).toBeVisible();
    // Sam's memo is Bellhaven's too, and isn't Dana's.
    await expect(row(list, SEEDED.memo.title)).toHaveCount(0);
    for (const owner of await list.locator("[data-col='owner']").allTextContents())
      expect(owner).toBe("me");

    // Last opened by me says so over its times.
    await expect(list.getByRole("columnheader", { name: "Last opened by me" })).toBeVisible();

    // Title, A to Z, has no groups. Its times are when each was last modified, and it says so.
    await list.getByRole("button", { name: "Sort: Last opened by me" }).click();
    await page.getByRole("menuitemradio", { name: "Title" }).click();
    await expect.poll(() => param(page, "sort")).toBe("title");
    await expect(list.getByRole("heading", { level: 3 })).toHaveCount(0);
    await expect(list.getByRole("button", { name: "Sort: Title" })).toBeVisible();
    await expect(list.getByRole("columnheader", { name: "Last modified" })).toBeVisible();
    await expect(list.getByRole("columnheader", { name: "Last opened by me" })).toHaveCount(0);
    const sorted = await titles(list);
    expect(sorted.filter((t) => t.startsWith(PREFIX))).toEqual([
      `${PREFIX} Alpha`,
      `${PREFIX} beta`,
    ]);
    expect(sorted).toEqual([...sorted].sort(byTitle));

    // Grid: cards with a page of each document, each saying when it was modified.
    await list.getByRole("radio", { name: "Grid" }).click();
    await expect.poll(() => param(page, "layout")).toBe("grid");
    await expect(list.getByRole("table")).toHaveCount(0);
    await expect(
      list.getByRole("list", { name: "Documents" }).getByRole("listitem").first(),
    ).toBeVisible();
    expect(await titles(list)).toEqual(sorted);
    for (const when of await list.locator("[data-doc] [data-col='time']").allTextContents())
      expect(when).toMatch(/^Modified /);

    // A reload shows the same list.
    await page.reload();
    await expectHydrated(search(page));
    await expect(list.getByRole("button", { name: `Client: ${BELLHAVEN}` })).toBeVisible();
    await expect(list.getByRole("button", { name: "Owned by me" })).toBeVisible();
    await expect(list.getByRole("button", { name: "Sort: Title" })).toBeVisible();
    await expect(list.getByRole("radio", { name: "Grid" })).toHaveAttribute("aria-checked", "true");
    expect(await titles(list)).toEqual(sorted);
    await expectAccessible(page);

    // Clearing the client brings back the rest of the firm's documents.
    await list.getByRole("button", { name: `Client: ${BELLHAVEN}` }).click();
    await page
      .getByRole("dialog", { name: "Filter by client" })
      .getByRole("option", { name: "All clients" })
      .click();
    await expect.poll(() => param(page, "client")).toBeNull();
    await expect(list.getByRole("button", { name: "Client", exact: true })).toBeVisible();
  });

  test("search finds a document by a word in its body, with accents folded", async ({ page }) => {
    await make({
      title: `${PREFIX} closing memo`,
      clientName: BELLHAVEN,
      content: text("Closing checklist.", "Signed by José Álvarez on behalf of the buyer."),
    });
    await openHome(page);

    await search(page).fill("jose alvarez");
    await expect.poll(() => param(page, "q")).toBe("jose alvarez");
    const results = page.getByRole("region", { name: "Search results" });
    const found = row(results, `${PREFIX} closing memo`);
    await expect(found).toBeVisible();
    // One list with no groups, and the words around the match under the title.
    await expect(results.getByRole("heading", { level: 3 })).toHaveCount(0);
    await expect(found.locator("[data-col='title']")).toContainText(
      "Signed by José Álvarez on behalf of the buyer.",
    );
    await expect(results.locator("[data-doc]")).toHaveCount(1);
    // The strip makes way for the results.
    await expect(strip(page)).toHaveCount(0);
    await expectAccessible(page);

    // An accent typed into the search finds it too, from the address alone.
    await openHome(page, "/docs?q=%C3%81LVAREZ");
    await expect(
      row(page.getByRole("region", { name: "Search results" }), `${PREFIX} closing memo`),
    ).toBeVisible();
    await expect(search(page)).toHaveValue("ÁLVAREZ");

    // A matter's number finds what's filed on it.
    await search(page).fill(ACQUISITION.number);
    await expect.poll(() => param(page, "q")).toBe(ACQUISITION.number);
    await expect(row(results, SEEDED.diligence.title)).toBeVisible();

    // Words that are nowhere find nothing; Escape clears the search and the home comes back.
    await search(page).fill("zzqx nowhere");
    await expect(results.getByRole("heading", { name: "No documents match" })).toBeVisible();
    await search(page).press("Escape");
    await expect.poll(() => param(page, "q")).toBeNull();
    await expect(strip(page)).toBeVisible();
    await expect(recents(page).getByRole("heading", { level: 3 }).first()).toHaveText("Today");
  });

  test("Blank asks where to file it, then opens the new document", async ({ page }) => {
    await openHome(page);
    await strip(page).getByRole("button", { name: "Blank document" }).click();
    const dialog = page.getByRole("dialog", { name: "New document" });
    const client = dialog.getByRole("combobox", { name: "Client" });
    await expect(client).toBeFocused();
    await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
    await expectAccessible(page);

    await client.fill("bellhaven");
    await dialog.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
    const matter = dialog.getByRole("radiogroup", { name: "Matter" });
    await expect(matter.getByRole("radio", { name: "No matter" })).toBeChecked();
    await expect(matter.getByRole("radio")).toHaveText(["No matter", CONTRACT.label, LEASE.label]);
    await matter.getByRole("radio", { name: CONTRACT.label }).click();
    await dialog.getByRole("button", { name: "Create" }).click();

    const first = await openedId(page);
    made.push(first);
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText("Untitled document");
    await expect(page.getByRole("button", { name: CONTRACT.label })).toBeVisible();
    expect(await documentFiling(first)).toEqual({ client: BELLHAVEN, matter: CONTRACT.number });
    // What's remembered for next time is where, by id: no client's name is left on the device.
    const stored = await page.evaluate(() =>
      Object.entries(window.localStorage)
        .filter(([key]) => key.startsWith("spector:docs:last-filing:"))
        .map(([, value]) => JSON.parse(value) as unknown),
    );
    expect(stored).toEqual([
      { clientId: await clientIdByName(BELLHAVEN), matterId: expect.any(String) },
    ]);

    // The second time it starts from the last choice, and Enter creates.
    await openHome(page);
    await strip(page).getByRole("button", { name: "Blank document" }).click();
    await expect(client).toHaveValue(BELLHAVEN);
    await expect(matter.getByRole("radio", { name: CONTRACT.label })).toBeChecked();
    await expect(matter.getByRole("radio", { name: CONTRACT.label })).toBeFocused();
    await page.keyboard.press("Enter");
    const second = await openedId(page);
    made.push(second);
    expect(second).not.toBe(first);
    expect(await documentFiling(second)).toEqual({ client: BELLHAVEN, matter: CONTRACT.number });

    // A client with no matter is a choice too; the new document is filed on the client alone.
    await openHome(page);
    await strip(page).getByRole("button", { name: "Blank document" }).click();
    await matter.getByRole("radio", { name: "No matter" }).click();
    await dialog.getByRole("button", { name: "Create" }).click();
    const third = await openedId(page);
    made.push(third);
    await expect(page.getByRole("button", { name: BELLHAVEN, exact: true })).toBeVisible();
    expect(await documentFiling(third)).toEqual({ client: BELLHAVEN, matter: null });
  });

  test("a starter template opens a copy with the template's text, and moves up the firm's strip", async ({
    page,
    browser,
  }) => {
    const uses = await templateUsesAt("Mutual NDA");
    await openHome(page);
    // Nothing used yet: the starters by name.
    await expect(stripTemplates(page)).toHaveText(
      STARTERS_BY_NAME.map((name) => new RegExp(`^${name}`)),
    );
    await strip(page)
      .getByRole("button", { name: /^Mutual NDA/ })
      .click();
    const dialog = page.getByRole("dialog", { name: "New Mutual NDA" });
    await dialog.getByRole("combobox", { name: "Client" }).fill("Bellhaven");
    await dialog.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
    await dialog
      .getByRole("radiogroup", { name: "Matter" })
      .getByRole("radio", { name: LEASE.label })
      .click();
    await dialog.getByRole("button", { name: "Create" }).click();

    const id = await openedId(page);
    made.push(id);
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText("Mutual NDA");
    const body = page.getByRole("textbox", { name: "Document text" });
    await expect(body).toContainText('This Mutual Non-Disclosure Agreement (the "Agreement")');
    // Its merge fields filled from the client and matter; the other party is left for the writer, as a field.
    await expect(body).toContainText(BELLHAVEN);
    await expect(body).not.toContainText("[Client name]");
    await expect(body.locator('[data-merge-field="Counterparty.Name"]').first()).toHaveText("[Other party]");
    await expect(page.getByRole("button", { name: LEASE.label })).toBeVisible();
    // Its words are searchable from the start, filled in as the document's first save.
    const row0 = await documentRow(id);
    expect(row0.body_text).toContain("Mutual Non-Disclosure Agreement");
    expect(row0.body_text).toContain(BELLHAVEN);
    expect(row0.revision).toBe(1);
    expect(await templateUsesAt("Mutual NDA")).toBe(uses + 1);

    // The firm's most used comes first in its strip: Priya, at the same firm and on that matter's team, sees it first
    // too. (The count is of the documents each person can read: it never counts one behind a wall.)
    await openHome(page);
    await expect(stripTemplates(page).first()).toHaveText(/^Mutual NDA/);
    const colleague = await browser.newContext({ storageState: AUTH_STATE.priya });
    const priya = await colleague.newPage();
    await openHome(priya);
    await expect(stripTemplates(priya).first()).toHaveText(/^Mutual NDA/);
    await colleague.close();

    // The gallery lists every template, and starts one the same way.
    await strip(page).getByRole("button", { name: "Template gallery" }).click();
    const gallery = page.getByRole("dialog", { name: "Template gallery" });
    for (const name of STARTERS)
      await expect(gallery.getByRole("button", { name: new RegExp(`^${name}`) })).toBeVisible();
    await gallery.getByRole("button", { name: /^Lease amendment/ }).click();
    await expect(gallery).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "New Lease amendment" })).toBeVisible();
  });

  test("File it under lists a client's closed matters after its open ones, marked closed", async ({
    page,
  }) => {
    const client = `${PREFIX} Closing Client LLC`;
    try {
      await createTestClient(client);
      // Made in this order, so the closed one has the middle number: it still comes last.
      const first = await addMatter(client, `${PREFIX} first open`);
      const closed = await addMatter(client, `${PREFIX} just closed`, "closed");
      const last = await addMatter(client, `${PREFIX} second open`);
      await openHome(page);
      await strip(page).getByRole("button", { name: "Blank document" }).click();
      const dialog = page.getByRole("dialog", { name: "New document" });
      await dialog.getByRole("combobox", { name: "Client" }).fill("Closing Client");
      await dialog.getByRole("option", { name: new RegExp(`^${client}`) }).click();
      const matter = dialog.getByRole("radiogroup", { name: "Matter" });
      await expect(matter.getByRole("radio")).toHaveText([
        "No matter",
        `${first.number} · ${PREFIX} first open`,
        `${last.number} · ${PREFIX} second open`,
        `${closed.number} · ${PREFIX} just closed (closed)`,
      ]);
      // A closing letter goes on the matter that just closed.
      await matter.getByRole("radio", { name: new RegExp(`^${closed.number}`) }).click();
      await dialog.getByRole("button", { name: "Create" }).click();
      const id = await openedId(page);
      expect(await documentFiling(id)).toEqual({ client, matter: closed.number });
    } finally {
      await deleteClientsWithDocumentsNamed(client);
    }
  });

  test("sorted by title, the first 100 are the first 100 by title, numbers by their value", async ({
    page,
  }) => {
    // 103 exhibits: by the database's own collation "Exhibit 98" and "99" would come last.
    const numbers = [2, 3, ...Array.from({ length: 101 }, (_, i) => i + 10)];
    made.push(...(await createTestDocuments(numbers.map((n) => `${PREFIX} Exhibit ${n}`))));
    await openHome(page, `/docs?q=${encodeURIComponent(`${PREFIX} Exhibit`)}&sort=title`);
    const results = page.getByRole("region", { name: "Search results" });
    await expect(results.locator("[data-doc]")).toHaveCount(100);
    const expected = numbers.slice(0, 100).map((n) => `${PREFIX} Exhibit ${n}`);
    expect(await titles(results)).toEqual(expected);
    await expect(results).toContainText(
      "Showing the first 100 by title. Search or filter to find the rest.",
    );
  });

  test("rename, make a copy and move from the row menu, by keyboard", async ({ page }) => {
    const id = await make({ title: `${PREFIX} menu`, matterNumber: CONTRACT.number });
    await openHome(page);
    const list = recents(page);
    const menu = page.getByRole("menu");

    // Shift+F10 opens the row's menu.
    const link = list.getByRole("link", { name: `${PREFIX} menu`, exact: true });
    await expectHydrated(link);
    await link.focus();
    await page.keyboard.press("Shift+F10");
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Rename",
      "Move",
      "Star",
      "Open in new tab",
      "Make a copy",
      "Remove",
    ]);
    await expect(menu.getByRole("menuitem", { name: "Open in new tab" })).toHaveAttribute(
      "href",
      `/docs/${id}`,
    );
    await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Enter");

    const rename = page.getByRole("dialog", { name: "Rename document" });
    const field = rename.getByRole("textbox", { name: "Title" });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(`${PREFIX} menu`);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(`${PREFIX} renamed`);
    await page.keyboard.press("Enter");
    await expect(rename).toHaveCount(0);
    await expect(toast(page)).toContainText("Document renamed");
    const renamed = list.getByRole("link", { name: `${PREFIX} renamed`, exact: true });
    await expect(renamed).toBeFocused();
    expect((await documentRow(id)).title).toBe(`${PREFIX} renamed`);

    // The context-menu key opens it too: Make a copy.
    await page.keyboard.press("ContextMenu");
    await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await menuDown(page, ["Move", "Star", "Open in new tab", "Make a copy"]);
    await page.keyboard.press("Enter");
    await expect(toast(page)).toContainText("Copy made");
    await expect(
      list.getByRole("link", { name: `Copy of ${PREFIX} renamed`, exact: true }),
    ).toBeVisible();
    await expect(renamed).toBeFocused();

    // Move to another of Bellhaven's matters: the dialog starts where the document is.
    await page.keyboard.press("Shift+F10");
    await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await menuDown(page, ["Move"]);
    await page.keyboard.press("Enter");
    const move = page.getByRole("dialog", { name: "Move document" });
    await expect(move.getByRole("combobox", { name: "Client" })).toHaveValue(BELLHAVEN);
    const matters = move.getByRole("radiogroup", { name: "Matter" });
    await expect(matters.getByRole("radio", { name: CONTRACT.label })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("ArrowDown");
    await expect(matters.getByRole("radio", { name: LEASE.label })).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(move).toHaveCount(0);
    await expect(toast(page)).toContainText(`Moved to ${LEASE.label}`);
    await expect(row(list, `${PREFIX} renamed`).locator("[data-col='filed']")).toHaveText(
      LEASE.label,
    );
    expect(await documentFiling(id)).toEqual({ client: BELLHAVEN, matter: LEASE.number });

    // Then to Ridgeway's matter: another client, so the filing column names Ridgeway's matter.
    await expect(renamed).toBeFocused();
    await page.keyboard.press("Shift+F10");
    await expect(menu.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await menuDown(page, ["Move"]);
    await page.keyboard.press("Enter");
    await expect(matters.getByRole("radio", { name: LEASE.label })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    const client = move.getByRole("combobox", { name: "Client" });
    await expect(client).toBeFocused();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Ridgeway");
    await expect(move.getByRole("option", { name: /^Ridgeway Holdings LLC/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Enter");
    await expect(matters.getByRole("radio", { name: "No matter" })).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(matters.getByRole("radio", { name: "No matter" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(matters.getByRole("radio", { name: ACQUISITION.label })).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(toast(page)).toContainText(`Moved to ${ACQUISITION.label}`);
    await expect(row(list, `${PREFIX} renamed`).locator("[data-col='filed']")).toHaveText(
      ACQUISITION.label,
    );
    expect(await documentFiling(id)).toEqual({ client: RIDGEWAY, matter: ACQUISITION.number });
  });

  test("Starred lists the documents Dana starred, and a star goes on and off from the row's menu", async ({
    page,
  }) => {
    const first = await make({ title: `${PREFIX} starred one`, matterNumber: CONTRACT.number });
    await make({ title: `${PREFIX} starred two`, clientName: BELLHAVEN });
    await make({ title: `${PREFIX} not starred`, matterNumber: CONTRACT.number });
    await openHome(page);
    const list = recents(page);
    const starred = page.getByRole("region", { name: "Starred documents" });
    const only = page.getByRole("button", { name: "Starred", exact: true });
    const mark = (scope: Locator, title: string) =>
      row(scope, `${PREFIX} ${title}`).getByText("Starred", { exact: true });

    // Nothing starred yet: it says how a document gets there.
    await expect(only).toHaveAttribute("aria-pressed", "false");
    await only.click();
    await expect.poll(() => param(page, "starred")).toBe("1");
    await expect(starred.getByRole("heading", { name: "No starred documents" })).toBeVisible();
    await expectAccessible(page);
    await starred.getByRole("button", { name: "Show all documents" }).click();
    await expect.poll(() => param(page, "starred")).toBeNull();

    // By keyboard, then by pointer; the row says so at once and keeps the keyboard.
    const link = list.getByRole("link", { name: `${PREFIX} starred one`, exact: true });
    await link.focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await menuDown(page, ["Move", "Star"]);
    await page.keyboard.press("Enter");
    await expect(mark(list, "starred one")).toHaveCount(1);
    await expect(link).toBeFocused();
    await list.getByRole("button", { name: `Actions for ${PREFIX} starred two` }).click();
    await page.getByRole("menuitem", { name: "Star", exact: true }).click();
    await expect(mark(list, "starred two")).toHaveCount(1);
    await expect(mark(list, "not starred")).toHaveCount(0);

    // Starred: those two and nothing else, also after a reload and in the grid.
    await only.click();
    await expect(starred).toBeVisible();
    await expect.poll(() => titles(starred)).toHaveLength(2);
    expect((await titles(starred)).sort()).toEqual([
      `${PREFIX} starred one`,
      `${PREFIX} starred two`,
    ]);
    await page.reload();
    await expectHydrated(only);
    await expect(only).toHaveAttribute("aria-pressed", "true");
    expect(await titles(starred)).toHaveLength(2);
    await expectAccessible(page);
    await shot(page, "acceptance-1-starred");
    await starred.getByRole("radio", { name: "Grid" }).click();
    await expect(starred.getByRole("table")).toHaveCount(0);
    await expect(mark(starred, "starred one")).toHaveCount(1);
    // The list is drawn faintly until it's the one asked for.
    await expect(starred.locator("[aria-busy]")).toHaveCount(0);
    await expect(starred.getByText(BELLHAVEN).first().locator("xpath=ancestor::*[contains(@class, 'transition-opacity')]").first()).toHaveCSS("opacity", "1");
    await expectAccessible(page);
    await starred.getByRole("radio", { name: "List" }).click();
    await expect(starred.getByRole("table")).toBeVisible();

    // Taking a star off takes the document out of the list; Undo puts it back.
    await starred.getByRole("button", { name: `Actions for ${PREFIX} starred one` }).click();
    await page.getByRole("menuitem", { name: "Unstar", exact: true }).click();
    await expect(row(starred, `${PREFIX} starred one`)).toHaveCount(0);
    await expect(toast(page)).toContainText("Star removed");
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(toast(page)).toContainText("Star put back");
    await expect(row(starred, `${PREFIX} starred one`)).toHaveCount(1);

    // The star beside an open document's title is the same one.
    await starred.getByRole("link", { name: `${PREFIX} starred one`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/docs/${first}`));
    const star = page.getByRole("button", { name: "Star", exact: true });
    await expectHydrated(star);
    await expect(star).toHaveAttribute("aria-pressed", "true");
  });

  test("remove with Undo, then remove and restore from the trash", async ({ page }) => {
    const id = await make({ title: `${PREFIX} remove`, matterNumber: CONTRACT.number });
    // A colleague's document in the trash, to read who removed it.
    await make(
      {
        title: `${PREFIX} superseded draft`,
        matterNumber: CONTRACT.number,
        owner: "sam",
        removed: true,
      },
      null,
    );
    await openHome(page);
    const list = recents(page);
    const link = list.getByRole("link", { name: `${PREFIX} remove`, exact: true });

    // Remove, then Undo in the toast.
    await expectHydrated(link);
    await list.getByRole("button", { name: `Actions for ${PREFIX} remove` }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await expect(toast(page)).toContainText("Document removed");
    await expect(link).toHaveCount(0);
    await expect.poll(async () => (await documentRow(id)).deleted_at).not.toBeNull();
    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(toast(page)).toContainText("Document restored");
    await expect(link).toBeVisible();
    await expect.poll(async () => (await documentRow(id)).deleted_at).toBeNull();

    // Remove again, by keyboard; the keyboard moves on to the next row.
    await link.focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await menuDown(page, ["Move", "Star", "Open in new tab", "Make a copy", "Remove"]);
    await page.keyboard.press("Enter");
    await expect(link).toHaveCount(0);
    await expect(list.locator("[data-doc] [data-col='title'] a:focus")).toHaveCount(1);
    await expect.poll(async () => (await documentRow(id)).deleted_at).not.toBeNull();

    // The trash: who removed each document, and when it goes for good.
    await page.getByRole("link", { name: "Trash" }).click();
    await expect(page).toHaveURL(/\/docs\/trash$/);
    await expect(page.getByRole("heading", { level: 1, name: "Trash" })).toBeVisible();
    const trash = page.getByRole("table", { name: "Trash" });
    const removed = trash
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: `${PREFIX} remove`, exact: true }) });
    await expect(removed.locator("[data-col='filed']")).toHaveText(CONTRACT.label);
    await expect(removed.locator("[data-col='removed-by']")).toHaveText("Dana Okafor");
    await expect(removed.locator("[data-col='purge']")).toHaveText(SHORT_DATE);
    // The colleague's is there too, with her name on it.
    await expect(
      trash
        .getByRole("row")
        .filter({ hasText: `${PREFIX} superseded draft` })
        .locator("[data-col='removed-by']"),
    ).toHaveText("Sam Reyes");
    await expectAccessible(page);

    await expectHydrated(removed.getByRole("button", { name: `Restore ${PREFIX} remove` }));
    await removed.getByRole("button", { name: `Restore ${PREFIX} remove` }).click();
    await expect(toast(page)).toContainText("Document restored");
    await expect(removed).toHaveCount(0);
    await expect.poll(async () => (await documentRow(id)).deleted_at).toBeNull();

    await page.getByRole("link", { name: "Docs", exact: true }).first().click();
    await expect(
      recents(page).getByRole("link", { name: `${PREFIX} remove`, exact: true }),
    ).toBeVisible();
  });

  test("Draft with AI says it's coming and offers Blank", async ({ page }) => {
    await openHome(page);
    await strip(page).getByRole("button", { name: "Draft with AI" }).click();
    const dialog = page.getByRole("dialog", { name: "Draft with AI" });
    await expect(dialog).toContainText("arrives soon");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Blank document" }).click();
    await expect(dialog).toHaveCount(0);
    const next = page.getByRole("dialog", { name: "New document" });
    await expect(next.getByRole("combobox", { name: "Client" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(next).toHaveCount(0);
  });

  test("axe finds no violations on the home, the gallery and the trash", async ({ page }) => {
    await openHome(page);
    await expect(recents(page).getByRole("heading", { level: 3 }).first()).toBeVisible();
    await expectAccessible(page);

    await strip(page).getByRole("button", { name: "Template gallery" }).click();
    await expect(
      page
        .getByRole("dialog", { name: "Template gallery" })
        .getByRole("button", { name: /^Mutual NDA/ }),
    ).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press("Escape");

    await openHome(page, "/docs?layout=grid");
    await expect(
      recents(page).getByRole("list").first().locator("[data-doc]").first(),
    ).toBeVisible();
    await expectAccessible(page);

    await make(
      { title: `${PREFIX} axe in the trash`, matterNumber: CONTRACT.number, removed: true },
      null,
    );
    await page.goto("/docs/trash");
    await expect(page.getByRole("table", { name: "Trash" })).toBeVisible();
    await expectAccessible(page);
  });
});
