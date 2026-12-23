import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  memberId,
  takeLease,
  type TestDocContent,
} from "./docs-support";

/*
 * Suggesting and Viewing (Slice 4, Task 22), as Google Docs has them: the Mode switch at the end of the menu bar (and View > Mode,
 * ⌘⌥⇧X) turns edits into suggestions in the author's color, each with a card beside its text; Accept and Reject on
 * the card, or every one from Tools > Review suggested edits; suggestions are kept with the document; Viewing reads
 * it with every suggestion accepted and no comments; someone reading sees the suggestions but can't accept them.
 * Every document a test makes is deleted for good afterwards.
 */

const PREFIX = "Suggesting spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const PARAS = ["The Tenant shall pay rent monthly.", "The Landlord shall repair the roof."];

const para = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const text = (value: string, marks?: TestDocContent["marks"]): TestDocContent => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const doc = (...paragraphs: string[]): TestDocContent => ({
  type: "doc",
  content: paragraphs.map((p) => para(text(p))),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const trigger = (page: Page, name: string) =>
  page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name, exact: true });
const margin = (page: Page) => page.getByRole("region", { name: "Comments" });
const card = (page: Page, by = "Dana Okafor") => page.getByRole("article", { name: `Suggestion by ${by}` });
const added = (page: Page) => body(page).locator("ins[data-suggestion]");
const deleted = (page: Page) => body(page).locator("del[data-suggestion]");
const modeButton = (page: Page) => page.getByRole("button", { name: /^Mode: / });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

/** The caret just after `after` in the text, by a click there. */
async function caretAfter(page: Page, after: string) {
  await body(page).evaluate((root, q) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(q) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at + q.length);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      (root as HTMLElement).focus();
      return;
    }
    throw new Error(`"${q}" isn't in the text`);
  }, after);
}

/** Selects `quote` by the keyboard: the caret after it, then Shift+Left over it. */
async function selectText(page: Page, quote: string) {
  await caretAfter(page, quote);
  for (let i = 0; i < quote.length; i++) await page.keyboard.press("Shift+ArrowLeft");
}

async function chooseMode(page: Page, mode: "Editing" | "Suggesting" | "Viewing") {
  await modeButton(page).click();
  await page.getByRole("menuitemradio", { name: mode }).click();
  await expect(modeButton(page)).toHaveAccessibleName(`Mode: ${mode}`);
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
});

