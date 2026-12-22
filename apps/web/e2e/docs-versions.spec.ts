import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocumentsTitledLike,
  documentRow,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  type TestDocContent,
} from "./docs-support";

/*
 * Version history (Slice 5), as Google Docs has it: File > Version history (and the title bar's clock, ⌘⌥⇧H) covers
 * the window with the version on its sheet and the versions down the right, grouped by day; one stretch of one
 * person's editing is one version; Show changes compares a version with the one before it; a version is named from
 * File > Version history > Name current version or its ⋮ menu, and Only show named versions narrows the list;
 * Restore this version puts its text back as a new version, which Undo takes back. Every document a test makes is
 * deleted for good afterwards.
 */

const PREFIX = "Versions spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const ORIGINAL = ["The Tenant shall pay rent monthly.", "The Landlord shall repair the roof."];
const ADDED = " Rent is due on the first.";

const doc = (...paragraphs: string[]): TestDocContent => ({
  type: "doc",
  content: paragraphs.map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] })),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const trigger = (page: Page, name: string) =>
  page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name, exact: true });
const history = (page: Page) => page.getByRole("dialog");
const list = (page: Page) => page.getByRole("complementary", { name: "Versions" });
const versionButtons = (page: Page) => list(page).locator("button[data-version]");
const preview = (page: Page) => page.getByRole("textbox", { name: "Version text" });
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved", {
    timeout: 15_000,
  });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

/** Types `words` at the end of the first paragraph, and waits for it to save. */
async function typeAtEndOfFirst(page: Page, words: string) {
  await body(page).locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(words);
  await saved(page);
}

async function fileVersionHistory(
  page: Page,
  item: "Name current version" | "See version history",
) {
  await trigger(page, "File").click();
  await page.getByRole("menuitem", { name: "Version history" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

test.afterAll(async () => {
  await deleteDocumentsTitledLike(PREFIX);
});

test.describe("version history", () => {
  test("lists each stretch of editing, shows a version and its changes, and restores one as a new version", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} restore`,
      matterNumber: CONTRACT.number,
      content: doc(...ORIGINAL),
    });
    await openDocument(page, id);
    await typeAtEndOfFirst(page, ADDED);

    await fileVersionHistory(page, "See version history");
    await expect(history(page)).toBeVisible();
    await expect(versionButtons(page)).toHaveCount(2);
    // Newest first: Dana's, the current version, then the document as it was made.
    await expect(versionButtons(page).first()).toContainText("Current version");
    await expect(versionButtons(page).first()).toContainText("Dana Okafor");
    await expect(versionButtons(page).first()).toHaveAttribute("aria-current", "true");
    await expect(list(page).getByRole("heading", { name: "Today" })).toBeVisible();
    await expect(preview(page)).toContainText(`${ORIGINAL[0]}${ADDED}`);
    // The current version has nothing to restore.
    await expect(page.getByRole("button", { name: "Restore this version" })).toHaveCount(0);
    await expectAccessible(page);

    // Show changes: Dana's words, against the version before.
    await page.getByRole("combobox", { name: "Show changes" }).click();
    await page.getByRole("option", { name: "With the version before" }).click();
    const changes = page.locator("[data-version-changes]");
    await expect(changes.locator("ins")).toHaveText(ADDED.trimStart());
    await expect(changes.locator("del")).toHaveCount(0);
    await expect(page.getByText("6 words added, 0 words removed.")).toBeVisible();
    await page.getByRole("combobox", { name: "Show changes" }).click();
    await page.getByRole("option", { name: "Off" }).click();

    // ↓ moves to the older version, which reads as the document was made.
    await versionButtons(page).first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(versionButtons(page).nth(1)).toHaveAttribute("aria-current", "true");
    await expect(versionButtons(page).nth(1)).toBeFocused();
    await expect(preview(page)).toHaveText(ORIGINAL.join(""));
    await expect(preview(page)).not.toContainText(ADDED.trim());

    await page.getByRole("button", { name: "Restore this version" }).click();
    const confirm = page.getByRole("dialog", { name: "Restore this version?" });
    await confirm.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(history(page)).toHaveCount(0);
    await expect(page.getByText(/^Restored the version from /)).toBeVisible();
    await expect(body(page).locator("p").first()).toHaveText(ORIGINAL[0]!);
    await expect
      .poll(async () => (await documentRow(id)).body_text, { timeout: 15_000 })
      .not.toContain(ADDED.trim());

    // The restore is a version of its own: what was there before it is still in the history.
    await page.getByRole("button", { name: "See version history" }).click();
    await expect(versionButtons(page)).toHaveCount(3);
    await versionButtons(page).nth(1).click();
    await expect(preview(page)).toContainText(`${ORIGINAL[0]}${ADDED}`);
    await page.getByRole("button", { name: "Back to document" }).click();
    await expect(history(page)).toHaveCount(0);

    // Undo takes the restore back.
    await body(page).click();
    await page.keyboard.press(`${MOD}+z`);
    await expect(body(page).locator("p").first()).toHaveText(`${ORIGINAL[0]}${ADDED}`);
    await saved(page);
  });

  test("names the current version from File, renames one from its menu, and shows only the named", async ({
    page,
  }) => {
    const id = await createTestDocument({
      title: `${PREFIX} names`,
      matterNumber: CONTRACT.number,
      content: doc(...ORIGINAL),
    });
    await openDocument(page, id);
    await body(page).locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(ADDED);

    // Named while unsaved: what's typed saves first, so the name is on the text as it is now.
    await fileVersionHistory(page, "Name current version");
    const naming = page.getByRole("dialog", { name: "Name current version" });
    await naming.getByRole("textbox", { name: "Version name" }).fill("Sent to client");
    await naming.getByRole("button", { name: "Save" }).click();
    await expect(naming).toHaveCount(0);
    await expect(page.getByText("Named this version “Sent to client”")).toBeVisible();

    // A named version isn't added to: the next words are a version of their own.
    await typeAtEndOfFirst(page, " Late fees apply.");
    await page.keyboard.press(`${MOD}+Alt+Shift+KeyH`);
    await expect(history(page)).toBeVisible();
    await expect(versionButtons(page)).toHaveCount(3);
    const named = versionButtons(page).nth(1);
    await expect(named).toContainText("Sent to client");
    await named.click();
    await expect(page.getByRole("heading", { level: 2, name: "Sent to client" })).toBeVisible();
    await expect(preview(page)).toContainText(`${ORIGINAL[0]}${ADDED}`);
    await expect(preview(page)).not.toContainText("Late fees");

    // Only show named versions keeps the named one, and the current version.
    await list(page).getByRole("checkbox").click();
    await expect(versionButtons(page)).toHaveCount(2);

    // Rename it from its menu; Escape in the name leaves the name, not the history.
    await list(page).getByRole("button", { name: "More actions for Sent to client" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const field = list(page).getByRole("textbox", { name: "Version name" });
    await field.fill("Sent to opposing counsel");
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(history(page)).toBeVisible();
    await list(page).getByRole("button", { name: "More actions for Sent to client" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await list(page)
      .getByRole("textbox", { name: "Version name" })
      .fill("Sent to opposing counsel");
    await page.keyboard.press("Enter");
    await expect(versionButtons(page).nth(1)).toContainText("Sent to opposing counsel");

    // Remove name: it drops out of the named list.
    await list(page)
      .getByRole("button", { name: "More actions for Sent to opposing counsel" })
      .click();
    await page.getByRole("menuitem", { name: "Remove name" }).click();
    await expect(versionButtons(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(history(page)).toHaveCount(0);
  });
});
