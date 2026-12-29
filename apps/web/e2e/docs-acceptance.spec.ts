import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  AUTH_STATE,
  BELLHAVEN,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  documentRow,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  shot,
  type TestDocContent,
} from "./docs-support";

/*
 * Docs' acceptance list (M4 Docs, Slice 9), one document from its template to a restored version: the engagement
 * letter with its fields filled from the client and matter; a change suggested, talked over in a comment, accepted;
 * a version named and later restored. Then what the side-by-side with Google Docs added (File > Share,
 * Capitalization, and the keys for Share's neighbors), all by keyboard, and what a screen reader hears on the
 * Docs home and in the editor. Every document made here is deleted for good afterwards.
 */

const PREFIX = "Acceptance spec:";
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const made: string[] = [];

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const trigger = (page: Page, name: string) =>
  page.getByRole("menubar", { name: "Menus" }).getByRole("menuitem", { name, exact: true });
const margin = (page: Page) => page.getByRole("region", { name: "Comments" });
const modeButton = (page: Page) => page.getByRole("button", { name: /^Mode: / });
const toast = (page: Page) => page.getByRole("status", { name: "Notifications" });
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved", { timeout: 15_000 });

const para = (...content: TestDocContent[]): TestDocContent => ({ type: "paragraph", content });
const text = (value: string, marks?: TestDocContent["marks"]): TestDocContent => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

async function ready(page: Page) {
  await expect(body(page)).toBeVisible();
  await expectHydrated(trigger(page, "File"));
  await expectLeaseSettled(page);
}

async function open(page: Page, title: string, ...content: TestDocContent[]): Promise<string> {
  const id = await createTestDocument({
    title: `${PREFIX} ${title}`,
    matterNumber: CONTRACT.number,
    content: { type: "doc", content },
  });
  made.push(id);
  await page.goto(`/docs/${id}`);
  await ready(page);
  return id;
}

/** Selects `quote` by the keyboard: the caret after it, then Shift+Left over it. */
async function selectText(page: Page, quote: string) {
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
  }, quote);
  for (let i = 0; i < quote.length; i++) await page.keyboard.press("Shift+ArrowLeft");
}

/** Opens a menu by its key and goes down to an item, or into a submenu, as someone without a mouse does. */
async function menuByKeys(page: Page, top: string, ...path: string[]) {
  await trigger(page, top).focus();
  await page.keyboard.press("Enter");
  for (const [i, name] of path.entries()) {
    const item = page.getByRole("menuitem", { name, exact: true });
    await expect(item).toBeVisible();
    await tabToItem(page, name);
    await page.keyboard.press(i < path.length - 1 ? "ArrowRight" : "Enter");
  }
}

