import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * Footnotes (Task 17): each one at the foot of its reference's page, under a short rule; numbered in the text's order;
 * put in by Insert > Footnote or ⌘⌥F and typed in place; taken out with its reference and back with one undo; saved
 * and there after a reload; listed after the text in Pageless. Every document a test changes is made for it.
 *
 * A Letter page's text runs from 96 px to 960 px down it.
 */

const PREFIX = "Footnotes spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const TEXT_BOTTOM = 960;

const text = (value: string) => ({ type: "text", text: value });
const para = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const note = (value: string): TestDocContent => ({ type: "footnote", content: [text(value)] });
const filler = (n: number, from = 1) =>
  Array.from({ length: n }, (_, i) => para(text(`Filler ${from + i}.`)));
const doc = (content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const sheets = (page: Page) => page.locator("[data-doc-sheet] > [data-page]");
const references = (page: Page) => body(page).locator("[data-footnote-ref]");
const notesOn = (page: Page, i: number) => page.locator(`[data-page-notes="${i}"]`);
const noteEditor = (page: Page, n: number) =>
  page.getByRole("textbox", { name: `Footnote ${n}`, exact: true });
const listed = (page: Page) => page.locator("[data-footnote-list] [data-listed-note]");

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await settled(page);
}
async function settled(page: Page) {
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expectLeaseSettled(page);
  await expect.poll(() => sheets(page).count()).toBeGreaterThan(0);
  await laidOut(page);
}
// "done" is also said before the first layout starts: the pages are waited for too (sheets above).
const laidOut = (page: Page) => expect(body(page)).toHaveAttribute("data-layout", "done");
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toContainText(/saved/i);

const rect = (locator: Locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });

/** Where a page's notes end, from the page's top edge. */
async function notesBottom(page: Page, i: number) {
  const sheet = (await rect(sheets(page).nth(i))).top;
  return (await rect(notesOn(page, i))).bottom - sheet;
}

/** The notes at each page's foot, as numbers: the ones that start there. */
const numbersOn = (page: Page) =>
  sheets(page).evaluateAll((all) =>
    all.map((_, i) =>
      [...document.querySelectorAll(`[data-page-notes="${i}"] [data-note-number]`)].map((n) =>
        Number(n.textContent),
      ),
    ),
  );

/** The numbers drawn on the references in the text, in order. */
const referenceNumbers = (page: Page) =>
  references(page).evaluateAll((all) => all.map((ref) => Number(ref.textContent)));

/** The caret into a paragraph of the text (the first that starts with `words`), at its end. */
async function caretAtEnd(page: Page, words: string) {
  await body(page)
    .locator("p")
    .filter({ hasText: new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) })
    .first()
    .click({ position: { x: 2, y: 5 } });
  await page.keyboard.press(process.platform === "darwin" ? "Control+e" : "End");
}

