import { expect, test, type Page } from "@playwright/test";
import { ACQUISITION, addRecords, AUTH_STATE, deleteReviewTables, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Review tables, filled in by hand (phase 5, slice 1), on local mode's seeded firm. Dana makes a table on the
 * walled Ridgeway acquisition review (2026-0003), adds two questions and two of its records, answers four cells
 * and reloads: the answers are still there. Priya, outside the wall, sees what a missing table shows.
 */

const PREFIX = "RT spec:";
const TABLE = `${PREFIX} diligence`;
let tableUrl = "";

const cell = (page: Page, question: string, document: string) =>
  page.getByRole("button", { name: new RegExp(`^${question}, ${document}: `) });

async function answer(page: Page, question: string, document: string, fill: (page: Page) => Promise<void>) {
  await cell(page, question, document).click();
  await fill(page);
  await expect(page.getByRole("status").filter({ hasText: "Saving" })).toHaveCount(0);
}

test.describe.configure({ mode: "serial" });

test.describe("a review table filled in by hand", () => {
  test.beforeAll(async () => {
    await deleteReviewTables(PREFIX);
    await addRecords(ACQUISITION.number, [`${PREFIX} purchase agreement.pdf`, `${PREFIX} disclosure schedule.pdf`]);
  });
  test.afterAll(async () => {
    await deleteReviewTables(PREFIX);
  });

  test.describe("as Dana", () => {
    test.use({ storageState: AUTH_STATE.dana });

    test("four answers survive a reload", async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 900 });
      await page.goto("/review-tables");
      const make = page.getByRole("button", { name: "New table" });
      await expectHydrated(make);
      await expectAccessible(page);

      await make.click();
      const dialog = page.getByRole("dialog", { name: "New review table" });
      await dialog.getByRole("combobox", { name: "Matter" }).click();
      await page.getByRole("option", { name: ACQUISITION.label }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill(TABLE);
      await dialog.getByRole("button", { name: "Make table" }).click();
      await expect(page).toHaveURL(/\/review-tables\/[0-9a-f-]{36}$/);
      tableUrl = new URL(page.url()).pathname;
      await expect(page.getByRole("heading", { name: TABLE, level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Add a question" })).toBeVisible();

      // Two questions: free text, and yes or no.
      for (const [question, type] of [
        ["Who are the parties?", null],
        ["Change of control clause?", "Yes or no"],
      ] as const) {
        await page.getByRole("button", { name: "Add question" }).click();
        const ask = page.getByRole("dialog", { name: "Add a question" });
        await ask.getByRole("textbox", { name: "Question" }).fill(question);
        if (type) {
          await ask.getByRole("combobox", { name: "Answer type" }).click();
          await page.getByRole("option", { name: type }).click();
        }
        await ask.getByRole("button", { name: "Add question" }).click();
        await expect(ask).toBeHidden();
      }

      // Both records as documents.
      await page.getByRole("button", { name: "Add documents" }).click();
      const add = page.getByRole("dialog", { name: "Add documents" });
      await add.getByRole("checkbox", { name: "Select all" }).click();
      await expect(add.getByRole("checkbox", { checked: false })).toHaveCount(0);
      // Another spec running beside this one can have records on the same matter: only this one's go in.
      const others = add.locator("label").filter({ hasNotText: PREFIX }).filter({ hasNotText: "Select all" });
      for (const other of await others.all()) await other.getByRole("checkbox").click();
      await add.getByRole("button", { name: "Add 2 documents" }).click();
      await expect(add).toBeHidden();
      const grid = page.getByRole("region", { name: `${TABLE}, scrolls sideways` });
      await expect(grid.getByRole("rowheader")).toHaveCount(2);
      await expectAccessible(page);

      const a = `${PREFIX} purchase agreement.pdf`;
      const b = `${PREFIX} disclosure schedule.pdf`;
      await answer(page, "Who are the parties\\?", a, async (p) => {
        await p.getByRole("textbox", { name: `Who are the parties?, ${a}` }).fill("Ridgeway Holdings LLC and Bluefin Corp");
        await p.keyboard.press("Enter");
      });
      await answer(page, "Who are the parties\\?", b, async (p) => {
        await p.getByRole("textbox", { name: `Who are the parties?, ${b}` }).fill("Ridgeway Holdings LLC");
        await p.keyboard.press("Enter");
      });
      await answer(page, "Change of control clause\\?", a, (p) =>
        p.getByRole("combobox", { name: `Change of control clause?, ${a}` }).selectOption("yes").then(() => undefined),
      );
      await answer(page, "Change of control clause\\?", b, (p) =>
        p.getByRole("combobox", { name: `Change of control clause?, ${b}` }).selectOption("no").then(() => undefined),
      );
      await expect(page.getByText("4 answered")).toBeVisible();

      await page.reload();
      await expectHydrated(page.getByRole("button", { name: "Add documents" }));
      await expect(cell(page, "Who are the parties\\?", a)).toContainText("Ridgeway Holdings LLC and Bluefin Corp");
      await expect(cell(page, "Who are the parties\\?", b)).toContainText("Ridgeway Holdings LLC");
      await expect(cell(page, "Change of control clause\\?", a)).toContainText("Yes");
      await expect(cell(page, "Change of control clause\\?", b)).toContainText("No");
      await expect(cell(page, "Change of control clause\\?", a)).toContainText("Answered by Dana Okafor");
      await expect(page.getByText("4 answered")).toBeVisible();
      await expectAccessible(page);
    });
  });

  test.describe("as Priya, outside the wall", () => {
    test.use({ storageState: AUTH_STATE.priya });

    test("the table doesn't exist", async ({ page }) => {
      expect(tableUrl).not.toBe("");
      await page.goto("/review-tables");
      await expectHydrated(page.getByRole("button", { name: "New table" }));
      await expect(page.getByRole("link", { name: TABLE })).toHaveCount(0);
      // The page streams, so the status is set before the wall is read: what it shows is compared instead.
      const shown = async (path: string) => {
        await page.goto(path);
        await expect(page.getByText("This page doesn't exist.")).toBeVisible();
        return page.getByRole("main").innerText();
      };
      const behindWall = await shown(tableUrl);
      expect(behindWall).not.toContain(TABLE);
      expect(behindWall).toBe(await shown("/review-tables/00000000-0000-4000-8000-000000000000"));
    });
  });
});