async function tabToItem(page: Page, name: string) {
  const item = page.getByRole("menuitem", { name, exact: true });
  for (let i = 0; i < 40; i++) {
    if (await item.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("ArrowDown");
    // The menu moves focus a moment after each key.
    await page.waitForTimeout(30);
  }
  throw new Error(`"${name}" isn't reached with the arrow keys`);
}

/** What axe's own advice for screen readers finds: landmarks, one main heading, headings in order. */
async function expectReadsWell(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["best-practice"]).exclude("nextjs-portal").analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 200)}`))).toEqual([]);
}

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

test.afterAll(async () => {
  await deleteDocuments(made.splice(0));
});

test.describe("the acceptance list", () => {
  test("an engagement letter, filled from the client and matter; a change suggested, talked over and accepted; a version named and restored", async ({
    page,
    browser,
  }) => {
    test.slow();

    // The template gallery's engagement letter, filed under Bellhaven's contract dispute.
    await page.goto("/docs");
    const strip = page.getByRole("region", { name: "Start a new document" });
    await expectHydrated(strip.getByRole("button", { name: "Template gallery" }));
    await strip.getByRole("button", { name: "Template gallery" }).click();
    await page.getByRole("dialog", { name: "Template gallery" }).getByRole("button", { name: /^Engagement letter/ }).click();
    const filing = page.getByRole("dialog", { name: "New Engagement letter" });
    await filing.getByRole("combobox", { name: "Client" }).fill("Bellhaven");
    await filing.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
    await filing.getByRole("radiogroup", { name: "Matter" }).getByRole("radio", { name: CONTRACT.label }).click();
    await filing.getByRole("button", { name: "Create" }).click();
    // The amount, which no record has, is named and left to fill in.
    await expect(toast(page)).toContainText("Fill in Amount: the record doesn't have it.");
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").pop()!;
    made.push(id);
    await ready(page);

    // Its other fields hold the record's own names.
    const letter = body(page);
    await expect(letter).toContainText(`Dear ${BELLHAVEN}:`);
    await expect(letter).toContainText("Thank you for choosing Marrow & Lisle LLP.");
    await expect(letter).toContainText(`we will represent you in ${CONTRACT.name}.`);
    await expect(letter).toContainText(`Agreed and accepted: ${BELLHAVEN}`);
    await expect(letter.locator("[data-merge-field]")).toHaveText(["[Amount]"]);
    await shot(page, "acceptance-2-letter");

    // Suggesting: seven years becomes twelve.
    await modeButton(page).click();
    await page.getByRole("menuitemradio", { name: "Suggesting" }).click();
    await expect(modeButton(page)).toHaveAccessibleName("Mode: Suggesting");
    await selectText(page, "seven");
    await page.keyboard.type("twelve");
    const suggestion = page.getByRole("article", { name: "Suggestion by Dana Okafor" });
    await expect(suggestion).toContainText("Replace: “seven” with “twelve”");
    await saved(page);

    // Sam reads it and asks about it in a comment on the words suggested.
    const sams = await browser.newContext({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });
    const sam = await sams.newPage();
    await sam.goto(`/docs/${id}`);
    await ready(sam);
    await selectText(sam, "twelve");
    await sam.keyboard.press(`${MOD}+Alt+KeyM`);
    await margin(sam).getByRole("textbox", { name: "Comment" }).fill("Does our retention policy say twelve?");
    await sam.keyboard.press(`${MOD}+Enter`);
    await expect(sam.getByRole("article", { name: "Comment by Sam Reyes" })).toContainText("Does our retention policy say twelve?");
    await sams.close();

    // Dana answers him, and accepts her change.
    await page.reload();
    await ready(page);
    const thread = page.getByRole("article", { name: "Comment by Sam Reyes" });
    await expect(thread).toContainText("Does our retention policy say twelve?");
    await thread.click();
    await thread.getByRole("textbox", { name: "Reply to Sam Reyes" }).fill("It does, since June.");
    await thread.getByRole("button", { name: "Reply", exact: true }).click();
    await expect(thread).toContainText("It does, since June.");
    await expectAccessible(page);
    await shot(page, "acceptance-3-discussed");
    await suggestion.getByRole("button", { name: "Accept suggestion" }).click();
    await expect(suggestion).toHaveCount(0);
    await expect(letter).toContainText("We keep your file for twelve years");
    await expect(letter.locator("ins[data-suggestion], del[data-suggestion]")).toHaveCount(0);
    // The talk stays on the words it's about.
    await expect(letter.locator("[data-comment]").first()).toHaveText("twelve");
    await saved(page);

    // Named, then changed further.
    await trigger(page, "File").click();
    await page.getByRole("menuitem", { name: "Version history" }).click();
    await page.getByRole("menuitem", { name: "Name current version" }).click();
    const naming = page.getByRole("dialog", { name: "Name current version" });
    await naming.getByRole("textbox", { name: "Version name" }).fill("Sent to Bellhaven");
    await naming.getByRole("button", { name: "Save" }).click();
    await expect(toast(page)).toContainText("Named this version “Sent to Bellhaven”");
    await selectText(page, "twelve");
    await page.keyboard.type("three");
    await expect(letter).toContainText("We keep your file for three years");
    await saved(page);

    // Later: the named version comes back.
    await page.reload();
    await ready(page);
    await page.keyboard.press(`${MOD}+Alt+Shift+KeyH`);
    const versions = page.getByRole("complementary", { name: "Versions" });
    await versions.locator("button[data-version]").filter({ hasText: "Sent to Bellhaven" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Sent to Bellhaven" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Version text" })).toContainText("We keep your file for twelve years");
    await shot(page, "acceptance-4-version");
    await page.getByRole("button", { name: "Restore this version" }).click();
    await page.getByRole("dialog", { name: "Restore this version?" }).getByRole("button", { name: "Restore", exact: true }).click();
    await expect(letter).toContainText("We keep your file for twelve years");
    await expect
      .poll(async () => (await documentRow(id)).body_text, { timeout: 15_000 })
      .toContain("We keep your file for twelve years");
  });

  test("Capitalization, Share, copied formatting, find again, a link and a checkbox, all by keyboard", async ({
    page,
    context,
  }) => {
    await open(
      page,
      "keys",
      para(text("the parties agree", [{ type: "bold" }])),
      para(text("notice of default and notice of cure")),
      para(text("the statute", [{ type: "link", attrs: { href: "https://court.example/statute" } }]), text(" applies")),
      {
        type: "taskList",
        content: [{ type: "taskItem", attrs: { checked: false }, content: [para(text("Serve the notice"))] }],
      },
    );
    const p = (n: number) => body(page).locator("p").nth(n);

    // Format > Text > Capitalization > Title Case, and the formatting stays.
    await selectText(page, "the parties agree");
    await menuByKeys(page, "Format", "Text", "Capitalization", "Title Case");
    await expect(p(0)).toHaveText("The Parties Agree");
    await expect(p(0).locator("strong")).toHaveText("The Parties Agree");
    await expect(body(page)).toBeFocused();
    await page.keyboard.press(`${MOD}+z`);
    await expect(p(0)).toHaveText("the parties agree");

    // ⌘⌥C and ⌘⌥V carry formatting to another word, more than once.
    await selectText(page, "parties");
    await page.keyboard.press(`${MOD}+Alt+KeyC`);
    await selectText(page, "default");
    await page.keyboard.press(`${MOD}+Alt+KeyV`);
    await selectText(page, "cure");
    await page.keyboard.press(`${MOD}+Alt+KeyV`);
    await expect(p(1).locator("strong")).toHaveText(["default", "cure"]);

    // ⌘F, then ⌘G and ⌘⇧G from the find box.
    await selectText(page, "parties");
    await page.keyboard.press(`${MOD}+f`);
    await page.keyboard.type("notice");
    const find = page.getByRole("textbox", { name: "Find" });
    await expect(find).toHaveValue("notice");
    const count = page.getByText(/^\d+ of \d+$/);
    await expect(count).toHaveText("1 of 3");
    await page.keyboard.press(`${MOD}+g`);
    await expect(count).toHaveText("2 of 3");
    await page.keyboard.press(`${MOD}+Shift+g`);
    await expect(count).toHaveText("1 of 3");
    await page.keyboard.press("Escape");

    // ⌥Enter opens the link the caret is in, in a tab of its own.
    await context.route("https://court.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Statute</title>" }));
    await selectText(page, "statute");
    const popup = page.waitForEvent("popup");
    await page.keyboard.press("Alt+Enter");
    await expect(await popup).toHaveURL("https://court.example/statute");
    await (await popup).close();

    // ⌘⌥Enter ticks the box, and unticks it.
    await selectText(page, "Serve");
    await page.keyboard.press(`${MOD}+Alt+Enter`);
    const box = body(page).getByRole("checkbox");
    await expect(box).toBeChecked();
    await page.keyboard.press(`${MOD}+Alt+Enter`);
    await expect(box).not.toBeChecked();

    // ⌘S saves, and says that Docs does by itself.
    await page.keyboard.press(`${MOD}+s`);
    await expect(toast(page)).toContainText("Docs saves every change as you type.");

    // File > Share opens the same dialog as the button.
    await menuByKeys(page, "File", "Share");
    await expect(page.getByRole("dialog", { name: /^Share “/ })).toBeVisible();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a screen reader hears what's on the Docs home and in the editor", async ({ page }) => {
    await page.goto("/docs");
    await expectHydrated(page.getByRole("button", { name: "Template gallery" }));
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expectReadsWell(page);

    await open(
      page,
      "heard",
      { type: "heading", attrs: { level: 1 }, content: [text("Terms")] },
      para(text("The Tenant shall pay rent monthly.")),
      { type: "heading", attrs: { level: 2 }, content: [text("Notice")] },
      para(text("In writing.")),
    );
    // The title, what state it's in, the menus, the switch of modes and the toolbar, each by its name.
    await expect(page.getByRole("heading", { level: 1, name: `${PREFIX} heard` })).toHaveCount(1);
    await expect(page.getByRole("status", { name: "Document status" })).toHaveText("Saved");
    await expect(page.getByRole("menubar", { name: "Menus" })).toMatchAriaSnapshot(`
      - menubar "Menus":
        - menuitem "File"
        - menuitem "Edit"
        - menuitem "View"
        - menuitem "Insert"
        - menuitem "Format"
        - menuitem "Tools"
        - menuitem "Help"
    `);
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    await expect(body(page)).toHaveAttribute("aria-multiline", "true");
    await expect(body(page)).toMatchAriaSnapshot(`
      - textbox "Document text":
        - heading "Terms" [level=1]
        - paragraph: The Tenant shall pay rent monthly.
        - heading "Notice" [level=2]
        - paragraph: In writing.
    `);
    await expectReadsWell(page);

    // A button that's on says so.
    await selectText(page, "monthly");
    const bold = page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name: /^Bold/ });
    await expect(bold).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press(`${MOD}+b`);
    await expect(bold).toHaveAttribute("aria-pressed", "true");
  });
});
