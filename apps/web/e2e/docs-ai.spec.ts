import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  shot,
  type TestDocContent,
} from "./docs-support";

/*
 * Spector beside a document (Slice 8): Dana opens it with its keys, asks for the summary, follows a point to the text
 * it rests on, and asks again; what was just typed is saved before it's read; and on a phone it covers the page. What's
 * selected is rewritten, as a suggestion once it's accepted, or explained beside the page. The answers are recordings
 * (packages/evals/fixtures/features), so this is the screens, not what a model would say.
 */

const PREFIX = "Assistant spec:";
const t = (text: string): TestDocContent => ({ type: "text", text });
const p = (text: string): TestDocContent => ({ type: "paragraph", content: [t(text)] });
const legal = (...texts: string[]): TestDocContent => ({
  type: "orderedList",
  attrs: { scheme: "legal", start: null, continues: false },
  content: texts.map((text) => ({ type: "listItem", content: [p(text)] })),
});
const EXIT = "Tenant may end the Lease after the thirty-sixth month of the Extension Term on nine months' notice.";
const RENT = "Base Rent is $14,800 a month, increasing by three percent on each anniversary.";
const NOTICE = "Tenant shall give written notice prior to the end of the Extension Term.";
const AMENDMENT: TestDocContent = {
  type: "doc",
  content: [
    p("FIRST AMENDMENT TO LEASE"),
    p("This First Amendment to Lease is between Pier Four Holdings and Bellhaven Marine Supply."),
    legal("The Term is extended for five years.", RENT, EXIT),
    p(NOTICE),
    // Enough below it that the page has to move.
    ...Array.from({ length: 40 }, (_, i) => p(`Schedule line ${i + 1}.`)),
    p("Except as amended here, the Lease is unchanged and remains in full force."),
  ],
};

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector/ });
const question = (page: Page) => page.getByRole("textbox", { name: "Ask Spector about this document" });
const selection = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

async function openDocument(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: AMENDMENT });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectLeaseSettled(page);
  return id;
}

test.afterAll(() => deleteDocumentsTitledLike(PREFIX));

