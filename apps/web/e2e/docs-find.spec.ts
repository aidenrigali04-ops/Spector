import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentRow,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  tabTo,
  type TestDocContent,
} from "./docs-support";

/*
 * Google Docs' find (⌘F) and Edit > Find and replace (⌘⇧H). The box at the top right of the page
 * highlights every match as it's typed and says "2 of 4"; Enter and Shift+Enter, Next and Previous go
 * round them; Escape closes it with the match selected. Finding never changes the document. The
 * dialog replaces one match or all of them (one undo step), plainly or by a regular expression with
 * $1, with Match case. A document in the trash can be searched but not changed: Replace says why.
 * Every document a test changes is made for it.
 */

const PREFIX = "Find spec:";
const MAC = process.platform === "darwin";
/** Find and replace: ⌘⇧H on a Mac, Ctrl+H elsewhere. */
const REPLACE_KEY = MAC ? "Meta+Shift+h" : "Control+h";

const lines = (...text: string[]): TestDocContent => ({
  type: "doc",
  content: text.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});

/** "breach" four times, whatever the case: "1 of 4". */
const NOTICE = lines(
  "Notice of breach to the buyer.",
  "The buyer may cure the Breach within ten days.",
  "A breach not cured ends the agreement.",
  "Breaching parties pay costs.",
);

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
const findBox = (page: Page) => page.getByRole("search", { name: "Find" });
const findInput = (page: Page) => findBox(page).getByRole("textbox", { name: "Find in document" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Find and replace" });
const field = (page: Page, name: "Find" | "Replace with") =>
  dialog(page).getByRole("textbox", { name, exact: true });
/** "2 of 4", beside the query. */
const countIn = (within: Locator) => within.getByRole("status");
/** The text by its element: a dialog open over it hides it from the accessibility tree, not from view. */
const text = (page: Page) => page.locator('[aria-label="Document text"]');
const highlights = (page: Page) => text(page).locator("[data-find]");
const current = (page: Page) => text(page).locator('[data-find="current"]');
const paragraphs = (page: Page) => text(page).locator("p");

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(page.getByRole("button", { name: "Star", exact: true }));
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await expectLeaseSettled(page);
  // The cursor at the start of the text, where find starts from.
  await paragraphs(page)
    .first()
    .click({ position: { x: 1, y: 4 } });
  await expect(body(page)).toBeFocused();
}

type EditorDom = HTMLElement & {
  editor?: {
    state: {
      selection: { from: number; to: number };
      doc: { textBetween: (from: number, to: number) => string };
    };
  };
};

/** What's selected in the text, as the editor has it. */
const selected = (page: Page) =>
  page.evaluate(() => {
    const state = document.querySelector<EditorDom>('[aria-label="Document text"]')?.editor?.state;
    return state ? state.doc.textBetween(state.selection.from, state.selection.to) : null;
  });

/** Counts the document's saves from here on. */
function countSaves(page: Page) {
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && (request.postData() ?? "").includes('"revision"'))
      saves.push(request.url());
  });
  return saves;
}

