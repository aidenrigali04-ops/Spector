import { expect, test, type Page, type Route } from "@playwright/test";
import { DOC_SCHEMA } from "@spector/core/docs";
import {
  AUTH_STATE,
  BELLHAVEN,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentContent,
  documentIdByTitle,
  documentRow,
  documentStateOf,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  markDocumentRemoved,
  SEEDED,
  setDocumentOpened,
  type TestDocContent,
} from "./docs-support";

/*
 * The first editor, as Google Docs': a title bar (the Docs icon, the title, the star, where the
 * document is filed, and whether it's saved) over a US Letter page on the desk. It saves as you type,
 * never over newer text: a save names the revision it read, and a tab that read an older one is told
 * to reload. Every document a test changes is made for it, on the Bellhaven contract dispute (2026-0001) unless it
 * says otherwise; the seeded "Demand letter to Coastline Freight" is only read.
 */

const PREFIX = "Editor spec:";
const DEMAND = SEEDED.demand.title;

const text = (...lines: string[]): TestDocContent => ({
  type: "doc",
  content: lines.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
/** The document's title, in the title bar: the first level-1 heading, before any in the text. */
const title = (page: Page) => page.getByRole("heading", { level: 1 }).first();
const staleNotice = (page: Page) =>
  page
    .getByRole("alert")
    .filter({ hasText: "This document changed in another tab or by someone else" });
const star = (page: Page) => page.getByRole("button", { name: "Star", exact: true });

async function openDocument(page: Page, id: string) {
  await page.goto(`/docs/${id}`);
  await expect(body(page)).toBeVisible();
  await expectHydrated(star(page));
  await expectLeaseSettled(page);
}

/** Puts the caret at the end of a line of the document. */
async function caretAfter(page: Page, line: string) {
  await body(page).getByText(line, { exact: true }).click();
  await page.keyboard.press("End");
}

const sidebarLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });

/**
 * Handles the document's saves, and only them, with `handle`: the requests that carry its text
 * (a save names the revision it read), whichever way the editor sends them.
 */
async function routeSaves(page: Page, id: string, handle: (route: Route) => Promise<void>) {
  await page.route(
    (url) => url.pathname === `/api/docs/${id}/save` || url.pathname === `/docs/${id}`,
    async (route) => {
      const request = route.request();
      if (request.method() === "POST" && (request.postData() ?? "").includes('"revision"'))
        return handle(route);
      return route.fallback();
    },
  );
}

