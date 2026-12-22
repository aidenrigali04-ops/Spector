import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  markDocumentRemoved,
  saveAs,
  takeLease,
  type TestDocContent,
} from "./docs-support";

/*
 * Comments (Slice 4, Task 20), as Google Docs has them: Insert > Comment (⌘⌥M) on the selection or the word at the
 * cursor, the card beside its text; replies, reactions, Edit; Resolve hides a thread and the comment list reopens
 * it; someone reading while another edits comments too, and the comment stays on its words as the editor's text
 * moves; in a narrow window the comments are a panel; a document in the trash is for reading. Every document a
 * test makes is deleted for good afterwards, its comments with it.
 */

const PREFIX = "Comments spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const PARAS = ["The Tenant shall pay rent monthly.", "The Landlord shall repair the roof."];

const para = (value: string): TestDocContent => ({ type: "paragraph", content: [{ type: "text", text: value }] });
const doc = (...paragraphs: string[]): TestDocContent => ({ type: "doc", content: paragraphs.map(para) });

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const trigger = (page: Page, name: string) =>
  page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name, exact: true });
const margin = (page: Page) => page.getByRole("region", { name: "Comments" });
const card = (page: Page, by = "Dana Okafor") => page.getByRole("article", { name: `Comment by ${by}` });
const highlighted = (page: Page) => body(page).locator("[data-comment]");

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

/**
 * Selects `quote` with the mouse, as someone reading does (a document they can't edit takes no caret): pressed at
 * its first letter, let go after its last.
 */
async function selectText(page: Page, quote: string) {
  const box = await body(page).evaluate((root, q) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(q) ?? -1;
      if (at < 0) continue;
      const rect = (from: number, to: number) => {
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        return range.getBoundingClientRect();
      };
      const first = rect(at, at + 1);
      const last = rect(at + q.length - 1, at + q.length);
      return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
    }
    return null;
  }, quote);
  if (!box) throw new Error(`"${quote}" isn't in the text`);
  await page.mouse.move(box.x1, box.y1);
  await page.mouse.down();
  await page.mouse.move(box.x2, box.y2, { steps: 5 });
  await page.mouse.up();
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
});