test.describe("find and replace, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  const make = async (title: string, content: TestDocContent, removed = false) => {
    const id = await createTestDocument({
      title: `${PREFIX} ${title}`,
      matterNumber: CONTRACT.number,
      content,
      removed,
    });
    made.push(id);
    return id;
  };
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("⌘F finds every match as it's typed, goes round them, and closes on the match without changing the document", async ({
    page,
  }) => {
    const id = await make("find", NOTICE);
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");
    const saves = countSaves(page);

    await expect(body(page)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(findBox(page)).toBeVisible();
    await expect(findInput(page)).toBeFocused();
    await page.keyboard.type("breach");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    await expect(highlights(page)).toHaveText(["breach", "Breach", "breach", "Breach"]);
    await expect(current(page)).toHaveText("breach");
    await expect(paragraphs(page).nth(0).locator('[data-find="current"]')).toHaveCount(1);
    await expectAccessible(page);

    // Enter, Shift+Enter, and round from the last to the first.
    await page.keyboard.press("Enter");
    await expect(countIn(findBox(page))).toHaveText("2 of 4");
    await expect(paragraphs(page).nth(1).locator('[data-find="current"]')).toHaveText("Breach");
    await page.keyboard.press("Shift+Enter");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    await page.keyboard.press("Shift+Enter");
    await expect(countIn(findBox(page))).toHaveText("4 of 4");
    await page.keyboard.press("Enter");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    // Next and Previous, from the keyboard: Tab from the query.
    await page.keyboard.press("Tab");
    await expect(findBox(page).getByRole("button", { name: "Previous" })).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(countIn(findBox(page))).toHaveText("2 of 4");
    await page.keyboard.press("Enter");
    await expect(countIn(findBox(page))).toHaveText("3 of 4");

    // A query with no match, then none at all.
    await findInput(page).fill("indemnity");
    await expect(countIn(findBox(page))).toHaveText("0 of 0");
    await expect(highlights(page)).toHaveCount(0);
    await expect(findBox(page).getByRole("button", { name: "Next" })).toBeDisabled();
    await findInput(page).fill("");
    await expect(countIn(findBox(page))).toHaveText("");
    await findInput(page).fill("breach");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    await page.keyboard.press("Enter");

    // Escape: the box closes, the highlights go, and the match is selected in the text.
    await page.keyboard.press("Escape");
    await expect(findBox(page)).toHaveCount(0);
    await expect(highlights(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    expect(await selected(page)).toBe("Breach");

    // ⌘F again starts from the selection; Close (the ×) closes it too.
    await page.keyboard.press("ControlOrMeta+f");
    await expect(findInput(page)).toHaveValue("Breach");
    await expect(countIn(findBox(page))).toHaveText("2 of 4");
    await findBox(page).getByRole("button", { name: "Close" }).click();
    await expect(findBox(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();

    // Finding never changed the document: nothing to save, nothing saved.
    await expect(status(page)).toHaveText("Saved");
    await page.waitForTimeout(1_200); // longer than the editor waits before saving
    expect(saves).toEqual([]);
    expect((await documentRow(id)).revision).toBe(0);
  });

  test("⌘⇧H replaces one match, then all of them as one undo step, and the change is saved", async ({
    page,
  }) => {
    const id = await make("replace", NOTICE);
    await openDocument(page, id);

    // From the find box, with its query.
    await page.keyboard.press("ControlOrMeta+f");
    await page.keyboard.type("breach");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    await page.keyboard.press(REPLACE_KEY);
    await expect(dialog(page)).toBeVisible();
    await expect(findBox(page)).toHaveCount(0);
    await expect(field(page, "Find")).toBeFocused();
    await expect(field(page, "Find")).toHaveValue("breach");
    await expect(countIn(dialog(page))).toHaveText("1 of 4");
    await expect(highlights(page)).toHaveCount(4);
    await expectAccessible(page);

    // By keyboard: Tab to Replace with, type, then Tab along to Replace.
    await page.keyboard.press("Tab");
    await expect(field(page, "Replace with")).toBeFocused();
    await page.keyboard.type("default");
    const replace = dialog(page).getByRole("button", { name: "Replace", exact: true });
    await tabTo(page, replace);
    await page.keyboard.press("Enter");
    await expect(paragraphs(page).nth(0)).toHaveText("Notice of default to the buyer.");
    await expect(countIn(dialog(page))).toHaveText("1 of 3");
    await expect(paragraphs(page).nth(1).locator('[data-find="current"]')).toHaveText("Breach");
    await expect(replace).toBeFocused();

    // Replace all: every match, a notice of how many, and nothing left to replace.
    const replaceAll = dialog(page).getByRole("button", { name: "Replace all" });
    await page.keyboard.press("Tab");
    await expect(replaceAll).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Replaced 3 matches")).toBeVisible();
    await expect(paragraphs(page)).toHaveText([
      "Notice of default to the buyer.",
      "The buyer may cure the default within ten days.",
      "A default not cured ends the agreement.",
      "defaulting parties pay costs.",
    ]);
    await expect(countIn(dialog(page))).toHaveText("0 of 0");
    await expect(replaceAll).toHaveAttribute("aria-disabled", "true");
    await expect(replaceAll).toBeFocused();
    await expectAccessible(page);

    // Escape closes it, back to the text; one undo takes back all three, and only them.
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(paragraphs(page)).toHaveText([
      "Notice of default to the buyer.",
      "The buyer may cure the Breach within ten days.",
      "A breach not cured ends the agreement.",
      "Breaching parties pay costs.",
    ]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(paragraphs(page).nth(0)).toHaveText("Notice of breach to the buyer.");
    await page.keyboard.press(MAC ? "Meta+Shift+z" : "Control+y");
    await expect(paragraphs(page).nth(0)).toHaveText("Notice of default to the buyer.");

    await expect(status(page)).toHaveText("Saved");
    await page.reload();
    await expect(paragraphs(page)).toHaveText([
      "Notice of default to the buyer.",
      "The buyer may cure the Breach within ten days.",
      "A breach not cured ends the agreement.",
      "Breaching parties pay costs.",
    ]);
  });

  test("Match case, and regular expressions: $1 in the replacement, an invalid one, and one that matches nothing", async ({
    page,
  }) => {
    const id = await make(
      "regex",
      lines(
        "Smith v. Jones was decided first.",
        "Then came Doe v. Roe.",
        ...NOTICE.content!.map((p) => p.content![0]!.text!),
      ),
    );
    await openDocument(page, id);
    await page.keyboard.press(REPLACE_KEY);
    await expect(dialog(page)).toBeVisible();
    await expect(field(page, "Find")).toBeFocused();

    // Match case: "breach" twice, not "Breach".
    await page.keyboard.type("breach");
    await expect(countIn(dialog(page))).toHaveText("1 of 4");
    await dialog(page).getByRole("checkbox", { name: "Match case" }).click();
    await expect(countIn(dialog(page))).toHaveText("1 of 2");
    await expect(highlights(page)).toHaveText(["breach", "breach"]);
    await dialog(page).getByRole("checkbox", { name: "Match case" }).click();
    await expect(countIn(dialog(page))).toHaveText("1 of 4");

    // A regular expression, its groups swapped by $2 v. $1.
    await dialog(page).getByRole("checkbox", { name: "Use regular expressions" }).click();
    await field(page, "Find").fill("(\\w+) v\\. (\\w+)");
    await expect(countIn(dialog(page))).toHaveText("1 of 2");
    await expect(highlights(page)).toHaveText(["Smith v. Jones", "Doe v. Roe"]);
    await field(page, "Replace with").fill("$2 v. $1");
    await dialog(page).getByRole("button", { name: "Replace all" }).click();
    await expect(page.getByText("Replaced 2 matches")).toBeVisible();
    await expect(paragraphs(page).nth(0)).toHaveText("Jones v. Smith was decided first.");
    await expect(paragraphs(page).nth(1)).toHaveText("Then came Roe v. Doe.");

    // An invalid expression says so, and there's nothing to replace.
    await field(page, "Find").fill("(");
    await expect(countIn(dialog(page))).toHaveText("Invalid expression");
    await expect(field(page, "Find")).toHaveAttribute("aria-invalid", "true");
    await expect(highlights(page)).toHaveCount(0);
    await expect(dialog(page).getByRole("button", { name: "Replace all" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expectAccessible(page);
    // An expression that only matches nothing (the start of a line) finds nothing, and doesn't hang.
    await field(page, "Find").fill("^");
    await expect(countIn(dialog(page))).toHaveText("0 of 0");
    await field(page, "Find").fill("^A \\w+");
    await expect(highlights(page)).toHaveText(["A breach"]);
    await dialog(page).getByRole("checkbox", { name: "Match case" }).click();
    await expect(highlights(page)).toHaveText(["A breach"]);

    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(status(page)).toHaveText("Saved");
    await expect
      .poll(async () => (await documentRow(id)).body_text)
      .toContain("Jones v. Smith was decided first.");

    // The options ended with the dialog: ⌘F searches plain text, ignoring case, and doesn't start
    // from the expression.
    await paragraphs(page)
      .first()
      .click({ position: { x: 1, y: 4 } });
    await page.keyboard.press("ControlOrMeta+f");
    await expect(findInput(page)).toHaveValue("");
    await page.keyboard.type("breach");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    await findInput(page).fill("v.");
    await expect(highlights(page)).toHaveText(["v.", "v."]);
    await page.keyboard.press("Escape");
    // And Find and replace opens on plain text again.
    await page.keyboard.press(REPLACE_KEY);
    await expect(dialog(page).getByRole("checkbox", { name: "Match case" })).not.toBeChecked();
    await expect(
      dialog(page).getByRole("checkbox", { name: "Use regular expressions" }),
    ).not.toBeChecked();
    await expect(field(page, "Find")).toHaveValue("v.");
  });

  test("a document in the trash can be searched but not changed: Replace says why", async ({
    page,
  }) => {
    const id = await make("trash", NOTICE, true);
    await page.goto(`/docs/${id}`);
    const trash = page.getByRole("region", { name: "In the trash" });
    await expect(trash).toBeVisible();
    await expectHydrated(trash.getByRole("button", { name: "Restore" }));
    await body(page).click();

    await page.keyboard.press("ControlOrMeta+f");
    await expect(findBox(page)).toBeVisible();
    await page.keyboard.type("breach");
    await expect(countIn(findBox(page))).toHaveText("1 of 4");
    await page.keyboard.press("Enter");
    await expect(countIn(findBox(page))).toHaveText("2 of 4");

    await page.keyboard.press(REPLACE_KEY);
    await expect(dialog(page)).toBeVisible();
    await expect(countIn(dialog(page))).toHaveText("2 of 4");
    await field(page, "Replace with").fill("default");
    const reason = "This document is in the trash. Restore it to make changes.";
    for (const name of ["Replace", "Replace all"]) {
      const button = dialog(page).getByRole("button", { name, exact: true });
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await button.focus();
      await expect(button).toHaveAccessibleDescription(reason);
      await page.keyboard.press("Enter");
    }
    await expect(paragraphs(page).nth(0)).toHaveText("Notice of breach to the buyer.");
    await expect(countIn(dialog(page))).toHaveText("2 of 4");
    await expectAccessible(page);

    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    expect(await selected(page)).toBe("Breach");
    expect((await documentRow(id)).revision).toBe(0);
  });
});
