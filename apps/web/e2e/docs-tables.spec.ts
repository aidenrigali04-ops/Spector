import { expect, test, type Page } from "@playwright/test";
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
 * Tables (Task 15): Insert > Table's grid picker by keyboard (the size said as it grows, Enter puts it
 * in), Tab and Shift+Tab through the cells and Tab in the last adding a row; Format > Table's rows and
 * columns, merging and the header row, its items saying why they're off outside a table; a column's
 * border dragged wider; find reaching a cell's text; all of it kept over a reload; and axe with the
 * picker open. Every document a test changes is made for it.
 */

const PREFIX = "Tables spec:";
const MAC = process.platform === "darwin";
/** To a paragraph's end: on a Mac, End goes to the document's end and ⌃E is the editor's own key for it. */
const LINE_END = MAC ? "Control+e" : "End";

const para = (text: string): TestDocContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const table = (...rows: string[][]): TestDocContent => ({
  type: "table",
  content: rows.map((cells) => ({
    type: "tableRow",
    content: cells.map((text) => ({ type: "tableCell", content: [para(text)] })),
  })),
});
const doc = (...content: TestDocContent[]): TestDocContent => ({ type: "doc", content });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const menubar = (page: Page) => page.getByRole("menubar", { name: "Menus" });
const trigger = (page: Page, name: string) =>
  menubar(page).getByRole("menuitem", { name, exact: true });
/** An item in whatever menu is open, by its name: a command, a toggle or a submenu. */
const item = (page: Page, name: string) => {
  const menus = page.getByRole("menu");
  return menus
    .getByRole("menuitem", { name, exact: true })
    .or(menus.getByRole("menuitemcheckbox", { name, exact: true }))
    .first();
};
const focused = (page: Page) => page.locator(":focus");
const picker = (page: Page) => page.getByRole("dialog", { name: "Insert table" });
const cell = (page: Page, text: string) => body(page).locator("td, th", { hasText: text }).first();
const findBox = (page: Page) => page.getByRole("search", { name: "Find" });

/** The first table as its text, row by row. */
const grid = (page: Page) =>
  body(page)
    .locator("table")
    .first()
    .evaluate((t) =>
      [...t.querySelectorAll("tr")].map((tr) =>
        [...tr.querySelectorAll("td, th")].map((c) => c.textContent ?? ""),
      ),
    );

type EditorDom = HTMLElement & {
  editor?: {
    state: {
      selection: { from: number; to: number };
      doc: { textBetween: (from: number, to: number) => string };
    };
  };
};

/** What's selected in the text, as the editor has it. */
const selectedText = (page: Page) =>
  page.evaluate(() => {
    const state = document.querySelector<EditorDom>('[aria-label="Document text"]')?.editor?.state;
    return state ? state.doc.textBetween(state.selection.from, state.selection.to) : null;
  });

/** The stored document's first table: each row's cells, with their type and attrs. */
async function storedTable(id: string) {
  const content = (await documentContent(id)) as TestDocContent;
  const found = (content.content ?? []).find((n) => n.type === "table");
  return (found?.content ?? []).map((row) =>
    (row.content ?? []).map((c) => ({ type: c.type, attrs: c.attrs ?? {} })),
  );
}

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "Format"));
  await expectLeaseSettled(page);
}

/** Moves the keyboard by a key, waiting until it moved, as a person's next press would. */
async function rove(page: Page, key: string) {
  type Marked = Window & { roveFrom?: Element | null };
  await page.evaluate(() => void ((window as Marked).roveFrom = document.activeElement));
  await page.keyboard.press(key);
  await page.waitForFunction(() => document.activeElement !== (window as Marked).roveFrom);
}

/** The caret at the end of a cell's or paragraph's text. */
async function caretAfter(page: Page, text: string) {
  await body(page).locator(":is(p, td, th)", { hasText: text }).last().click();
  await page.keyboard.press(LINE_END);
}

/**
 * Drags the right border of the cell `box` is `by` px to the right, as a person does: onto the border
 * until the handle shows, then across.
 */
async function dragBorder(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
  by: number,
) {
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.move(box.x + box.width - 2, y, { steps: 4 });
  await expect(body(page).locator(".column-resize-handle").first()).toBeAttached();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2 + by, y, { steps: 8 });
  await page.mouse.up();
}