test.describe("comments", () => {
  test("⌘⌥M comments on the selection beside it; replies, a reaction, Edit; Resolve, and the list reopens it", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} thread`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await selectText(page, "pay rent");
    await page.keyboard.press(`${MOD}+Alt+KeyM`);
    const box = margin(page).getByRole("textbox", { name: "Comment" });
    await expect(box).toBeFocused();
    await expect(body(page).locator("[data-comment=active]")).toHaveText("pay rent");
    await box.fill("Is the amount in Schedule 2?");
    await page.keyboard.press(`${MOD}+Enter`);
    const thread = card(page);
    await expect(thread).toContainText("Is the amount in Schedule 2?");
    await expect(highlighted(page)).toHaveText("pay rent");

    // The card sits level with its text.
    const text = await highlighted(page).boundingBox();
    const placed = await thread.boundingBox();
    expect(Math.abs(placed!.y - text!.y)).toBeLessThan(24);
    expect(placed!.x).toBeGreaterThan(text!.x);

    // It's kept: after a reload, on the same words.
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect(highlighted(page)).toHaveText("pay rent");
    await expect(card(page)).toContainText("Is the amount in Schedule 2?");

    // The cursor into its text makes it active: a reply, a reaction, an edit.
    await highlighted(page).click();
    const reply = card(page).getByRole("textbox", { name: "Reply to Dana Okafor" });
    await reply.fill("Checked: it is.");
    await card(page).getByRole("button", { name: "Reply", exact: true }).click();
    await expect(card(page)).toContainText("Checked: it is.");
    await card(page).getByRole("button", { name: "Add reaction" }).first().click();
    await page.getByRole("dialog", { name: "Add reaction" }).getByRole("button", { name: "👍" }).click();
    await expect(card(page).getByRole("button", { name: /^👍 1/ })).toHaveAttribute("aria-pressed", "true");
    await card(page).getByRole("button", { name: "More options for this thread" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const edit = card(page).getByRole("textbox", { name: "Edit comment" });
    await edit.fill("Is the amount in Schedule 2? (monthly)");
    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(card(page)).toContainText("(monthly)");
    await expect(card(page)).toContainText("(edited)");
    await expectAccessible(page);

    // Resolve hides it; the comment list's Resolved shows it, and Reopen brings it back.
    await card(page).getByRole("button", { name: "Resolve" }).click();
    await expect(card(page)).toHaveCount(0);
    await expect(highlighted(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Open comment history" }).click();
    const panel = page.getByRole("dialog", { name: "Comments" });
    await panel.getByRole("radio", { name: "Resolved" }).click();
    await expect(panel.getByRole("article", { name: "Comment by Dana Okafor" })).toContainText("Resolved by Dana Okafor");
    await expectAccessible(page);
    await panel.getByRole("button", { name: "Reopen" }).click();
    await panel.getByRole("radio", { name: "Open" }).click();
    await expect(panel.getByRole("article")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(highlighted(page)).toHaveText("pay rent");
    await expect(card(page)).toBeVisible();
  });

  test("an @ lists colleagues; the one mentioned is told, and the notice opens the document at the thread", async ({
    page,
    browser,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} mention`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await selectText(page, "pay rent");
    await page.keyboard.press(`${MOD}+Alt+KeyM`);
    const box = margin(page).getByRole("textbox", { name: "Comment" });
    await expect(box).toBeFocused();
    await box.pressSequentially("Can @Pri");
    const list = page.getByRole("listbox", { name: "Mention a colleague" });
    await expect(list.getByRole("option", { name: "Priya Natarajan" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(box).toHaveValue("Can @Priya Natarajan ");
    await box.pressSequentially("check the amount?");
    await expect(margin(page).getByRole("checkbox", { name: "Assign to Priya Natarajan" })).not.toBeChecked();
    await page.keyboard.press(`${MOD}+Enter`);
    const thread = card(page);
    await expect(thread).toContainText("Can @Priya Natarajan check the amount?");
    await expect(thread.getByText("@Priya Natarajan", { exact: true })).toHaveClass(/text-cta/);
    await expectAccessible(page);

    const priya = await browser.newContext({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });
    try {
      const other = await priya.newPage();
      await other.goto("/docs");
      await other.getByRole("button", { name: /^Notifications/ }).click();
      const notice = other
        .getByRole("dialog", { name: "Notifications" })
        .getByRole("link", { name: new RegExp(`Dana Okafor mentioned you in a comment on ${PREFIX} mention`) });
      await expect(notice).toContainText("“Can @Priya Natarajan check the amount?”");
      await notice.click();
      await expect(other).toHaveURL(new RegExp(`/docs/${id}\\?comment=`));
      await expect(card(other)).toHaveAttribute("data-active", "true");
      await expect(body(other).locator("[data-comment=active]")).toHaveText("pay rent");
    } finally {
      await priya.close();
    }
  });

  test("Assign to gives the thread to the one it mentions, as a task, and they mark it done", async ({
    page,
    browser,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} assign`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await selectText(page, "the roof");
    await page.keyboard.press(`${MOD}+Alt+KeyM`);
    const box = margin(page).getByRole("textbox", { name: "Comment" });
    await box.fill("@Priya Natarajan please redline clause 4.");
    await margin(page).getByRole("checkbox", { name: "Assign to Priya Natarajan" }).check();
    await margin(page).getByRole("button", { name: "Assign", exact: true }).click();
    await expect(card(page)).toContainText("Assigned to Priya Natarajan");

    const priya = await browser.newContext({ storageState: AUTH_STATE.priya, viewport: { width: 1440, height: 900 } });
    try {
      const other = await priya.newPage();
      await other.goto("/docs");
      await other.getByRole("button", { name: /^Notifications/ }).click();
      await expect(
        other
          .getByRole("dialog", { name: "Notifications" })
          .getByRole("link", { name: /Dana Okafor assigned you a task: @Priya Natarajan please redline clause 4\./ }),
      ).toBeVisible();
      await openDocument(other, id);
      const mine = card(other);
      await expect(mine).toContainText("Assigned to you");
      await mine.getByRole("button", { name: "Mark as done" }).click();
      await expect(mine).toHaveCount(0);
    } finally {
      await priya.close();
    }
    await page.reload();
    await expect(body(page)).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  test("with nothing selected it's the word at the cursor; Esc cancels and the text has the keyboard", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} word`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await selectText(page, "Landl");
    // A click in the word leaves the caret there, nothing selected.
    await page.keyboard.press("ArrowRight");
    await trigger(page, "Insert").click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Comment" }).click();
    await expect(body(page).locator("[data-comment=active]")).toHaveText("Landlord");
    const box = margin(page).getByRole("textbox", { name: "Comment" });
    await expect(box).toBeFocused();
    await box.fill("Never mind");
    await page.keyboard.press("Escape");
    await expect(highlighted(page)).toHaveCount(0);
    await expect(body(page)).toBeFocused();
  });

  test("Dana comments while Priya edits; the comment stays on its words as Priya's text moves", async ({
    page,
    browser,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} reading`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await takeLease(id, "priya");
    await openDocument(page, id);
    await expect(page.getByText("Priya Natarajan is editing")).toBeVisible();
    await selectText(page, "the roof");
    await page.keyboard.press(`${MOD}+Alt+KeyM`);
    await margin(page).getByRole("textbox", { name: "Comment" }).fill("Which roof?");
    await page.keyboard.press(`${MOD}+Enter`);
    await expect(card(page)).toContainText("Which roof?");

    // Priya, editing, sees it on the same words, types before them, and her save writes where they are now.
    const priyas = await browser.newContext({ storageState: AUTH_STATE.priya });
    const priya = await priyas.newPage();
    await openDocument(priya, id);
    await expect(highlighted(priya)).toHaveText("the roof");
    await body(priya).click();
    await priya.keyboard.press(`${MOD}+ArrowUp`);
    await priya.keyboard.type("Recital. ");
    await expect(priya.getByText("Saved", { exact: false })).toBeVisible({ timeout: 15_000 });
    await expect(highlighted(priya)).toHaveText("the roof");
    await priyas.close();

    // A newer save elsewhere moves the words again; Dana, reading it afresh, has the comment on them.
    await saveAs(id, "priya", doc("Preamble.", "Recital. " + PARAS[0]!, PARAS[1]!));
    await page.reload();
    await expect(highlighted(page)).toHaveText("the roof");
    await expect(card(page)).toContainText("Which roof?");
  });

  test("in a narrow window the comments are a panel: comment there, Esc closes the @ list only, and its quote goes to the text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 820, height: 900 });
    const id = await createTestDocument({
      title: `${PREFIX} narrow`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await selectText(page, "repair");
    await page.keyboard.press(`${MOD}+Alt+KeyM`);
    const panel = page.getByRole("dialog", { name: "Comments" });
    const box = panel.getByRole("textbox", { name: "Comment" });
    await expect(box).toBeFocused();
    // Esc with the list of colleagues open closes the list, not the panel and what's typed.
    await box.pressSequentially("@Pri");
    const list = page.getByRole("listbox", { name: "Mention a colleague" });
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(box).toHaveValue("@Pri");
    await box.fill("Repair or replace?");
    await page.keyboard.press(`${MOD}+Enter`);
    await expect(panel.getByRole("article", { name: "Comment by Dana Okafor" })).toContainText("Repair or replace?");
    await expect(margin(page)).toHaveCount(0);
    await expectAccessible(page);
    await panel.getByRole("button", { name: /^Go to “repair”/ }).click();
    await expect(panel).toHaveCount(0);
    await expect(highlighted(page)).toHaveText("repair");
    await expect(body(page)).toBeFocused();
  });

  test("a document in the trash shows its comments to read, and takes none", async ({ page }) => {
    const id = await createTestDocument({
      title: `${PREFIX} trash`,
      matterNumber: CONTRACT.number,
      content: doc(...PARAS),
    });
    await openDocument(page, id);
    await selectText(page, "monthly");
    await page.keyboard.press(`${MOD}+Alt+KeyM`);
    await margin(page).getByRole("textbox", { name: "Comment" }).fill("Or quarterly?");
    await page.keyboard.press(`${MOD}+Enter`);
    await expect(card(page)).toContainText("Or quarterly?");
    await markDocumentRemoved(id);
    await page.reload();
    await expect(page.getByText("This document is in the trash.")).toBeVisible();
    await expect(card(page)).toContainText("Or quarterly?");
    await card(page).click();
    await expect(card(page).getByRole("textbox", { name: /Reply/ })).toHaveCount(0);
    await expect(card(page).getByRole("button", { name: "Resolve" })).toHaveCount(0);
    await trigger(page, "Insert").click();
    await expect(page.getByRole("menu").getByRole("menuitem", { name: "Comment" })).toBeDisabled();
  });
});
