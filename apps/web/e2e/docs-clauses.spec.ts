import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  BELLHAVEN,
  CONTRACT,
  createTestDocument,
  deleteClausesTitledLike,
  deleteDocumentsTitledLike,
  documentContent,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * One clause library for documents and agreements (Slice 6b): Dana keeps two numbered paragraphs as a clause from Insert
 * > Save as clause, with a merge field where the client's name was; Sam finds it with Insert > Clause, reads it with the
 * record's client in it and puts it into a numbered list, which goes on counting; and it's on Agreements' Clauses page.
 * Spector's own clauses are there too, and what a clause can't hold is said before anyone names it.
 */

const PREFIX = "Clause spec:";
const TITLE = `${PREFIX} Interest on late bills`;
const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const t = (text: string): TestDocContent => ({ type: "text", text });
const p = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const legal = (...texts: string[]): TestDocContent => ({
  type: "orderedList",
  attrs: { scheme: "legal", start: null, continues: false },
  content: texts.map((text) => ({ type: "listItem", content: [p(t(text))] })),
});
const doc = (...content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const INTEREST = (client: string) => `Interest runs on every bill ${client} has not paid by day 31.`;
const STOPS = "It stops on the day the bill is paid.";

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const trigger = (page: Page, name: string) =>
  page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name, exact: true });
const line = (page: Page, text: string) => body(page).locator("p", { hasText: text }).first();
const toast = (page: Page) => page.getByRole("status", { name: "Notifications" });
/** Each numbered line, with its number. */
const numbered = (page: Page) =>
  body(page)
    .locator("li > p[data-label]")
    .evaluateAll((all) => all.map((el) => `${el.getAttribute("data-label")} ${el.textContent}`));

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "Insert"));
  await expectLeaseSettled(page);
}

async function insertMenu(page: Page, name: string) {
  await trigger(page, "Insert").click();
  await page.getByRole("menu").getByRole("menuitem", { name, exact: true }).click();
}

/** From the first character of one line to the end of another. */
async function selectLines(page: Page, from: string, to: string) {
  await line(page, from).click({ position: { x: 1, y: 6 } });
  const end = line(page, to);
  const box = (await end.boundingBox())!;
  await end.click({ modifiers: ["Shift"], position: { x: box.width - 2, y: box.height - 6 } });
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString().replace(/\s+/g, " ").trim() ?? ""))
    .toContain(to.slice(-12));
}