test.describe("footnotes, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  const make = async (title: string, content: TestDocContent) => {
    const id = await createTestDocument({
      title: `${PREFIX} ${title}`,
      matterNumber: CONTRACT.number,
      content,
    });
    made.push(id);
    return id;
  };
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("a note is at the foot of its reference's page, under a rule, and its text keeps clear of it", async ({
    page,
  }) => {
    const id = await make(
      "at the foot",
      doc([
        para(text("The lease began in March."), note("Lease § 2.1, signed March 3.")),
        ...filler(40),
        para(text("Rent is due monthly."), note("Lease § 4.")),
        ...filler(10, 41),
      ]),
    );
    await openDocument(page, id);
    await expect(references(page)).toHaveCount(2);
    expect(await referenceNumbers(page)).toEqual([1, 2]);
    await expect(notesOn(page, 0)).toContainText("Lease § 2.1, signed March 3.");
    // The second reference is on page 2, and so is its note.
    const second = await rect(references(page).nth(1));
    const page2 = await rect(sheets(page).nth(1));
    expect(second.top).toBeGreaterThan(page2.top);
    expect(second.bottom).toBeLessThan(page2.bottom);
    await expect(notesOn(page, 1)).toContainText("Lease § 4.");
    expect((await numbersOn(page)).slice(0, 2)).toEqual([[1], [2]]);
    // At the foot of the page's text, not after the last line.
    expect(Math.abs((await notesBottom(page, 0)) - TEXT_BOTTOM)).toBeLessThan(2);
    // The rule above them, and no line of the text running into them.
    const notes = await rect(notesOn(page, 0));
    const lastLine = await body(page)
      .locator("p")
      .evaluateAll((all, top) => {
        const bottoms = all
          .map((p) => p.getBoundingClientRect().bottom)
          .filter((b) => b < top + 2000);
        return Math.max(...bottoms.filter((b) => b <= top + 1));
      }, notes.top);
    expect(lastLine).toBeLessThanOrEqual(notes.top + 1);
    // Read once, in the list after the text: the drawn parts are hidden from screen readers.
    await expect(listed(page)).toHaveCount(2);
    await expect(notesOn(page, 0)).toHaveAttribute("aria-hidden", "true");
    await expectAccessible(page);
  });

  test("a long note runs on to the next page, the rest of it first at that page's foot", async ({
    page,
  }) => {
    const long = Array.from({ length: 40 }, (_, i) => `Clause ${i + 1} of the note.`).join(" ");
    const id = await make(
      "runs on",
      doc([...filler(20), para(text("Near the foot."), note(long)), ...filler(30, 21)]),
    );
    await openDocument(page, id);
    const first = notesOn(page, 0).locator("[data-note-part]");
    const rest = notesOn(page, 1).locator("[data-note-part]");
    await expect(first).toHaveCount(1);
    await expect(rest).toHaveCount(1);
    await expect(rest).toHaveAttribute("data-note-from", /^[1-9]/);
    // Its number is drawn once, where it starts.
    expect((await numbersOn(page)).slice(0, 2)).toEqual([[1], []]);
    expect(Math.abs((await notesBottom(page, 0)) - TEXT_BOTTOM)).toBeLessThan(2);
  });

  test("Insert > Footnote puts a note in at the caret to type in place, and Escape goes back after it", async ({
    page,
  }) => {
    const id = await make("inserted", doc([para(text("The tenant pays rent.")), ...filler(3)]));
    await openDocument(page, id);
    await caretAtEnd(page, "The tenant pays rent.");
    await page.keyboard.press(`${MOD}+Alt+f`);
    const editor = noteEditor(page, 1);
    await expect(editor).toBeFocused();
    await page.keyboard.type("Lease § 4.");
    await expect(notesOn(page, 0)).toBeVisible();
    await expect(editor).toHaveText("Lease § 4.");
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();
    // The caret is just after the reference: what's typed follows it.
    await page.keyboard.type(" Monthly.");
    await expect(body(page).locator("p").first()).toHaveText("The tenant pays rent.1 Monthly.");
    await saved(page);
    await openDocument(page, id);
    await expect(notesOn(page, 0)).toContainText("Lease § 4.");

    // From the menu too, after a selection, never over it.
    await body(page).getByText("Filler 1.", { exact: true }).dblclick();
    await page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name: "Insert" }).click();
    await page.getByRole("menuitem", { name: "Footnote", exact: true }).click();
    await expect(noteEditor(page, 2)).toBeFocused();
    await page.keyboard.type("Second.");
    await page.keyboard.press("Escape");
    await expect(body(page).locator("p").nth(1)).toContainText("Filler");
    expect(await referenceNumbers(page)).toEqual([1, 2]);
    await expectAccessible(page);
  });

  test("a note put in before another renumbers both, and the reference and its note jump to each other", async ({
    page,
  }) => {
    const id = await make(
      "renumbered",
      doc([para(text("First claim.")), para(text("Second claim."), note("Older note."))]),
    );
    await openDocument(page, id);
    expect(await referenceNumbers(page)).toEqual([1]);
    await caretAtEnd(page, "First claim.");
    await page.keyboard.press(`${MOD}+Alt+f`);
    await page.keyboard.type("Newer note.");
    await page.keyboard.press("Escape");
    expect(await referenceNumbers(page)).toEqual([1, 2]);
    await expect(notesOn(page, 0).locator("[data-note-part]").first()).toContainText("Newer note.");
    await expect(notesOn(page, 0).locator("[data-note-part]").nth(1)).toContainText("Older note.");

    // A click on a reference opens its note; Escape returns to just after the reference.
    await references(page).nth(1).click();
    await expect(noteEditor(page, 2)).toBeFocused();
    await expect(noteEditor(page, 2)).toHaveText("Older note.");
    await page.keyboard.press("Escape");
    await expect(body(page)).toBeFocused();
  });

  test("deleting a reference takes its note, and one undo puts both back", async ({ page }) => {
    const id = await make(
      "deleted",
      doc([para(text("Claim"), note("The note."), text(" stands."))]),
    );
    await openDocument(page, id);
    await caretAtEnd(page, "Claim");
    // Back to just after the reference.
    for (let i = 0; i < " stands.".length; i++) await page.keyboard.press("ArrowLeft");
    // Backspace selects it first, then takes it out.
    await page.keyboard.press("Backspace");
    await expect(references(page)).toHaveCount(1);
    await page.keyboard.press("Backspace");
    await expect(references(page)).toHaveCount(0);
    await expect(notesOn(page, 0)).toHaveCount(0);
    await page.keyboard.press(`${MOD}+z`);
    await expect(references(page)).toHaveCount(1);
    await expect(notesOn(page, 0)).toContainText("The note.");
  });

  test("undo in a note after typing in the text undoes the note first, then leaves it for the text", async ({
    page,
  }) => {
    const id = await make("undo", doc([para(text("Claim"), note("Note"), text("."))]));
    await openDocument(page, id);
    await caretAtEnd(page, "Claim");
    await page.keyboard.type(" More");
    await references(page).first().click();
    const editor = noteEditor(page, 1);
    await expect(editor).toBeFocused();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
    await page.keyboard.type(" text");
    await expect(editor).toHaveText("Note text");
    await page.keyboard.press(`${MOD}+z`);
    await expect(editor).toHaveText("Note");
    await expect(editor).toBeFocused();
    // The next undo is the text's: it leaves the note.
    await page.keyboard.press(`${MOD}+z`);
    await expect(body(page).locator("p").first()).toHaveText("Claim1.");
    await expect(editor).toHaveCount(0);
    await saved(page);
    const saved1 = JSON.stringify(await documentContent(id));
    expect(saved1).toContain('"Note"');
  });

  test("Pageless lists the notes after the text", async ({ page }) => {
    const id = await make(
      "pageless",
      doc([para(text("One"), note("First note.")), para(text("Two"), note("Second note."))]),
    );
    await openDocument(page, id);
    await page.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent("spector:docs-command", { detail: { id: "page_setup" } }),
      ),
    );
    const dialog = page.getByRole("dialog", { name: "Page setup" });
    await dialog.getByRole("tab", { name: "Pageless" }).click();
    await dialog.getByRole("button", { name: "OK" }).click();
    await expect(sheets(page)).toHaveCount(0);
    await expect(page.locator("[data-page-notes]")).toHaveCount(0);
    await expect(listed(page)).toHaveText(["1First note.", "2Second note."]);
    await expect(listed(page).first()).toBeVisible();
    // After the text.
    const lastLine = await rect(body(page).locator("p").last());
    expect((await rect(listed(page).first())).top).toBeGreaterThan(lastLine.bottom);
    await expectAccessible(page);
  });
});
