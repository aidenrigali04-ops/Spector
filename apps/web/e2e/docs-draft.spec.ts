import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, createTestDocument, deleteDocumentsTitledLike, documentContent, documentRow, expectAccessible, expectHydrated, expectLeaseSettled, shot } from "./docs-support";

/*
 * Draft with AI (Slice 8, Task 40): Dana starts a contract from the Docs home, changes its outline, and Spector writes it
 * section by section; each paragraph is marked until it's kept or changed. A letter started from the Insert menu is
 * stopped, taken out, and gone on with after a reload. The answers are recordings (packages/evals/fixtures/features).
 */

const PREFIX = "Draft spec:";
const NAMED = "Confidentiality agreement, Coastline Freight";
const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Draft with AI" });
const band = (page: Page) => page.getByRole("region", { name: "Spector's draft" });
const names = (page: Page) => panel(page).getByRole("list", { name: "Outline" }).locator("input");
const outline = (page: Page) => names(page).evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
const unread = (page: Page) => body(page).locator("[data-drafted]");

async function openEmpty(page: Page, title: string) {
  const id = await createTestDocument({ title: `${PREFIX} ${title}`, matterNumber: CONTRACT.number, content: { type: "doc", content: [{ type: "paragraph" }] } });
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectLeaseSettled(page);
  return id;
}

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
  await deleteDocumentsTitledLike(NAMED);
});

