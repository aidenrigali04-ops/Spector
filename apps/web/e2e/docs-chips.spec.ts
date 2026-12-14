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
  documentContent,
  documentIdByTitle,
  documentRow,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  matterIdByNumber,
  memberId,
  SEEDED,
  type TestDocContent,
} from "./docs-support";

/*
 * Smart chips (Task 12), as Google Docs has them: @ in the text opens a menu of the firm's people,
 * clients, matters and documents the person can see, then Today, Tomorrow and Date…; the arrows, Enter
 * and Tab work it, and the pick is a chip that saves and reloads with the document. A matter or client
 * chip opens the record in the preview, a document chip the document's preview with Open document, and
 * a date chip its date picker. A chip whose record the reader can't open (deleted, or behind a wall)
 * shows its label and says the same thing in every case. Every document a test changes is made for it.
 */

const PREFIX = "Chips spec:";
const GONE_CLIENT = "Chips spec Gone Co";

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
const menu = (page: Page) => page.getByRole("listbox", { name: "Smart chips" });
/** The menu's option for a record or date: its name, then the line about it. */
const option = (page: Page, name: string) =>
  menu(page).getByRole("option", {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  });
const chips = (page: Page) => body(page).locator('[data-type="mention"]');
const preview = (page: Page) => page.getByRole("complementary", { name: "Preview" });

const paragraph = (...content: TestDocContent[]): TestDocContent => ({
  type: "doc",
  content: [{ type: "paragraph", content }],
});
const text = (value: string): TestDocContent => ({ type: "text", text: value });
const chip = (kind: string, id: string, label: string): TestDocContent => ({
  type: "mention",
  attrs: { kind, id, label, date: null },
});

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await expectLeaseSettled(page);
}

/** The caret at the end of the first paragraph: a click at its far right, past any chip. */
async function caretAtEnd(page: Page) {
  const line = body(page).locator("p").first();
  const box = (await line.boundingBox())!;
  await line.click({ position: { x: box.width - 2, y: box.height / 2 } });
  await page.keyboard.press("End");
}

/** Today and tomorrow as the browser's own calendar has them, as date chips name them. */
const days = (page: Page) =>
  page.evaluate(() => {
    const label = (d: Date) =>
      new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(
        d,
      );
    const day = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
    return {
      today: label(now),
      tomorrow: label(next),
      todayDate: day(now),
      tomorrowDate: day(next),
    };
  });

/** The chips in stored content, in order. */
const mentions = (node: TestDocContent): TestDocContent[] =>
  node.type === "mention" ? [node] : (node.content ?? []).flatMap(mentions);