/** "10:42 AM" in the firm's time zone (New York), as the page writes a time. */
function firmTime(at: Date): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).formatToParts(at))
    p[part.type] = part.value;
  return `${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/** Closes the tab as a person would, and expects the browser to ask first; staying keeps the page. */
async function expectLeavePrompt(page: Page) {
  const asked = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
}

test.describe("the document editor, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });
  const made: string[] = [];
  const make = async (doc: Parameters<typeof createTestDocument>[0]) => {
    const id = await createTestDocument(doc);
    made.push(id);
    return id;
  };
  test.afterEach(async () => {
    await deleteDocuments(made.splice(0));
    await deleteDocumentsTitledLike(PREFIX);
  });

  test("typing saves: Saving… then Saved, and the text is there after a reload", async ({
    page,
  }) => {
    const id = await make({
      title: `${PREFIX} typing`,
      matterNumber: CONTRACT.number,
      content: text("First line."),
    });
    await openDocument(page, id);

    // A US Letter page: 8.5 inches at 96 dpi, with 1-inch margins around the text.
    await expect.poll(async () => (await body(page).boundingBox())?.width).toBe(816 - 2 * 96);
    await expect(title(page)).toHaveText(`${PREFIX} typing`);
    await expect(page).toHaveTitle(`${PREFIX} typing · Spector`);
    await expect(status(page)).toHaveText("Saved");
    // Opening it is recorded, for the recents.
    await expect
      .poll(async () => (await documentStateOf(id, "dana")).last_opened_at)
      .not.toBeNull();

    await caretAfter(page, "First line.");
    await page.keyboard.press("Enter");
    await page.keyboard.type("A clause typed in the editor.");
    await expect(status(page)).toHaveText("Saving…");
    await expect(status(page)).toHaveText("Saved");
    expect(await documentRow(id)).toMatchObject({
      body_text: "First line.\nA clause typed in the editor.",
      revision: 1,
    });

    // StarterKit's formatting saves too: a heading, a list, bold and italic, and undo.
    await page.keyboard.press("Enter");
    await page.keyboard.type("## Terms");
    await page.keyboard.press("Enter");
    await page.keyboard.type("1. Confidentiality");
    await page.keyboard.press("Enter");
    // A pause ends the undo step, as it does when someone stops to think.
    await expect(status(page)).toHaveText("Saved");
    await page.keyboard.type("Term");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(body(page).getByRole("heading", { level: 2 })).toHaveText("Terms");
    await expect(body(page).locator("ol > li")).toHaveText(["Confidentiality", ""]);
    await expect(status(page)).toHaveText("Saved");

    await page.reload();
    await expect(body(page)).toContainText("A clause typed in the editor.");
    await expect(body(page).getByRole("heading", { level: 2 })).toHaveText("Terms");
    await expect(body(page).locator("ol > li").first()).toHaveText("Confidentiality");
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe(
      "First line.\nA clause typed in the editor.\nTerms\nConfidentiality",
    );
  });

  test("text typed just before a sidebar link is saved", async ({ page }) => {
    const id = await make({ title: `${PREFIX} leaving`, matterNumber: CONTRACT.number });
    await openDocument(page, id);
    await body(page).click();
    await page.keyboard.type("Typed right before leaving.");
    // At once, well inside the save delay.
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Clients", exact: true })
      .click();
    await expect(page).toHaveURL(/\/clients(\?|$)/);
    await expect
      .poll(async () => (await documentRow(id)).body_text)
      .toBe("Typed right before leaving.");

    // Back on the document, it reads as saved, and what's typed next saves on top of it.
    await page.goBack();
    await expect(body(page)).toHaveText("Typed right before leaving.");
    await expect(status(page)).toHaveText("Saved");
    await expectLeaseSettled(page);
    await caretAfter(page, "Typed right before leaving.");
    await page.keyboard.type(" And after coming back.");
    await expect(status(page)).toHaveText("Saved");
    await expect
      .poll(async () => (await documentRow(id)).body_text)
      .toBe("Typed right before leaving. And after coming back.");
    await expect(staleNotice(page)).toHaveCount(0);

    await page.reload();
    await expect(body(page)).toHaveText("Typed right before leaving. And after coming back.");
  });

  test("text typed just before Back is saved, and is there going forward again", async ({
    page,
  }) => {
    const id = await make({ title: `${PREFIX} back`, matterNumber: CONTRACT.number });
    await setDocumentOpened(id, "dana", new Date());
    // From the home, as a person does, so Back goes to the home within the app.
    await page.goto("/docs");
    const link = page
      .getByRole("region", { name: "Recent documents" })
      .getByRole("link", { name: `${PREFIX} back`, exact: true });
    await expectHydrated(link);
    await link.click();
    await expect(page).toHaveURL(`/docs/${id}`);
    await expectHydrated(star(page));
    await expectLeaseSettled(page);
    await body(page).click();
    await page.keyboard.type("Typed right before Back.");
    await page.goBack();
    await expect(page).toHaveURL(/\/docs$/);
    await expect
      .poll(async () => (await documentRow(id)).body_text)
      .toBe("Typed right before Back.");

    await page.goForward();
    await expect(body(page)).toHaveText("Typed right before Back.");
    await expect(status(page)).toHaveText("Saved");
  });

  test("a save that fails as you leave isn't lost: the browser asks before closing, a notice leads back, and it saves once it can", async ({
    page,
  }) => {
    const title = `${PREFIX} offline`;
    const id = await make({ title, matterNumber: CONTRACT.number });
    await openDocument(page, id);
    // The connection drops: every save fails.
    await routeSaves(page, id, (route) => route.abort("internetdisconnected"));
    await body(page).click();
    await page.keyboard.type("Typed with no connection.");
    await expect(status(page)).toContainText("Couldn't save");
    // On the document, closing the tab asks first.
    await expectLeavePrompt(page);

    // More, then straight to another page of the app.
    await caretAfter(page, "Typed with no connection.");
    await page.keyboard.type(" And more.");
    await sidebarLink(page, "Clients").click();
    await expect(page).toHaveURL(/\/clients(\?|$)/);
    // The page there says the document isn't saved, with the way back to it.
    const notice = page.getByRole("alert").filter({ hasText: `Couldn't save "${title}"` });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Your latest changes are kept here until it saves.");
    await expectAccessible(page);
    // Closing the tab from here asks too: the text is only in this tab.
    await expectLeavePrompt(page);
    expect((await documentRow(id)).body_text).toBe("");

    // Open goes back to the document, with everything typed.
    await notice.getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(`/docs/${id}`);
    await expect(body(page)).toHaveText("Typed with no connection. And more.");
    await expect(notice).toHaveCount(0);

    // The connection comes back: it saves without being asked.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await expect(status(page)).toHaveText("Saved", { timeout: 30_000 });
    expect((await documentRow(id)).body_text).toBe("Typed with no connection. And more.");
  });

  test("a save that fails after leaving keeps trying, and the notice goes once it's saved", async ({
    page,
  }) => {
    const title = `${PREFIX} retried`;
    const id = await make({ title, matterNumber: CONTRACT.number });
    // The notice is drawn outside the page's own tree: nothing about it may go wrong in the console.
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource"))
        problems.push(message.text());
    });
    await openDocument(page, id);
    let failing = true;
    await routeSaves(page, id, (route) =>
      failing ? route.abort("internetdisconnected") : route.fallback(),
    );
    await body(page).click();
    await page.keyboard.type("Saved in the background.");
    await sidebarLink(page, "Clients").click();
    const notice = page.getByRole("alert").filter({ hasText: `Couldn't save "${title}"` });
    await expect(notice).toBeVisible();
    failing = false;
    await expect
      .poll(async () => (await documentRow(id)).body_text, { timeout: 30_000 })
      .toBe("Saved in the background.");
    await expect(notice).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test("a document moved to the trash while it's open says so, and Restore keeps what was typed", async ({
    page,
  }) => {
    const id = await make({
      title: `${PREFIX} trashed while open`,
      matterNumber: CONTRACT.number,
      content: text("Before."),
    });
    await openDocument(page, id);
    await markDocumentRemoved(id);
    await caretAfter(page, "Before.");
    await page.keyboard.type(" Typed after it was removed.");
    const notice = page
      .getByRole("alert")
      .filter({ hasText: "This document was moved to the trash" });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(
      "What you typed since isn't saved. Restore it to keep your changes.",
    );
    await expect(staleNotice(page)).toHaveCount(0);
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    await expectAccessible(page);

    await notice.getByRole("button", { name: "Restore" }).click();
    await expect(notice).toHaveCount(0);
    await expect(status(page)).toHaveText("Saved");
    await expect
      .poll(async () => (await documentRow(id)).body_text)
      .toBe("Before. Typed after it was removed.");
    expect((await documentRow(id)).deleted_at).toBeNull();
    await expect(body(page)).toHaveAttribute("contenteditable", "true");
  });

  test("a save whose answer is lost isn't taken for someone else's", async ({ page }) => {
    const id = await make({
      title: `${PREFIX} lost answer`,
      matterNumber: CONTRACT.number,
      content: text("Start."),
    });
    await openDocument(page, id);
    // The first save reaches the database, but its answer never comes back.
    let lost = false;
    await routeSaves(page, id, async (route) => {
      if (lost) return route.fallback();
      lost = true;
      await route.fetch();
      await route.abort("connectionreset");
    });
    await caretAfter(page, "Start.");
    await page.keyboard.type(" One.");
    // Checked often: the retry of the lost save comes a second after it, and " Two." must be typed
    // well before that, or the retry sends half of it and the rest is a third save.
    await expect.poll(async () => (await documentRow(id)).revision, { intervals: [50] }).toBe(1);
    // Typing on, the next save names the revision before. The newer one is this tab's own: it carries on.
    await page.keyboard.type(" Two.");
    await expect(status(page)).toHaveText("Saved");
    await expect(staleNotice(page)).toHaveCount(0);
    await expect(body(page)).toHaveAttribute("contenteditable", "true");
    await expect.poll(async () => (await documentRow(id)).body_text).toBe("Start. One. Two.");
    expect((await documentRow(id)).revision).toBe(2);
  });

  test("a long document saves (past the 1 MB a server action takes), and only from the app's own pages", async ({
    page,
  }) => {
    const id = await make({ title: `${PREFIX} long`, matterNumber: CONTRACT.number });
    // About 2 MB of text: a brief with its exhibits pasted in.
    const line =
      "The parties agree that the terms of this clause are confidential and survive termination. ";
    const long = text(...Array.from({ length: 1500 }, (_, i) => `${i + 1}. ${line.repeat(15)}`));
    expect(JSON.stringify(long).length).toBeGreaterThan(2_000_000);
    const save = (revision: number, headers: Record<string, string> = {}) =>
      page.request.post(`/api/docs/${id}/save`, {
        data: { schema: DOC_SCHEMA, revision, attempt: crypto.randomUUID(), content: long },
        headers,
      });

    const saved = await save(0);
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toEqual({ revision: 1 });
    // All of it is kept; its search text is the first 200,000 characters, as for any document.
    expect(await documentContent(id)).toEqual(long);
    expect((await documentRow(id)).body_text.length).toBe(200_000);

    // A page on another site can't save, even with the person's session.
    expect((await save(1, { origin: "https://elsewhere.example" })).status()).toBe(403);
    // A save naming an old revision is refused, with who saved the newer one and with which attempt.
    const stale = await save(0);
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({
      stale: { revision: 1, updated_by_name: "Dana Okafor", save_id: expect.any(String) },
    });
    expect((await documentRow(id)).revision).toBe(1);
  });

  test("two tabs: the older tab's save is refused with Reload, and the newer text stays", async ({
    page,
    context,
  }) => {
    const id = await make({
      title: `${PREFIX} two tabs`,
      matterNumber: CONTRACT.number,
      content: text("Opening text."),
    });
    await openDocument(page, id);
    const older = await context.newPage();
    await openDocument(older, id);

    // The first tab saves first.
    await page.bringToFront();
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Newer text.");
    await expect(status(page)).toHaveText("Saved");

    // The other tab read the document before that save, so its save is refused.
    await older.bringToFront();
    await caretAfter(older, "Opening text.");
    await older.keyboard.type(" Older text.");
    const notice = staleNotice(older);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Dana Okafor saved it at");
    expect((await documentRow(id)).body_text).toBe("Opening text. Newer text.");

    // It stops saving: the page is read-only until it's reloaded.
    await expect(body(older)).toHaveAttribute("contenteditable", "false");
    await expect(status(older)).not.toHaveText("Saved");
    await expectAccessible(older);

    await notice.getByRole("button", { name: "Reload" }).click();
    await expect(body(older)).toHaveText("Opening text. Newer text.");
    await expect(staleNotice(older)).toHaveCount(0);
    await expect(status(older)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe("Opening text. Newer text.");
  });

  test.describe("on a computer set to another time zone than the firm's", () => {
    test.use({ timezoneId: "Asia/Tokyo" });

    test("the older tab says when the newer text was saved in the firm's time", async ({
      page,
      context,
    }) => {
      const id = await make({
        title: `${PREFIX} time zone`,
        matterNumber: CONTRACT.number,
        content: text("Opening text."),
      });
      await openDocument(page, id);
      const older = await context.newPage();
      await openDocument(older, id);
      await page.bringToFront();
      await caretAfter(page, "Opening text.");
      await page.keyboard.type(" Newer text.");
      await expect(status(page)).toHaveText("Saved");

      await older.bringToFront();
      await caretAfter(older, "Opening text.");
      await older.keyboard.type(" Older text.");
      const notice = staleNotice(older);
      await expect(notice).toBeVisible();
      const savedAt = new Date((await documentRow(id)).updated_at);
      await expect(notice).toContainText(`Dana Okafor saved it at ${firmTime(savedAt)}.`);
    });
  });

  test("rename from the title: empty becomes Untitled document, a 300-character title is cut to 200", async ({
    page,
  }) => {
    const id = await make({ title: `${PREFIX} rename`, matterNumber: CONTRACT.number });
    await openDocument(page, id);
    const rename = page.getByRole("textbox", { name: "Rename" });

    // A click renames in place; Escape leaves it as it was.
    await title(page).getByRole("button").click();
    await expect(rename).toBeFocused();
    await expect(rename).toHaveValue(`${PREFIX} rename`);
    await rename.fill("Something else");
    await rename.press("Escape");
    await expect(rename).toHaveCount(0);
    await expect(title(page)).toHaveText(`${PREFIX} rename`);
    expect((await documentRow(id)).title).toBe(`${PREFIX} rename`);

    // Enter on the title renames too. Empty, or only spaces, becomes "Untitled document".
    await title(page).getByRole("button").focus();
    await page.keyboard.press("Enter");
    await rename.fill("   ");
    await rename.press("Enter");
    await expect(title(page)).toHaveText("Untitled document");
    await expect.poll(async () => (await documentRow(id)).title).toBe("Untitled document");
    await expect(page).toHaveTitle("Untitled document · Spector");

    // 300 characters are cut to 200.
    const long = `${PREFIX} ${"Smith v. Jones — draft (2) ".repeat(12)}`.slice(0, 300);
    await title(page).getByRole("button").click();
    await rename.fill(long);
    await rename.press("Enter");
    const cut = long.slice(0, 200).trimEnd();
    await expect(title(page)).toHaveText(cut);
    await expect.poll(async () => (await documentRow(id)).title).toBe(cut);

    // Markup and emoji are only text; clicking away keeps what's typed.
    await title(page).getByRole("button").click();
    await rename.fill(`${PREFIX} <b>Bold</b> 📄`);
    await body(page).click();
    await expect(title(page)).toHaveText(`${PREFIX} <b>Bold</b> 📄`);
    await expect.poll(async () => (await documentRow(id)).title).toBe(`${PREFIX} <b>Bold</b> 📄`);
    await page.reload();
    await expect(title(page)).toHaveText(`${PREFIX} <b>Bold</b> 📄`);
  });

  test("the star and the matter chip work by keyboard", async ({ page }) => {
    const id = await make({ title: `${PREFIX} star`, matterNumber: CONTRACT.number });
    await openDocument(page, id);
    await expect(star(page)).toHaveAttribute("aria-pressed", "false");

    // From the title: Tab to the star, Space stars it, Enter takes the star off.
    await title(page).getByRole("button").focus();
    await page.keyboard.press("Tab");
    await expect(star(page)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(star(page)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await documentStateOf(id, "dana")).starred).toBe(true);
    await page.keyboard.press("Enter");
    await expect(star(page)).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await documentStateOf(id, "dana")).starred).toBe(false);
    await page.keyboard.press("Space");
    await expect.poll(async () => (await documentStateOf(id, "dana")).starred).toBe(true);
    await page.reload();
    await expect(star(page)).toHaveAttribute("aria-pressed", "true");

    // Tab on to where it's filed: the matter, which opens in the preview.
    await expectHydrated(star(page));
    await star(page).focus();
    await page.keyboard.press("Tab");
    const chip = page.getByRole("button", { name: CONTRACT.label });
    await expect(chip).toBeFocused();
    await page.keyboard.press("Enter");
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByRole("tab", { name: CONTRACT.name })).toBeVisible();
    await expect(
      preview.getByRole("tabpanel").getByRole("heading", { name: CONTRACT.name }),
    ).toBeVisible();

    // A document with no matter is filed on its client, and the chip opens the client.
    const loose = await make({ title: `${PREFIX} client only`, clientName: BELLHAVEN });
    await openDocument(page, loose);
    const clientChip = page.getByRole("button", { name: BELLHAVEN, exact: true });
    await clientChip.focus();
    await page.keyboard.press("Enter");
    await expect(preview.getByRole("tab", { name: BELLHAVEN })).toBeVisible();
  });

  test("a removed document opens read-only with Restore; a document that isn't there says no access", async ({
    page,
  }) => {
    const id = await make({
      title: `${PREFIX} removed`,
      matterNumber: CONTRACT.number,
      content: text("Kept in the trash."),
      removed: true,
    });
    await page.goto(`/docs/${id}`);
    const trash = page.getByRole("region", { name: "In the trash" });
    await expect(trash).toContainText("This document is in the trash");
    await expect(body(page)).toHaveText("Kept in the trash.");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    await expect(body(page)).toHaveAttribute("aria-readonly", "true");
    // Nothing to rename and nothing to save.
    await expect(title(page).getByRole("button")).toHaveCount(0);
    await body(page).click();
    await page.keyboard.type("Not saved");
    await expect(body(page)).toHaveText("Kept in the trash.");
    expect(await documentRow(id)).toMatchObject({ body_text: "Kept in the trash.", revision: 0 });
    // Opening a removed document doesn't put it in the recents.
    expect((await documentStateOf(id, "dana")).last_opened_at).toBeNull();

    await expectHydrated(trash.getByRole("button", { name: "Restore" }));
    await trash.getByRole("button", { name: "Restore" }).click();
    await expect(trash).toHaveCount(0);
    await expect(page.getByRole("status", { name: "Notifications" })).toContainText(
      "Document restored",
    );
    await expect.poll(async () => (await documentRow(id)).deleted_at).toBeNull();
    await expect(body(page)).toHaveAttribute("contenteditable", "true");
    await caretAfter(page, "Kept in the trash.");
    await page.keyboard.type(" Back in use.");
    await expect(status(page)).toHaveText("Saved");
    await expect
      .poll(async () => (await documentRow(id)).body_text)
      .toBe("Kept in the trash. Back in use.");

    // A document that isn't there and an address that isn't one read the same, and name nothing. (A document
    // behind a wall reads the same too: docs-walls.spec.ts.)
    for (const address of ["/docs/00000000-0000-4000-8000-000000000000", "/docs/not-a-document"]) {
      await page.goto(address);
      await expect(
        page.getByText("You don't have access to this document, or it doesn't exist."),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to Docs" })).toHaveAttribute(
        "href",
        "/docs",
      );
      await expect(page).toHaveTitle("Document not available · Spector");
    }
    await expectAccessible(page);
  });

  test("axe finds no violations in the editor", async ({ page }) => {
    await openDocument(page, await documentIdByTitle(DEMAND));
    await expect(title(page)).toHaveText(DEMAND);
    await expect(page.getByRole("button", { name: CONTRACT.label })).toBeVisible();
    await expect(body(page).getByRole("heading").first()).toBeVisible();
    await expectAccessible(page);

    // Renaming, and a document in the trash.
    await title(page).getByRole("button").click();
    await expect(page.getByRole("textbox", { name: "Rename" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");

    const removed = await make({
      title: `${PREFIX} axe in the trash`,
      matterNumber: CONTRACT.number,
      content: text("In the trash."),
      removed: true,
    });
    await page.goto(`/docs/${removed}`);
    await expect(page.getByRole("region", { name: "In the trash" })).toBeVisible();
    await expect(body(page)).toHaveText("In the trash.");
    await expectAccessible(page);
  });
});