test.describe("Draft with AI", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("from the Docs home: filed, outlined, written a section at a time, and marked until it's read", async ({ page }) => {
    await page.goto("/docs");
    const tile = page.getByRole("region", { name: "Start a new document" }).getByRole("button", { name: "Draft with AI" });
    await expectHydrated(tile);
    await tile.click();
    const dialog = page.getByRole("dialog", { name: "Draft with AI" });
    await dialog.getByRole("combobox", { name: "Client" }).fill("Bellhaven");
    await page.getByRole("option", { name: /^Bellhaven Marine/ }).first().click();
    await dialog.getByRole("radio", { name: new RegExp(CONTRACT.number) }).click();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Next" }).click();

    // The document opens empty, with the request to make beside it.
    const request = panel(page).getByRole("textbox", { name: "What to draft" });
    await expect(request).toBeFocused();
    await expectLeaseSettled(page);
    await shot(page, "docs-draft-ask");
    await page.keyboard.type("A mutual confidentiality agreement with Coastline Freight");
    await page.keyboard.press("Enter");

    await expect(names(page)).toHaveCount(5);
    expect(await outline(page)).toEqual(["Parties", "Confidential Information", "Use and Care", "Term", "Signatures"]);
    await expect(panel(page)).toContainText("the state whose law governs");
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(NAMED);
    await expect(body(page)).toHaveText("");
    await expectAccessible(page);
    await shot(page, "docs-draft-outline");

    // By asking, and by hand.
    await panel(page).getByRole("textbox", { name: "What to change in the outline" }).fill("Add a section on insurance");
    await page.keyboard.press("Enter");
    await expect(names(page)).toHaveCount(6);
    await panel(page).getByRole("button", { name: "Take out Insurance" }).click();
    await panel(page).getByRole("button", { name: "Add a section" }).click();
    await page.keyboard.type("Notices");
    await panel(page).getByRole("textbox", { name: "What Notices says" }).fill("How each side gives notice.");
    expect(await outline(page)).toEqual(["Parties", "Confidential Information", "Use and Care", "Term", "Notices", "Signatures"]);

    await panel(page).getByRole("button", { name: "Write the draft" }).click();
    await expect(panel(page)).toContainText("The draft is in the document.", { timeout: 60_000 });
    await expect(panel(page)).toContainText("How each side gives notice.");
    await expect(body(page)).toContainText("The duties in this Agreement last for two years after the last disclosure.");
    // Its title, its headings numbered, and its clauses under them.
    await expect(body(page).locator("h1").first()).toHaveText(/Confidential Information$/);
    await expect(body(page).locator("[data-label='1.1']").first()).toContainText("means information a Party gives the other");
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    await expect.poll(async () => JSON.stringify(await documentContent(id))).toContain('"drafted":["two"]');
    expect((await documentRow(id)).title).toBe(NAMED);
    await expectAccessible(page);
    await shot(page, "docs-draft-written");

    await panel(page).getByRole("button", { name: "Start reading" }).click();
    await expect(panel(page)).toBeHidden();
    await expect(body(page)).toBeFocused();
    const all = await unread(page).count();
    await expect(band(page)).toContainText(`Spector put ${all} paragraphs here that nobody has read yet. One has something to check.`);
    await band(page).getByRole("button", { name: "Keep it" }).click();
    await expect(unread(page)).toHaveCount(all - 1);
    // On to the one with a figure nothing gives.
    const term = body(page).locator(`[data-drafted='["two"]']`);
    await term.click();
    await expect(band(page)).toContainText("Check two.");
    // Its line isn't the color of one that's only unread.
    const line = (of: ReturnType<Page["locator"]>) => of.evaluate((el) => getComputedStyle(el).boxShadow);
    const plain = await line(body(page).locator("[data-drafted='[]']").first());
    expect(plain).not.toBe("none");
    expect(await line(term)).not.toBe(plain);
    await expectAccessible(page);
    await shot(page, "docs-draft-check");

    // Before it goes out: printing asks, and reading them first prints nothing.
    await page.evaluate(() => {
      const w = window as unknown as { printed: number };
      w.printed = 0;
      window.print = () => void (w.printed += 1);
    });
    const printed = () => page.evaluate(() => (window as unknown as { printed: number }).printed);
    const before = page.getByRole("dialog", { name: "Print this before it's finished?" });
    await page.keyboard.press("ControlOrMeta+p");
    await expect(before).toContainText(`Spector put ${all - 1} paragraphs here that nobody has read yet. One has something to check.`);
    await expect(before).toContainText("still to fill: the other party");
    await expectAccessible(page);
    await shot(page, "docs-draft-print");
    await before.getByRole("button", { name: "Read them first" }).click();
    await expect(before).toBeHidden();
    await expect(body(page)).toBeFocused();
    expect(await printed()).toBe(0);
    await page.getByRole("toolbar").getByRole("button", { name: "Print" }).click();
    await before.getByRole("button", { name: "Print anyway" }).click();
    await expect.poll(printed).toBe(1);
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const share = page.getByRole("dialog", { name: /^Share/ });
    await expect(share.getByRole("note")).toContainText(`Spector put ${all - 1} paragraphs here that nobody has read yet.`);
    await expectAccessible(page);
    await shot(page, "docs-draft-share");
    await share.getByRole("button", { name: "Done" }).click();

    await term.getByText("two years").dblclick();
    await page.keyboard.type("Three");
    await expect(term).toHaveCount(0);
    // It's as they left it after a reload.
    await expect.poll(async () => JSON.stringify(await documentContent(id))).not.toContain('"drafted":["two"]');
    await page.reload();
    await expect(unread(page)).toHaveCount(all - 2);
    await expect(panel(page)).toHaveCount(0);
    await expectLeaseSettled(page);
    await band(page).getByRole("button", { name: "Keep all" }).click();
    await expect(band(page)).toBeHidden();
    await expect(unread(page)).toHaveCount(0);
    // All of it is read, and the blanks are still to fill.
    await page.getByRole("menubar").getByRole("menuitem", { name: "File" }).click();
    await page.getByRole("menuitem", { name: "Download" }).hover();
    await page.getByRole("menuitem", { name: /Word/ }).click();
    const unfilled = page.getByRole("dialog", { name: "Download this before it's finished?" });
    await expect(unfilled).not.toContainText("nobody has read");
    await unfilled.getByRole("button", { name: "Go to the first blank" }).click();
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("[NEEDED: the other party]");
  });

  test("with the library: its clauses go in word for word, and its template can be the document", async ({ page }) => {
    const plan = async (words: string) => {
      const insert = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Insert", exact: true });
      await expectHydrated(insert);
      await insert.click();
      await page.getByRole("menuitem", { name: "Draft with AI" }).click();
      await panel(page).getByRole("textbox", { name: "What to draft" }).fill(words);
      await panel(page).getByRole("button", { name: "Plan it" }).click();
    };
    const id = await openEmpty(page, "an engagement letter");
    await plan("An engagement letter for this matter");
    await expect(names(page)).toHaveCount(6);
    await expect(panel(page)).toContainText("Your library's clause, word for word: Scope limited to this matter");
    await panel(page).getByRole("button", { name: "Have Spector write it, Ending the engagement" }).click();
    await expect(panel(page).getByRole("textbox", { name: "What Ending the engagement says" })).toHaveValue("How either side ends it.");
    await expectAccessible(page);
    await shot(page, "docs-draft-clauses");
    await panel(page).getByRole("button", { name: "Write the draft" }).click();
    await expect(panel(page)).toContainText("The draft is in the document.", { timeout: 60_000 });
    // The clause has its own heading and words, the client's name in it; the other is Spector's.
    await expect(body(page).getByRole("heading", { name: "Scope of our work" })).toHaveAttribute("data-drafted", "[]");
    await expect(body(page)).toContainText("Anything else, including appeals and related disputes, needs a new agreement in writing before we start on it.");
    await expect(body(page)).toContainText("You may end this engagement at any time by telling us in writing.");
    await expect.poll(async () => JSON.stringify(await documentContent(id))).toContain("We represent Bellhaven Marine");
    await expectAccessible(page);
    await shot(page, "docs-draft-clauses-in");

    const other = await openEmpty(page, "from a template");
    await plan("A mutual confidentiality agreement with Coastline Freight");
    await expect(panel(page)).toContainText("There's a template for this: Mutual NDA.");
    await shot(page, "docs-draft-template");
    await panel(page).getByRole("button", { name: "Use the template" }).click();
    await expect(panel(page)).toContainText("The document starts from your template, Mutual NDA.");
    await expect(body(page)).toContainText("This Mutual Non-Disclosure Agreement");
    await expect(unread(page)).toHaveCount(0);
    await expect.poll(async () => JSON.stringify(await documentContent(other))).toContain("Mutual Non-Disclosure Agreement");
    await panel(page).getByRole("button", { name: "Start" }).click();
    await expect(panel(page)).toBeHidden();
    // One undo takes it out again.
    await body(page).press("ControlOrMeta+z");
    await expect(body(page)).toHaveText("");
  });

  test("from the Insert menu: stopped, taken out, and gone on with after a reload", async ({ page }) => {
    await openEmpty(page, "a letter");
    const insert = page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Insert", exact: true });
    await expectHydrated(insert);
    await insert.click();
    await page.getByRole("menuitem", { name: "Draft with AI" }).click();
    const request = panel(page).getByRole("textbox", { name: "What to draft" });
    await expect(request).toBeFocused();
    await request.fill("What is the filing fee?");
    await panel(page).getByRole("button", { name: "Plan it" }).click();
    await expect(panel(page).locator("[aria-live]")).not.toBeEmpty();
    await expect(names(page)).toHaveCount(0);
    await request.fill("A letter to the client on where the dispute stands");
    await panel(page).getByRole("button", { name: "Plan it" }).click();
    await expect(names(page)).toHaveCount(4);
    // The file keeps the name it was given.
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(`${PREFIX} a letter`);

    // The third section is held up, and they stop there.
    await page.route("**/api/docs/*/draft", async (route) => {
      if ((route.request().postDataJSON() as { at?: number }).at !== 2) await route.continue();
    });
    const writeAndStop = async () => {
      await panel(page).getByRole("button", { name: "Write the draft" }).click();
      await expect(panel(page)).toContainText("Writing What comes next, 3 of 4", { timeout: 60_000 });
      await expect(body(page)).toContainText("Our motion to compel is set for a hearing");
      await expect(band(page)).toHaveCount(0);
      await panel(page).getByRole("button", { name: "Stop" }).click();
      await expect(band(page)).toBeVisible();
    };
    await writeAndStop();
    await shot(page, "docs-draft-stopped");
    // What it wrote comes out, and the outline is there to change.
    await panel(page).getByRole("button", { name: "Take it out and change the outline" }).click();
    await expect(names(page)).toHaveCount(4);
    await expect(body(page)).toHaveText("");
    await expect(band(page)).toBeHidden();
    await writeAndStop();
    await page.unroute("**/api/docs/*/draft");
    // With the panel closed, the band says it isn't finished, and opens it again.
    await panel(page).getByRole("button", { name: "Close the draft" }).click();
    await expect(band(page)).toContainText("This draft isn't finished: 2 of its 4 sections are done.");
    await expectAccessible(page);
    await shot(page, "docs-draft-closed");
    await band(page).getByRole("button", { name: "Open the draft" }).click();
    await expect(panel(page).getByRole("button", { name: "Go on with What comes next" })).toBeVisible();

    await page.reload();
    const goOn = panel(page).getByRole("button", { name: "Go on with What comes next" });
    await expect(goOn).toBeEnabled({ timeout: 30_000 });
    await expectAccessible(page);
    await goOn.click();
    await expect(panel(page)).toContainText("The draft is in the document.", { timeout: 60_000 });
    await expect(body(page)).toContainText("The expert disclosure is the next deadline.");
    await expect(body(page)).toContainText("Please call with any questions.");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
  });
});

test.describe("on a phone", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("it covers the page while it's asked, and gives way to the draft", async ({ page }) => {
    await openEmpty(page, "phone");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.tap();
    await page.getByRole("menuitem", { name: "Draft with AI" }).tap();
    const over = page.getByRole("dialog", { name: "Draft with AI" });
    await over.getByRole("textbox", { name: "What to draft" }).fill("A letter to the client on where the dispute stands");
    await over.getByRole("button", { name: "Plan it" }).tap();
    await expect(over.getByRole("list", { name: "Outline" }).getByRole("listitem")).toHaveCount(4);
    await expectAccessible(page);
    await shot(page, "docs-draft-phone");
    await over.getByRole("button", { name: "Write the draft" }).tap();
    await over.getByRole("button", { name: "Start reading" }).tap({ timeout: 60_000 });
    await expect(over).toBeHidden();
    await expect(band(page)).toContainText("that nobody has read yet");
    await expect(body(page)).toContainText("Our motion to compel is set for a hearing");
    await expectAccessible(page);
    await shot(page, "docs-draft-phone-read");
  });
});