/** Format > Table > `name`, by pointer. */
async function tableMenu(page: Page, name: string) {
  await trigger(page, "Format").click();
  await item(page, "Table").click();
  await item(page, name).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

test.describe("tables, as Dana Okafor", () => {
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

  test("Insert > Table by keyboard puts in a 3 × 4 table; Tab and Shift+Tab move through its cells, and Tab in the last adds a row", async ({
    page,
  }) => {
    const id = await make("insert", doc(para("Schedule A"), para("Signed.")));
    await openDocument(page, id);
    await caretAfter(page, "Schedule A");
    await page.keyboard.press("Enter");

    // Insert > Table, from the keyboard.
    await page.keyboard.press(MAC ? "Control+Alt+i" : "Alt+i");
    await expect(page.getByRole("menu", { name: "Insert", exact: true })).toBeVisible();
    await rove(page, "t");
    await expect(focused(page)).toHaveAccessibleName("Table");
    await page.keyboard.press("Enter");

    // The picker: one tab stop at 1 × 1, the arrows grow it, and the size is said as it changes.
    await expect(picker(page)).toBeVisible();
    const sizes = picker(page).getByRole("grid", { name: "Table size" });
    await expect(focused(page)).toHaveAccessibleName("1 × 1");
    await expectAccessible(page);
    for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown", "ArrowDown"])
      await rove(page, key);
    await expect(focused(page)).toHaveAccessibleName("3 × 4");
    await expect(picker(page).getByText("3 × 4", { exact: true })).toHaveAttribute(
      "aria-live",
      "polite",
    );
    await expect(sizes.locator('[aria-selected="true"]')).toHaveCount(12);
    await page.keyboard.press("Enter");

    // In at the caret, three columns by four rows, and the caret in its first cell.
    await expect(picker(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await expect.poll(() => grid(page)).toEqual(Array.from({ length: 4 }, () => ["", "", ""]));
    const typed: string[][] = [];
    for (let r = 1; r <= 4; r++) {
      typed.push([]);
      for (let c = 1; c <= 3; c++) {
        await page.keyboard.type(`R${r}C${c}`);
        typed[r - 1]!.push(`R${r}C${c}`);
        if (r < 4 || c < 3) await page.keyboard.press("Tab");
      }
    }
    await expect.poll(() => grid(page)).toEqual(typed);

    // Tab in the last cell adds a row; Shift+Tab goes back a cell, its text selected as in Google Docs.
    await page.keyboard.press("Tab");
    await page.keyboard.type("Added");
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => selectedText(page)).toBe("R4C3");
    await page.keyboard.press(LINE_END);
    await page.keyboard.type("!");
    await expect
      .poll(() => grid(page))
      .toEqual([...typed.slice(0, 3), ["R4C1", "R4C2", "R4C3!"], ["Added", "", ""]]);
    await expect(body(page).locator("p", { hasText: "Schedule A" })).toBeVisible();
    await expect(body(page).locator("p", { hasText: "Signed." })).toBeVisible();

    // Saved as a table, and drawn the same after a reload.
    await expect.poll(async () => (await storedTable(id)).length).toBe(5);
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect
      .poll(() => grid(page))
      .toEqual([...typed.slice(0, 3), ["R4C1", "R4C2", "R4C3!"], ["Added", "", ""]]);
  });

  test("Format > Table adds and deletes rows and columns, merges cells and makes a header row; a column's border drags wider within the text; a reload keeps it", async ({
    page,
  }) => {
    const id = await make(
      "format",
      doc(
        para("Fees"),
        table(["A1", "B1", "C1"], ["A2", "B2", "C2"], ["A3", "B3", "C3"]),
        para("End."),
      ),
    );
    await openDocument(page, id);

    // Rows and columns, beside the caret's cell.
    await caretAfter(page, "B2");
    await tableMenu(page, "Insert row below");
    await expect
      .poll(() => grid(page))
      .toEqual([
        ["A1", "B1", "C1"],
        ["A2", "B2", "C2"],
        ["", "", ""],
        ["A3", "B3", "C3"],
      ]);
    await tableMenu(page, "Insert column left");
    await expect
      .poll(() => grid(page))
      .toEqual([
        ["A1", "", "B1", "C1"],
        ["A2", "", "B2", "C2"],
        ["", "", "", ""],
        ["A3", "", "B3", "C3"],
      ]);
    await caretAfter(page, "A3");
    await tableMenu(page, "Delete row");
    await caretAfter(page, "A1");
    await page.keyboard.press("Tab");
    await tableMenu(page, "Delete column");
    await expect
      .poll(() => grid(page))
      .toEqual([
        ["A1", "B1", "C1"],
        ["A2", "B2", "C2"],
        ["", "", ""],
      ]);
    // The columns as drawn follow: no empty one is left beside the cells.
    await expect(body(page).locator("table").first().locator("colgroup > col")).toHaveCount(3);

    // Two cells selected by keyboard, then merged; then split again.
    await caretAfter(page, "A2");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(body(page).locator(".selectedCell")).toHaveCount(2);
    await tableMenu(page, "Merge cells");
    await expect(body(page).locator("tr").nth(1).locator("td")).toHaveCount(2);
    await expect(body(page).locator("tr").nth(1).locator("td").first()).toHaveAttribute(
      "colspan",
      "2",
    );
    await tableMenu(page, "Unmerge cells");
    await expect(body(page).locator("tr").nth(1).locator("td")).toHaveCount(3);
    // Split, the two cells stay selected: merged again, they stay merged for the reload.
    await expect(body(page).locator(".selectedCell")).toHaveCount(2);
    await tableMenu(page, "Merge cells");
    await expect(body(page).locator("tr").nth(1).locator("td")).toHaveCount(2);

    // The header row: the first row's cells become headers, wherever the caret is.
    await caretAfter(page, "C1");
    await tableMenu(page, "Header row");
    await expect(body(page).locator("tr").first().locator("th")).toHaveText(["A1", "B1", "C1"]);
    await trigger(page, "Format").click();
    await item(page, "Table").click();
    await expect(item(page, "Header row")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // A column's right border, dragged 80px wider: the next column gives the width, as in Google Docs.
    const first = cell(page, "A1");
    const second = cell(page, "B1");
    const text = (await body(page).boundingBox())!;
    const tableBox = () => body(page).locator("table").first().boundingBox();
    const before = (await first.boundingBox())!;
    const secondBefore = (await second.boundingBox())!.width;
    await dragBorder(page, before, 80);
    await expect
      .poll(async () => Math.round((await first.boundingBox())!.width - before.width))
      .toBeGreaterThanOrEqual(70);
    await expect
      .poll(async () => Math.round(secondBefore - (await second.boundingBox())!.width))
      .toBeGreaterThanOrEqual(70);
    // The next one moves with the border while it's dragged, not only on release.
    const held = (await first.boundingBox())!;
    const grip = held.x + held.width - 2;
    await page.mouse.move(held.x + 10, held.y + held.height / 2);
    await page.mouse.move(grip, held.y + held.height / 2, { steps: 4 });
    await expect(body(page).locator(".column-resize-handle").first()).toBeAttached();
    await page.mouse.down();
    await page.mouse.move(grip - 30, held.y + held.height / 2, { steps: 6 });
    const dragged = (await first.boundingBox())!;
    const beside = (await second.boundingBox())!;
    expect(Math.abs(held.width - dragged.width - 30)).toBeLessThan(6);
    expect(Math.abs(beside.x - (dragged.x + dragged.width))).toBeLessThan(2);
    expect(Math.abs((await tableBox())!.width - text.width)).toBeLessThan(2);
    await page.mouse.move(grip, held.y + held.height / 2, { steps: 6 });
    await page.mouse.up();
    // The table is still the text's width: it never runs into the margin.
    expect(Math.abs((await tableBox())!.width - text.width)).toBeLessThan(2);

    // The table's right edge, dragged far past the page: it stops at the text's edge.
    await dragBorder(page, (await cell(page, "C1").boundingBox())!, 400);
    await expect
      .poll(async () => {
        const box = (await tableBox())!;
        return Math.round(box.x + box.width - (text.x + text.width));
      })
      .toBeLessThanOrEqual(1);

    // All of it saved, and the same after a reload.
    await expect
      .poll(async () => {
        const rows = await storedTable(id);
        return {
          header: rows[0]?.map((c) => c.type),
          merged: rows[1]?.[0]?.attrs.colspan,
          width: Array.isArray(rows[0]?.[0]?.attrs.colwidth),
        };
      })
      .toEqual({ header: ["tableHeader", "tableHeader", "tableHeader"], merged: 2, width: true });
    const widened = (await first.boundingBox())!.width;
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect(body(page).locator("tr").first().locator("th")).toHaveText(["A1", "B1", "C1"]);
    await expect(body(page).locator("tr").nth(1).locator("td").first()).toHaveAttribute(
      "colspan",
      "2",
    );
    await expect
      .poll(async () => Math.abs((await cell(page, "A1").boundingBox())!.width - widened))
      .toBeLessThan(2);
  });

  test("outside a table Format > Table's items say why they're off, and find reaches a cell's text", async ({
    page,
  }) => {
    const id = await make(
      "find",
      doc(
        para("The cap is set out in the schedule."),
        table(["Head", "Amount"], ["Indemnity cap", "$250,000"]),
      ),
    );
    await openDocument(page, id);

    await caretAfter(page, "The cap is set out");
    await trigger(page, "Format").click();
    await item(page, "Table").click();
    const off = item(page, "Insert row above");
    await expect(off).toHaveAttribute("aria-disabled", "true");
    await expect(off).toHaveAccessibleDescription("Not in a table");
    await expect(item(page, "Merge cells")).toHaveAccessibleDescription("Not in a table");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    await caretAfter(page, "The cap is set out");
    await page.keyboard.press("ControlOrMeta+f");
    await expect(findBox(page)).toBeVisible();
    await page.keyboard.type("indemnity cap");
    await expect(findBox(page).getByRole("status")).toHaveText("1 of 1");
    await expect(body(page).locator("td [data-find]")).toHaveText("Indemnity cap");
  });
});