test.describe("suggesting", () => {
  test("in Suggesting, typing over words is a replacement with a card beside it; it's kept, and Accept takes it", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} replace`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await chooseMode(page, "Suggesting");
    await selectText(page, "monthly");
    await page.keyboard.type("quarterly");
    await expect(added(page)).toHaveText("quarterly");
    await expect(deleted(page)).toHaveText("monthly");
    const suggestion = card(page);
    await expect(suggestion).toContainText("Replace: “monthly” with “quarterly”");
    await expect(margin(page)).toBeVisible();

    // The card sits level with its text.
    const words = await added(page).boundingBox();
    const placed = await suggestion.boundingBox();
    expect(Math.abs(placed!.y - words!.y)).toBeLessThan(32);
    await expectAccessible(page);

    // Kept with the document: after a reload it's still a suggestion, and the page opens in Editing.
    await expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved", { timeout: 15_000 });
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expectLeaseSettled(page);
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Editing");
    await expect(added(page)).toHaveText("quarterly");
    await card(page).getByRole("button", { name: "Accept suggestion" }).click();
    await expect(added(page)).toHaveCount(0);
    await expect(deleted(page)).toHaveCount(0);
    await expect(body(page)).toContainText("The Tenant shall pay rent quarterly.");
    await expect(card(page)).toHaveCount(0);
  });

  test("⌘⌥⇧X suggests a deletion that Reject takes back; Review suggested edits accepts them all", async ({ page }) => {
    const id = await createTestDocument({
      title: `${PREFIX} review`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await body(page).click();
    await page.keyboard.press(`${MOD}+Alt+Shift+KeyX`);
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Suggesting");
    await selectText(page, " the roof");
    await page.keyboard.press("Backspace");
    await expect(deleted(page)).toHaveText(" the roof");
    await expect(body(page)).toContainText("repair the roof.");
    await expect(card(page)).toContainText("Delete: “the roof”");
    await card(page).getByRole("button", { name: "Reject suggestion" }).click();
    await expect(deleted(page)).toHaveCount(0);
    await expect(body(page)).toContainText("The Landlord shall repair the roof.");

    // Two more, then every one at once.
    await caretAfter(page, "pay rent");
    await page.keyboard.type(" in advance");
    await caretAfter(page, "shall repair");
    await page.keyboard.type(" and maintain");
    await expect(card(page)).toHaveCount(2);
    await trigger(page, "Tools").click();
    await page.getByRole("menuitem", { name: "Review suggested edits" }).click();
    const review = page.getByRole("dialog", { name: "Review suggested edits" });
    await expect(review).toContainText("2 suggested edits.");
    await review.getByRole("button", { name: "Next suggestion" }).click();
    await expect(review).toContainText("1 of 2: Add: “in advance”");
    await review.getByRole("button", { name: "Accept all" }).click();
    await expect(review).toContainText("No suggested edits.");
    await expect(added(page)).toHaveCount(0);
    await expect(body(page)).toContainText("The Tenant shall pay rent in advance monthly.");
    await expect(body(page)).toContainText("The Landlord shall repair and maintain the roof.");
    await page.keyboard.press("Escape");
    await expect(review).toHaveCount(0);
  });

  test("Viewing reads the text with every suggestion accepted and no comments, and can't be edited", async ({ page }) => {
    const priya = await memberId("priya");
    const by = { by: priya, name: "Priya Natarajan" };
    const id = await createTestDocument({
      title: `${PREFIX} viewing`,
      matterNumber: CONTRACT.number,
      content: {
        type: "doc",
        content: [
          para(
            text("The Tenant shall pay rent "),
            text("in advance ", [{ type: "insertion", attrs: { id: "s.mj0aaaa.aaaaaa", ...by } }]),
            text("monthly."),
          ),
          para(
            text("The Landlord shall repair"),
            text(" the roof", [{ type: "deletion", attrs: { id: "s.mj0aaab.aaaaab", ...by } }]),
            text("."),
          ),
          // A whole paragraph suggested out.
          {
            type: "paragraph",
            marks: [{ type: "deletion", attrs: { id: "s.mj0aaac.aaaaac", ...by } }],
            content: [text("Rent is waived.", [{ type: "deletion", attrs: { id: "s.mj0aaac.aaaaac", ...by } }])],
          },
        ],
      },
    });
    await openDocument(page, id);
    await expect(card(page, "Priya Natarajan")).toHaveCount(3);

    await trigger(page, "View").click();
    await page.getByRole("menuitem", { name: "Mode" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Viewing" }).or(page.getByRole("menuitem", { name: "Viewing" })).first().click();
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Viewing");
    await expect(deleted(page).first()).toBeHidden();
    await expect(body(page).getByText("Rent is waived.")).toBeHidden();
    await expect(added(page)).toBeVisible();
    await expect(margin(page)).toHaveCount(0);
    await expect(body(page)).toHaveAttribute("aria-readonly", "true");
    await expect(body(page)).toHaveAttribute("data-mode", "viewing");

    await body(page).click();
    await page.keyboard.press(`${MOD}+Alt+Shift+KeyZ`);
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Editing");
    await expect(deleted(page).first()).toBeVisible();
    await expect(body(page).getByText("Rent is waived.")).toBeVisible();
    await expect(card(page, "Priya Natarajan")).toHaveCount(3);
  });

  test("someone reading while another edits sees the suggestions, without Accept or Reject", async ({ page }) => {
    const priya = await memberId("priya");
    const id = await createTestDocument({
      title: `${PREFIX} reading`,
      matterNumber: CONTRACT.number,
      content: {
        type: "doc",
        content: [
          para(
            text("The Tenant shall pay rent "),
            text("in advance ", [
              { type: "insertion", attrs: { id: "s.mj0aaac.aaaaac", by: priya, name: "Priya Natarajan" } },
            ]),
            text("monthly."),
          ),
        ],
      },
    });
    await takeLease(id, "priya");
    await openDocument(page, id);
    const suggestion = card(page, "Priya Natarajan");
    await expect(suggestion).toContainText("Add: “in advance”");
    await expect(suggestion.getByRole("button", { name: "Accept suggestion" })).toHaveCount(0);
    await expect(suggestion.getByRole("button", { name: "Reject suggestion" })).toHaveCount(0);
  });
});
