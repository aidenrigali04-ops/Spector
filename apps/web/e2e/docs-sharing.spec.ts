import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  ACQUISITION,
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  expectAccessible,
  expectHydrated,
  type Person,
} from "./docs-support";

/*
 * Sharing a document (M4 Slice 5b): Share in the title bar opens Google Docs' Share dialog. Dana adds Sam as a
 * viewer and makes everyone else commenters; Sam then reads with "View only", Priya comments with "Can comment",
 * and neither can type. Sharing never opens a wall: the dialog offers only people who can open the document.
 * Every document is made for its test, on the Bellhaven contract dispute (2026-0001), and starts "Sharing spec:".
 */

const PREFIX = "Sharing spec:";

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const star = (page: Page) => page.getByRole("button", { name: "Star", exact: true });
const shareButton = (page: Page) => page.getByRole("button", { name: "Share", exact: true });
const shareDialog = (page: Page) => page.getByRole("dialog", { name: /^Share “/ });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(star(page));
}

async function asPerson(browser: Browser, who: Person) {
  const context = await browser.newContext({
    storageState: AUTH_STATE[who],
    viewport: { width: 1440, height: 900 },
  });
  return { context, page: await context.newPage() };
}

/** Picks `option` in the dialog's select named `name`. */
async function choose(page: Page, name: string, option: string) {
  await shareDialog(page).getByRole("combobox", { name }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
});

test.describe("sharing", () => {
  test("Dana shares with Sam as a viewer and makes everyone else commenters; Sam reads, Priya comments", async ({
    page,
    browser,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} engagement letter`,
      matterNumber: CONTRACT.number,
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "The fee is due monthly." }] },
        ],
      },
    });
    await openDocument(page, id);
    await shareButton(page).click();
    const dialog = shareDialog(page);
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("listitem").filter({ hasText: "Dana Okafor (you)" }),
    ).toContainText("Owner");
    await expectAccessible(page);

    // Add Sam as a viewer.
    await choose(page, "Add them as", "Viewer");
    await dialog.getByRole("combobox", { name: "Add people" }).fill("Sam");
    await page.getByRole("option", { name: "Sam Reyes" }).click();
    await expect(dialog.getByRole("combobox", { name: "Access for Sam Reyes" })).toHaveText(
      /Viewer/,
    );

    // Everyone else comments.
    await choose(page, "General access", "Commenter");
    await expect(dialog.getByRole("combobox", { name: "General access" })).toHaveText(/Commenter/);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
    // Dana still edits.
    await expect(body(page)).toHaveAttribute("contenteditable", "true");

    const sam = await asPerson(browser, "sam");
    try {
      await openDocument(sam.page, id);
      await expect(sam.page.getByText("View only", { exact: true })).toBeVisible();
      await expect(body(sam.page)).toHaveAttribute("contenteditable", "false");
      await expect(sam.page.getByRole("button", { name: "Mode: Viewing" })).toBeVisible();
      await shareButton(sam.page).click();
      await expect(shareDialog(sam.page)).toContainText(
        "You're a viewer here. Only editors can change who has access.",
      );
      await expect(
        shareDialog(sam.page).getByRole("combobox", { name: "General access" }),
      ).toHaveCount(0);
      await shareDialog(sam.page).getByRole("button", { name: "Done" }).click();
    } finally {
      await sam.context.close();
    }

    const priya = await asPerson(browser, "priya");
    try {
      await openDocument(priya.page, id);
      await expect(priya.page.getByText("Can comment", { exact: true })).toBeVisible();
      await expect(body(priya.page)).toHaveAttribute("contenteditable", "false");
    } finally {
      await priya.context.close();
    }
  });

  test("Sam is made a viewer while typing: the page says so, the words stay to copy, and they're back once Sam can edit", async ({
    page,
    browser,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} made a viewer`,
      matterNumber: CONTRACT.number,
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "The fee is due." }] }] },
    });
    const sam = await asPerson(browser, "sam");
    try {
      await openDocument(sam.page, id);
      await expect(body(sam.page)).toHaveAttribute("contenteditable", "true");
      await body(sam.page).click();
      await sam.page.keyboard.press("End");

      await openDocument(page, id);
      await shareButton(page).click();
      await choose(page, "Add them as", "Viewer");
      await shareDialog(page).getByRole("combobox", { name: "Add people" }).fill("Sam");
      await page.getByRole("option", { name: "Sam Reyes" }).click();
      const access = shareDialog(page).getByRole("combobox", { name: "Access for Sam Reyes" });
      await expect(access).toHaveText(/Viewer/);

      await sam.page.keyboard.type(" Monthly.");
      const notice = sam.page.getByRole("alert").filter({ hasText: "You can view this document now, but not edit it" });
      await expect(notice).toContainText("copy anything you want to keep");
      await expect(body(sam.page)).toHaveAttribute("contenteditable", "false");
      await expect(body(sam.page)).toContainText("The fee is due. Monthly.");
      await expect(sam.page.getByText("View only", { exact: true })).toBeVisible();

      // An editor again: what was typed is offered back.
      await choose(page, "Access for Sam Reyes", "Editor");
      await expect(access).toHaveText(/Editor/);
      sam.page.on("dialog", (ask) => void ask.accept());
      await openDocument(sam.page, id);
      await sam.page.getByRole("region", { name: "Unsaved changes" }).getByRole("button", { name: "Restore" }).click();
      await expect(body(sam.page)).toContainText("The fee is due. Monthly.");
    } finally {
      await sam.context.close();
    }
  });

  test("Add people offers only those who can open the document: on Ridgeway, never Priya", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} walled`,
      matterNumber: ACQUISITION.number,
    });
    await openDocument(page, id);
    await shareButton(page).click();
    const add = shareDialog(page).getByRole("combobox", { name: "Add people" });
    await add.fill("Priya");
    await expect(page.getByText("No one in the firm matches.")).toBeVisible();
    await add.fill("Sam");
    await expect(page.getByRole("option", { name: "Sam Reyes" })).toBeVisible();
    // Esc closes the list first, then the dialog.
    await page.keyboard.press("Escape");
    await expect(shareDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(shareDialog(page)).toBeHidden();
  });
});