test.describe("Spector beside a document", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("answers from the document, and each point goes to the words it rests on", async ({ page }) => {
    await openDocument(page, "summary");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(question(page)).toBeFocused();
    await expect(page.getByRole("button", { name: "AI: ask Spector about this document" })).toHaveAttribute("aria-pressed", "true");

    await panel(page).getByRole("button", { name: "Summarize this document" }).click();
    await expect(panel(page)).toContainText("This is a first amendment to an office lease");
    await expectAccessible(page);
    await shot(page, "docs-ai-summary");
    // From the end of the document, back to the clause: its number is the one the page draws.
    await body(page).getByText("remains in full force").scrollIntoViewIfNeeded();
    await panel(page).getByRole("button", { name: /^Go to 3\.? Tenant may end the Lease/ }).first().click();
    await expect(body(page).getByText(EXIT)).toBeInViewport();
    expect(await selection(page)).toBe(EXIT);

    await question(page).fill("How does it end?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("on nine months' written notice");
    await expect(panel(page)).toContainText("One point was left out: Spector couldn't show where it comes from.");
    await question(page).fill("Who pays for parking?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("The document doesn't say, and neither do the records you can open.");

    // Away with the same keys, and back as it was.
    await page.keyboard.press("ControlOrMeta+j");
    await expect(panel(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    await page.getByRole("button", { name: "AI: ask Spector about this document" }).click();
    await expect(panel(page)).toContainText("The document doesn't say, and neither do the records you can open.");
  });

  test("answers from the client's records too, each opening where it's kept", async ({ page }) => {
    await openDocument(page, "records");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await question(page).fill("What has the client agreed to pay us?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("currently $450 per hour for Dana Okafor");
    const letter = panel(page).getByRole("link", { name: /^Open Engagement letter .*, in a new tab$/ }).first();
    await expect(letter).toBeVisible();
    await expectAccessible(page);
    await shot(page, "docs-ai-records");
    const [opened] = await Promise.all([page.waitForEvent("popup"), letter.click()]);
    await expect(opened).toHaveURL(/\/agreements\/[0-9a-f-]{36}/);
    await expect(opened.getByRole("heading", { name: /Engagement letter/ }).first()).toBeVisible();
    // The document and its answer stay as they were.
    await expect(panel(page)).toContainText("currently $450 per hour for Dana Okafor");
  });

  test("reads what was just typed", async ({ page }) => {
    const id = await openDocument(page, "unsaved");
    await body(page).getByText("FIRST AMENDMENT TO LEASE", { exact: true }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" (DRAFT)");
    await page.keyboard.press("ControlOrMeta+j");
    await question(page).fill("How does it end?");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toContainText("on nine months' written notice");
    expect(JSON.stringify(await documentContent(id))).toContain("FIRST AMENDMENT TO LEASE (DRAFT)");
  });

  test("is in the Tools menu and the list of shortcuts, and not for a document in the trash", async ({ page }) => {
    await openDocument(page, "menu");
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await tools.click();
    await page.getByRole("menu").getByRole("menuitem", { name: /^Ask Spector/ }).click();
    await expect(question(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+/");
    await page.getByRole("searchbox", { name: "Search shortcuts" }).fill("spector");
    await expect(page.getByRole("dialog").getByText("Ask Spector")).toBeVisible();

    const trashed = await createTestDocument({ title: `${PREFIX} trashed`, matterNumber: CONTRACT.number, content: AMENDMENT, removed: true });
    await page.goto(`/docs/${trashed}`);
    await expect(page.getByRole("region", { name: "In the trash" })).toBeVisible();
    await expect(page.getByRole("button", { name: "AI: ask Spector about this document" })).toHaveCount(0);
  });
});

test.describe("Spector on what's selected", () => {
  // Wide enough for the suggestion's card beside the page.
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const spector = (page: Page) => page.getByRole("button", { name: "Spector, on what's selected" });
  const card = (page: Page) => page.getByRole("dialog", { name: "Plainer" });
  const selectNotice = async (page: Page) => {
    await body(page).getByText(NOTICE).click({ clickCount: 3 });
    await expect(spector(page)).toBeVisible();
  };

  test("a rewrite is shown first, goes in as one suggestion, and one undo takes it back", async ({ page }) => {
    const id = await openDocument(page, "rewrite");
    await expect(spector(page)).toHaveCount(0);
    await selectNotice(page);
    await shot(page, "docs-ai-selected");
    await spector(page).click();
    await expect(page.getByRole("menuitem", { name: "Explain" })).toBeVisible();
    await expectAccessible(page);
    await shot(page, "docs-ai-selection-menu");
    await page.getByRole("menuitem", { name: "Plainer" }).click();
    await expect(card(page).locator("del")).toHaveText(["shall", "prior to"]);
    await expect(card(page).locator("ins")).toHaveText(["must", "before"]);
    await expect(card(page)).toBeFocused();
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "docs-ai-rewrite");

    await card(page).getByRole("button", { name: "Suggest it" }).click();
    await expect(card(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    await expect(body(page).locator("ins")).toHaveText(["must", "before"]);
    await expect(page.getByRole("button", { name: "Accept suggestion" })).toHaveCount(1);
    await shot(page, "docs-ai-suggested");
    await expect.poll(async () => JSON.stringify(await documentContent(id))).toContain('"insertion"');
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await expect(body(page).getByText(NOTICE)).toBeVisible();
  });

  test("from the Tools menu, and Escape goes back to the text with nothing changed", async ({ page }) => {
    await openDocument(page, "rewrite from the menu");
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await selectNotice(page);
    await tools.click();
    await page.getByRole("menuitem", { name: "Rewrite what's selected" }).press("ArrowRight");
    await page.getByRole("menuitem", { name: "Plainer" }).press("Enter");
    await expect(card(page).locator("ins")).toHaveText(["must", "before"]);
    await expect(card(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(card(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    expect((await selection(page)).trim()).toBe(NOTICE);
    await expect(body(page).locator("ins, del")).toHaveCount(0);
  });

  test("a change asked for in one's own words is changed again, and goes in as one suggestion", async ({ page }) => {
    await openDocument(page, "own words");
    const own = page.getByRole("dialog", { name: "Change what's selected" });
    const change = own.getByRole("textbox", { name: "What to change" });
    await selectNotice(page);
    await spector(page).click();
    await page.getByRole("menuitem", { name: "In your own words" }).click();
    await expect(change).toBeFocused();
    await expectAccessible(page);
    await shot(page, "docs-ai-own-ask");
    await page.keyboard.type("Make it 30 days");
    await page.keyboard.press("Enter");
    await expect(own.locator("ins")).toHaveText(["at least 30 days'"]);
    await expect(own).toBeFocused();
    await expectAccessible(page);
    await shot(page, "docs-ai-own-draft");
    await own.getByRole("button", { name: "Shorter" }).click();
    await expect(own).toContainText("2 of 2");
    await expect(own).toContainText("before");
    await own.getByRole("button", { name: "The draft before" }).click();
    await expect(own.locator("ins")).toHaveText(["at least 30 days'"]);
    await own.getByRole("button", { name: "Suggest it" }).click();
    await expect(own).toBeHidden();
    await expect(body(page)).toBeFocused();
    await expect(body(page).locator("ins")).toHaveText(["at least 30 days'"]);
    await expect(page.getByRole("button", { name: "Accept suggestion" })).toHaveCount(1);
  });

  test("a change can come from a record, and a request for new text goes on to Help me write", async ({ page }) => {
    await openDocument(page, "own words from a record");
    const own = page.getByRole("dialog", { name: "Change what's selected" });
    const tools = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Tools", exact: true });
    await expectHydrated(tools);
    await selectNotice(page);
    await tools.click();
    await page.getByRole("menuitem", { name: "Rewrite what's selected" }).press("ArrowRight");
    await page.getByRole("menuitem", { name: "In your own words" }).press("Enter");
    await expect(own.getByRole("textbox", { name: "What to change" })).toBeFocused();
    await page.keyboard.type("Say what our time costs");
    await page.keyboard.press("Enter");
    await expect(own.locator("ins")).toContainText("billed at $450 per hour");
    await expect(own.getByRole("link", { name: /^Open Engagement letter/ })).toHaveAttribute("href", /^\/agreements\//);
    await shot(page, "docs-ai-own-record");
    await own.getByRole("button", { name: "Change the request" }).click();
    await own.getByRole("textbox", { name: "What to change" }).fill("Add a late fee clause");
    await page.keyboard.press("Enter");
    await expect(own).toContainText("That's a new clause after this one");
    await shot(page, "docs-ai-own-new-text");
    await own.getByRole("button", { name: "Write it after this" }).click();
    const write = page.getByRole("dialog", { name: "Help me write" });
    await expect(write.locator("[data-written]")).toContainText("Late charge.");
    await expect(own).toBeHidden();
    await expect(write).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(body(page).locator("ins, del")).toHaveCount(0);
  });

  test("Explain answers beside the page about those words, and Ask waits for the question", async ({ page }) => {
    await openDocument(page, "explain");
    await selectNotice(page);
    await spector(page).click();
    await page.getByRole("menuitem", { name: "Explain" }).click();
    await expect(panel(page).getByRole("blockquote")).toHaveText(NOTICE);
    await expect(panel(page).getByRole("button", { name: /^Go to Tenant shall give written notice/ })).toBeVisible();
    await expectAccessible(page);
    await shot(page, "docs-ai-explain");
    await selectNotice(page);
    await spector(page).click();
    await page.getByRole("menuitem", { name: "Ask about this" }).click();
    await expect(question(page)).toBeFocused();
    await expect(panel(page).locator("[data-assistant-about]")).toContainText(NOTICE);
    await shot(page, "docs-ai-ask-about");
  });
});

test.describe("Help me write", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const card = (page: Page) => page.getByRole("dialog", { name: "Help me write" });
  const request = (page: Page) => card(page).getByRole("textbox", { name: "What to write" });
  const draft = (page: Page) => card(page).locator("[data-written]");
  /** The caret after these words. The End key isn't used: on a Mac it scrolls. */
  const caretAfter = async (page: Page, words: string) => {
    const line = body(page).getByText(words);
    await line.click();
    await line.evaluate((el) => {
      getSelection()!.selectAllChildren(el);
      getSelection()!.collapseToEnd();
    });
  };

  test("a clause asked for from the Insert menu is read first, changed, and goes in as one suggestion with its number", async ({ page }) => {
    const id = await openDocument(page, "write a clause");
    const insert = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Insert", exact: true });
    await expectHydrated(insert);
    await caretAfter(page, RENT);
    await insert.click();
    await page.getByRole("menuitem", { name: "Help me write" }).click();
    await expect(request(page)).toBeFocused();
    await expectAccessible(page);
    await shot(page, "docs-ai-write-ask");
    await page.keyboard.type("A late fee clause");
    await page.keyboard.press("Enter");
    await expect(draft(page)).toContainText("Late charge. If Tenant does not pay Base Rent within [NEEDED: number of days] days");
    // The item after rent, as it will be numbered there.
    await expect(draft(page)).toContainText("3.");
    await expect(card(page)).toContainText("Left blank for you: number of days, the late charge's rate");
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "docs-ai-write-draft");
    await card(page).getByRole("button", { name: "Shorter" }).click();
    await expect(draft(page)).toContainText("bears a late charge");
    await expect(card(page)).toContainText("2 of 2");
    await card(page).getByRole("textbox", { name: "What to change" }).fill("Make it 5%, after ten days");
    await page.keyboard.press("Enter");
    await expect(draft(page)).toContainText("a late charge of 5% of the overdue amount");

    await card(page).getByRole("button", { name: "Suggest it" }).click();
    await expect(card(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    await expect(body(page).locator("ins").last()).toContainText("Late charge. If Tenant does not pay Base Rent within ten days");
    await expect(page.getByRole("button", { name: "Accept suggestion" })).toHaveCount(1);
    await shot(page, "docs-ai-write-suggested");
    await expect.poll(async () => JSON.stringify(await documentContent(id))).toContain('"insertion"');
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await expect(body(page).getByText(RENT)).toBeVisible();
  });

  test("by a blank line, from what the firm has on file and what's brought in with @, and Escape keeps the request", async ({ page }) => {
    await openDocument(page, "write from the records");
    await caretAfter(page, NOTICE);
    await page.keyboard.press("Enter");
    const button = page.getByRole("button", { name: "Help me write" });
    await expect(button).toBeVisible();
    await shot(page, "docs-ai-write-line");
    await button.click();
    await expect(request(page)).toBeFocused();
    await page.keyboard.type("Say how we bill, as in @");
    await expect(page.getByRole("combobox", { name: "Clients, matters and documents" })).toBeFocused();
    await page.keyboard.type("Demand letter");
    await expect(page.getByRole("option").first()).toContainText("Demand letter to Coastline");
    await expectAccessible(page);
    await shot(page, "docs-ai-write-bring-in");
    await page.keyboard.press("Enter");
    await expect(request(page)).toBeFocused();
    await expect(request(page)).toHaveValue(/^Say how we bill, as in Demand letter to Coastline/);
    await expect(card(page).getByRole("list", { name: "Brought in" })).toContainText("Demand letter to Coastline");
    await page.keyboard.press("Enter");
    await expect(draft(page)).toContainText("currently $450 per hour");
    await expect(card(page).getByRole("link", { name: /^Open Engagement letter/ })).toHaveAttribute("href", /^\/agreements\//);
    await expectAccessible(page);
    await shot(page, "docs-ai-write-records");
    await page.keyboard.press("Escape");
    await expect(card(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await button.click();
    await expect(request(page)).toHaveValue(/^Say how we bill/);
    await expect(card(page).getByRole("button", { name: "Back to the draft" })).toBeVisible();
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("it covers the page, and gives way to the words a point rests on", async ({ page }) => {
    await openDocument(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Ask Spector" }).tap();
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await expect(over).toBeVisible();
    await over.getByRole("button", { name: "How does it end?" }).tap();
    await expect(over).toContainText("on nine months' written notice");
    await expectAccessible(page);
    await shot(page, "docs-ai-phone");
    // Asked for there, new text isn't written: the cards that write aren't on a phone.
    await question(page).fill("Add a late fee clause after the rent");
    await question(page).press("Enter");
    await expect(over).toContainText("On a phone, Spector answers questions here.");
    await over.getByRole("button", { name: /^Go to 3\.? Tenant may end the Lease/ }).first().tap();
    await expect(over).toBeHidden();
    await expect(body(page).getByText(EXIT)).toBeInViewport();
  });
});

test.describe("Asking beside the document for new text or a change", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const write = (page: Page) => page.getByRole("dialog", { name: "Help me write" });
  const change = (page: Page) => page.getByRole("dialog", { name: "Change the document" });

  test("opens it in the text, to read before it goes in", async ({ page }) => {
    await openDocument(page, "asked beside it");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(question(page)).toBeFocused();
    await page.keyboard.type("Add a late fee clause after the rent");
    await page.keyboard.press("Enter");
    // After the rent, wherever the caret was, and its own number there.
    await expect(write(page).locator("[data-written]")).toContainText("Late charge.");
    await expect(write(page).locator("[data-written]")).toContainText("3.");
    await expect(write(page)).toBeFocused();
    await expect(panel(page)).toContainText("Spector is writing it in the document.");
    await expect(body(page).locator("ins, del")).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "docs-ai-panel-write");
    await write(page).getByRole("button", { name: "Suggest it" }).click();
    await expect(body(page).locator("ins").last()).toContainText("Late charge.");

    await question(page).fill("Make the tenant's notice at least 30 days");
    await question(page).press("Enter");
    await expect(change(page).locator("ins")).toHaveText(["at least 30 days' "]);
    await expect(panel(page)).toContainText("Spector is making the change in the document.");
    // A suggested clause stands in its list inside an <ins>, which the list rule doesn't take (docs/OPEN-ITEMS.md).
    await expectAccessible(page, "ol:has(> ins)");
    await shot(page, "docs-ai-panel-change");
    await change(page).getByRole("button", { name: "Suggest it" }).click();
    await expect(body(page).getByText("at least 30 days'")).toBeVisible();
    await expect(change(page)).toBeHidden();
  });

  test("gives way to it in a narrow window, and brings in a file with @", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 900 });
    await openDocument(page, "asked over it");
    await body(page).click();
    await page.keyboard.press("ControlOrMeta+j");
    const over = page.getByRole("dialog", { name: /^Spector/ });
    await expect(over).toBeVisible();
    await question(page).fill("Add a late fee clause after the rent");
    await over.getByRole("button", { name: "Bring in a client, matter or document (@)" }).click();
    await page.getByRole("combobox", { name: "Clients, matters and documents" }).fill("Demand letter");
    await expect(page.getByRole("option").first()).toContainText("Demand letter to Coastline");
    await page.keyboard.press("Enter");
    await expect(over.getByRole("list", { name: "Brought in" })).toContainText("Demand letter to Coastline");
    await expect(question(page)).toBeFocused();
    await expectAccessible(page);
    await shot(page, "docs-ai-panel-bring-in");
    await page.keyboard.press("Enter");
    await expect(over).toBeHidden();
    await expect(write(page).locator("[data-written]")).toContainText("Late charge.");
    await expect(write(page)).toBeFocused();
    await shot(page, "docs-ai-panel-narrow");
  });
});