test.describe.serial("the clause library in documents", () => {
  const clean = async () => {
    await deleteDocumentsTitledLike(PREFIX);
    await deleteClausesTitledLike(PREFIX);
  };
  test.beforeAll(clean);
  test.afterAll(clean);

  test.describe("Dana Okafor", () => {
    test.use({ storageState: AUTH_STATE.dana });

    test("saves what they selected as a clause, with a merge field where the client's name was", async ({ page }) => {
      const id = await createTestDocument({
        title: `${PREFIX} engagement terms`,
        matterNumber: CONTRACT.number,
        content: doc(p(t("Fees")), legal("Bills come monthly.", INTEREST(BELLHAVEN), STOPS), p(t("Signed below."))),
      });
      await openDocument(page, id);

      // With nothing selected there's nothing to keep.
      await line(page, "Fees").click();
      await trigger(page, "Insert").click();
      await expect(page.getByRole("menu").getByRole("menuitem", { name: "Save as clause" })).toBeDisabled();
      await page.keyboard.press("Escape");

      await selectLines(page, "Interest runs", STOPS);
      await insertMenu(page, "Save as clause");
      const dialog = page.getByRole("dialog", { name: "Save as clause" });
      const kept = dialog.getByRole("region", { name: "What's saved" });
      await expect(kept).toContainText("Interest runs on every bill [Client name] has not paid by day 31.");
      await expect(kept).toContainText(STOPS);
      await expect(kept).not.toContainText("Bills come monthly.");
      // It's numbered from 1, wherever it was taken from.
      await expect(kept.locator("p").first()).toContainText("1.");

      // The name can stay as it was typed.
      const field = dialog.getByRole("checkbox", { name: `Use a merge field for the client name, “${BELLHAVEN}”` });
      await expect(field).toBeChecked();
      await field.click();
      await expect(kept).toContainText(BELLHAVEN);
      await field.click();
      await expect(kept).not.toContainText(BELLHAVEN);

      await dialog.getByLabel("Title").fill("");
      await dialog.getByRole("button", { name: "Save clause" }).click();
      await expect(dialog.getByText("Give the clause a title.")).toBeVisible();
      await dialog.getByLabel("Title").fill(TITLE);
      await dialog.getByRole("combobox", { name: "Category" }).click();
      await page.getByRole("option", { name: "Fees", exact: true }).click();
      await expectAccessible(page);
      await shot(page, "clauses-1-save");
      await dialog.getByRole("button", { name: "Save clause" }).click();
      await expect(toast(page)).toContainText(`Saved “${TITLE}” to the clause library`);
      await expect(dialog).toHaveCount(0);
      await expect(body(page)).toBeFocused();

      // The document is as it was.
      expect(await numbered(page)).toEqual(["1. Bills come monthly.", `2. ${INTEREST(BELLHAVEN)}`, `3. ${STOPS}`]);

      // The library has one clause of a title.
      await insertMenu(page, "Save as clause");
      await dialog.getByLabel("Title").fill(TITLE);
      await dialog.getByRole("button", { name: "Save clause" }).click();
      await expect(dialog.getByText("The library already has a clause with that title.")).toBeVisible();
    });

    test("is told what a clause can't hold before naming it", async ({ page }) => {
      const id = await createTestDocument({
        title: `${PREFIX} footnoted`,
        matterNumber: CONTRACT.number,
        content: doc(p(t("Interest is simple."), { type: "footnote", content: [t("Not compounded.")] })),
      });
      await openDocument(page, id);
      await line(page, "Interest is simple.").click();
      await page.keyboard.press("ControlOrMeta+a");
      await insertMenu(page, "Save as clause");
      await expect(toast(page)).toContainText("A clause can't hold footnotes.");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
  });

  test.describe("Sam Reyes", () => {
    test.use({ storageState: AUTH_STATE.sam });

    test("finds it, reads it with the record's client in it, and puts it into a list that goes on counting", async ({ page }) => {
      const id = await createTestDocument({
        title: `${PREFIX} settlement terms`,
        matterNumber: CONTRACT.number,
        owner: "sam",
        content: doc(p(t("Terms")), legal("The invoices are agreed.", "Each side keeps its costs."), p(t("Signed below."))),
      });
      await openDocument(page, id);
      await line(page, "The invoices are agreed.").click();
      await insertMenu(page, "Clause");

      const dialog = page.getByRole("dialog", { name: "Insert a clause" });
      const search = dialog.getByRole("combobox", { name: "Clauses" });
      await expect(search).toBeFocused();
      // The firm's own and Spector's are both there.
      await expect(dialog.getByRole("option", { name: /Interest on late bills/ })).toBeVisible();
      await expect(dialog.getByRole("option", { name: /Scope limited to this matter/ })).toBeVisible();

      await search.fill("late bills");
      await expect(dialog.getByRole("option")).toHaveCount(1);
      const preview = dialog.getByRole("region", { name: `Preview of ${TITLE}` });
      await expect(preview).toContainText(INTEREST(BELLHAVEN));
      const fill = dialog.getByRole("checkbox", { name: "Fill in Client name from the record" });
      await fill.click();
      await expect(preview).toContainText("[Client name]");
      await fill.click();
      await expect(preview).toContainText(BELLHAVEN);
      await expectAccessible(page);
      await shot(page, "clauses-2-insert");

      await dialog.getByRole("button", { name: "Insert clause" }).click();
      await expect(dialog).toHaveCount(0);
      const whole = ["1. The invoices are agreed.", `2. ${INTEREST(BELLHAVEN)}`, `3. ${STOPS}`, "4. Each side keeps its costs."];
      await expect.poll(() => numbered(page)).toEqual(whole);
      await expect(body(page)).toBeFocused();
      await shot(page, "clauses-3-inserted");

      // One step to undo, and to do again.
      await page.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => numbered(page)).toEqual(["1. The invoices are agreed.", "2. Each side keeps its costs."]);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect.poll(() => numbered(page)).toEqual(whole);

      // It's in the saved document, still one list.
      await expect.poll(async () => JSON.stringify(await documentContent(id))).toContain(INTEREST(BELLHAVEN));
      const saved = (await documentContent(id)) as TestDocContent;
      expect(saved.content!.filter((node) => node.type === "orderedList")).toHaveLength(1);
    });

    test("puts in one of Spector's from the keyboard, and hears when nothing matches", async ({ page }) => {
      const id = await createTestDocument({ title: `${PREFIX} letter`, matterNumber: CONTRACT.number, owner: "sam", content: doc(p(t("Dear client,"))) });
      await openDocument(page, id);
      await line(page, "Dear client,").click();
      await insertMenu(page, "Clause");
      const dialog = page.getByRole("dialog", { name: "Insert a clause" });
      await page.keyboard.type("no clause says this");
      await expect(dialog.getByText("No clause matches.")).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Insert clause" })).toBeDisabled();
      await dialog.getByRole("combobox", { name: "Clauses" }).fill("limited to this matter");
      await expect(dialog.getByRole("option")).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect(dialog).toHaveCount(0);
      await expect(body(page).locator("h2")).toHaveText("Scope of our work");
      await expect(body(page)).toContainText(BELLHAVEN);
    });

    test("sees it on Agreements' Clauses page, in an agreement's words", async ({ page }) => {
      await page.goto("/agreements/clauses");
      const search = page.getByRole("searchbox", { name: "Search clauses" });
      await expectHydrated(search);
      await search.fill("Interest on late bills");
      const row = page.getByRole("listitem").filter({ hasText: TITLE });
      await row.getByRole("button", { name: new RegExp(TITLE) }).first().click();
      await expect(row).toContainText("Interest runs on every bill");
      await expect(row).toContainText(STOPS);
      await expect(row).not.toContainText(BELLHAVEN);
      await shot(page, "clauses-4-agreements");

      // Changing its words here takes away what only a document has, and the dialog says so.
      await row.getByRole("button", { name: `More for ${TITLE}` }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      const edit = page.getByRole("dialog", { name: "Edit clause" });
      await expect(edit).toContainText("numbering, tables and colors");

      // Saved as it is, it keeps them.
      await expect(edit.getByRole("textbox", { name: "Agreement text" })).toContainText(STOPS);
      await edit.getByRole("button", { name: "Save clause" }).click();
      await expect(edit).toHaveCount(0);
      await row.getByRole("button", { name: `More for ${TITLE}` }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await expect(edit).toContainText("numbering, tables and colors");

      // With other words it's an agreement's text from then on.
      await edit.getByText(STOPS).click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Nothing else stops it.");
      await edit.getByRole("button", { name: "Save clause" }).click();
      await expect(edit).toHaveCount(0);
      await expect(row).toContainText("Nothing else stops it.");
      await row.getByRole("button", { name: `More for ${TITLE}` }).click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await expect(edit).toContainText("Drafts it's already in keep their own text.");
      await expect(edit).not.toContainText("numbering, tables and colors");
    });
  });
});