test.describe("Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  const make = async (doc: Parameters<typeof createTestDocument>[0]) => {
    const id = await createTestDocument(doc);
    made.push(id);
    return id;
  };
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("puts in each kind of chip from the keyboard, and they're there after a reload", async ({
    page,
  }) => {
    const id = await make({
      title: `${PREFIX} every kind`,
      matterNumber: CONTRACT.number,
      content: paragraph(text("Parties:")),
    });
    await openDocument(page, id);
    await caretAtEnd(page);
    const { today, tomorrow, todayDate, tomorrowDate } = await days(page);

    // @ alone offers everyone, the latest records and the dates; it names itself and passes axe.
    await page.keyboard.type(" @");
    await expect(option(page, "Dana Okafor")).toHaveAttribute("aria-selected", "true");
    await expect(menu(page).getByRole("group", { name: "Dates" })).toBeVisible();
    await expect(body(page)).toHaveAttribute("aria-autocomplete", "list");
    await expectAccessible(page);
    // Escape closes it and leaves the @ as typed.
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(body(page)).not.toHaveAttribute("aria-activedescendant");
    await page.keyboard.press("Backspace");

    // A colleague, by Enter.
    await page.keyboard.type("@sam");
    await expect(option(page, "Sam Reyes")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(menu(page)).toHaveCount(0);
    await expect(chips(page)).toHaveText(["Sam Reyes"]);

    // A client, a matter (found by its client's name) and a document.
    await page.keyboard.type("for @bellh");
    await expect(option(page, BELLHAVEN)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await page.keyboard.type("on @contract dis");
    await expect(option(page, CONTRACT.name)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await page.keyboard.type("in @research memo");
    await expect(option(page, SEEDED.memo.title)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");

    // Tomorrow, by the arrows (up from the top goes round to the bottom) and Tab.
    await page.keyboard.type("due @");
    await expect(option(page, "Dana Okafor")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(option(page, "Date…")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(option(page, "Tomorrow")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Tab");

    // Today, filtered by what's typed.
    await page.keyboard.type("or @tod");
    await expect(option(page, "Today")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");

    // Date… puts today in and opens its date picker; Enter changes it.
    await page.keyboard.type("or @date");
    await expect(option(page, "Date…")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    const picker = page.getByRole("dialog", { name: "Change date" });
    const field = picker.getByLabel("Date", { exact: true });
    await expect(field).toBeFocused();
    await field.fill("2026-12-25");
    await page.keyboard.press("Enter");
    await expect(picker).toHaveCount(0);
    await expect(body(page)).toBeFocused();

    const all = [
      "Sam Reyes",
      BELLHAVEN,
      CONTRACT.name,
      SEEDED.memo.title,
      tomorrow,
      today,
      "Dec 25, 2026",
    ];
    await expect(chips(page)).toHaveText(all);
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe(
      `Parties: Sam Reyes for ${BELLHAVEN} on ${CONTRACT.name} in ${SEEDED.memo.title} due ${tomorrow} or ${today} or Dec 25, 2026 `,
    );

    await page.reload();
    await expect(chips(page)).toHaveText(all);
    const saved = mentions((await documentContent(id)) as TestDocContent);
    const record = (kind: string, id: string, label: string) => ({ kind, id, label, date: null });
    const date = (label: string, day: string) => ({ kind: "date", id: null, label, date: day });
    expect(saved.map((n) => n.attrs)).toEqual([
      record("person", await memberId("sam"), "Sam Reyes"),
      record("client", await clientIdByName(BELLHAVEN), BELLHAVEN),
      record("matter", await matterIdByNumber(CONTRACT.number), CONTRACT.name),
      record("document", await documentIdByTitle(SEEDED.memo.title), SEEDED.memo.title),
      date(tomorrow, tomorrowDate),
      date(today, todayDate),
      date("Dec 25, 2026", "2026-12-25"),
    ]);
  });

  test("a matter chip opens the matter in the preview, by a click and by Enter", async ({
    page,
  }) => {
    const matter = await matterIdByNumber(CONTRACT.number);
    const id = await make({
      title: `${PREFIX} matter`,
      matterNumber: CONTRACT.number,
      content: paragraph(text("See "), chip("matter", matter, CONTRACT.name), text(" now.")),
    });
    await openDocument(page, id);

    // Its right half: the caret goes after it.
    const box = (await chips(page).boundingBox())!;
    await chips(page).click({ position: { x: box.width - 6, y: box.height / 2 } });
    await expect(preview(page).getByRole("tab", { name: CONTRACT.name })).toBeVisible();
    await expect(
      preview(page).getByRole("tabpanel").getByRole("heading", { name: CONTRACT.name }),
    ).toBeVisible();
    // The click left the caret beside the chip, on the side clicked: typing goes on after it.
    await page.keyboard.type("!");
    await expect(body(page)).toHaveText(`See ${CONTRACT.name}! now.`);
    await expect(chips(page)).toHaveCount(1);
    await preview(page).getByRole("button", { name: "Close preview" }).click();
    await expect(preview(page)).toHaveCount(0);

    // From the keyboard: an arrow onto the chip selects it, and Enter opens it without a new line.
    await caretAtEnd(page);
    for (let i = 0; i < "! now.".length + 1; i++) await page.keyboard.press("ArrowLeft");
    await expect(chips(page)).toHaveClass(/ProseMirror-selectednode/);
    await page.keyboard.press("Enter");
    await expect(preview(page).getByRole("tab", { name: CONTRACT.name })).toBeVisible();
    await expect(body(page).locator("p")).toHaveCount(1);
  });

  test("a document chip's preview shows the document, and Open document opens it", async ({
    page,
  }) => {
    const memo = await documentIdByTitle(SEEDED.memo.title);
    const id = await make({
      title: `${PREFIX} document`,
      matterNumber: CONTRACT.number,
      content: paragraph(text("Read "), chip("document", memo, SEEDED.memo.title)),
    });
    await openDocument(page, id);

    await chips(page).click();
    const panel = preview(page).getByRole("tabpanel");
    await expect(preview(page).getByRole("tab", { name: SEEDED.memo.title })).toBeVisible();
    await expect(panel.getByRole("heading", { name: SEEDED.memo.title })).toBeVisible();
    await expect(panel.getByRole("button", { name: SEEDED.memo.filed })).toBeVisible();
    await expect(panel.getByText(SEEDED.memo.owner)).toBeVisible();
    await expect(panel.getByRole("region", { name: "First lines" })).toBeVisible();
    await expectAccessible(page);

    await panel.getByRole("link", { name: "Open document" }).click();
    await expect(page).toHaveURL(`/docs/${memo}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(SEEDED.memo.title);
  });

  test("a deleted client's chip shows its label, and opening it shows the notice any record you can't open shows", async ({
    page,
  }) => {
    const client = await createTestClient(GONE_CLIENT, true);
    try {
      const id = await make({
        title: `${PREFIX} deleted client`,
        matterNumber: CONTRACT.number,
        content: paragraph(text("For "), chip("client", client, GONE_CLIENT)),
      });
      await openDocument(page, id);
      await expect(chips(page)).toHaveText([GONE_CLIENT]);
      await chips(page).click();
      await expect(preview(page).getByRole("tab", { name: GONE_CLIENT })).toBeVisible();
      await expect(preview(page).getByRole("tabpanel")).toHaveText(
        "This record was removed, or you no longer have access to it.",
      );
    } finally {
      await deleteClientsWithDocumentsNamed(GONE_CLIENT);
    }
  });
});

test.describe("Priya, off the walled matter's team", () => {
  test.use({ storageState: AUTH_STATE.priya });
  const made: string[] = [];
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("a chip for the walled matter shows its label and the notice any record you can't open shows, and @ never offers it", async ({
    page,
  }) => {
    const walled = await matterIdByNumber(ACQUISITION.number);
    // Dana's document, on a matter open to the firm, names the walled matter.
    const id = await createTestDocument({
      title: `${PREFIX} walled matter`,
      matterNumber: CONTRACT.number,
      content: paragraph(text("Compare "), chip("matter", walled, ACQUISITION.name)),
    });
    made.push(id);
    await openDocument(page, id);

    await expect(chips(page)).toHaveText([ACQUISITION.name]);
    await chips(page).click();
    await expect(preview(page).getByRole("tabpanel")).toHaveText(
      "This record was removed, or you no longer have access to it.",
    );
    await preview(page).getByRole("button", { name: "Close preview" }).click();

    // What's on the firm's side of the wall is offered; the walled matter, its client and its documents never are.
    await caretAtEnd(page);
    await page.keyboard.type(" @bell");
    await expect(option(page, BELLHAVEN)).toBeVisible();
    await page.keyboard.press("Escape");
    for (const q of ["ridgeway", "acquisition", "diligence"]) {
      const answered = page.waitForResponse(
        (r) =>
          new URL(r.url()).searchParams.get("q") === q && r.url().includes("/api/docs/mentions"),
      );
      await page.keyboard.type(` @${q}`);
      const response = await answered;
      expect(response.ok()).toBe(true);
      // The search itself never names them: the menu is empty while a search loads too.
      const { results } = (await response.json()) as { results: Record<string, unknown[]> };
      expect({
        client: results.client,
        matter: results.matter,
        document: results.document,
      }).toEqual({
        client: [],
        matter: [],
        document: [],
      });
      await expect(menu(page)).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  });
});
