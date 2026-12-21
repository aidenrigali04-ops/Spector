import { expect, test, type Page } from "@playwright/test";
import {
  ageLease,
  answerEditRequest,
  askToEdit,
  AUTH_STATE,
  CONTRACT,
  createTestDocument,
  deleteDocuments,
  deleteDocumentsTitledLike,
  documentRow,
  expectAccessible,
  expectHydrated,
  expectLeaseSettled,
  leaseOf,
  matterIdByNumber,
  saveAs,
  signInAs,
  takeLease,
  type TestDocContent,
} from "./docs-support";

/*
 * One editor at a time, offline, and why saving stopped. One person holds a document's lease while their editor
 * is open (renewed every 20 seconds, lapsing a minute after the last); anyone else reads, with "<name> is
 * editing" and Ask to edit, until it's handed over or lapses. Offline, the text is kept in this browser and saves
 * when the connection is back, through the same check that never saves over newer text. The other person acts
 * through the database, as themselves. Every document a test changes is made for it, on the Bellhaven contract
 * dispute (2026-0001), and starts "Lock spec:".
 */

const PREFIX = "Lock spec:";

const text = (...lines: string[]): TestDocContent => ({
  type: "doc",
  content: lines.map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
});

const body = (page: Page) => page.getByRole("textbox", { name: "Document text" });
const status = (page: Page) => page.getByRole("status", { name: "Document status" });
/** Who's editing, in the title bar: "<name> is editing" with Ask to edit, or "<name> asks to edit". */
const editing = (page: Page) => page.getByRole("status", { name: "Editing" });
const star = (page: Page) => page.getByRole("button", { name: "Star", exact: true });
const bold = (page: Page) =>
  page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name: /^Bold/ });
/** The band offering text kept on a revision someone has since saved over. */
const conflictNotice = (page: Page) =>
  page.getByRole("region", { name: "Changes that weren't saved" });
const staleNotice = (page: Page) =>
  page
    .getByRole("alert")
    .filter({ hasText: "This document changed in another tab or by someone else" });
const sidebarLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });

/** The lease's poll is every 10 seconds: what a reader hears about the lease comes within one. */
const NEXT_POLL = { timeout: 20_000 };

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

/** How many unsaved copies of the document this browser keeps (IndexedDB `spector:docs`, store `unsaved`). */
function keptCopies(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (docId) =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("spector:docs", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("unsaved");
        open.onerror = () => resolve(-1);
        open.onsuccess = () => {
          const db = open.result;
          const keys = db.transaction("unsaved", "readonly").objectStore("unsaved").getAllKeys();
          keys.onsuccess = () => {
            db.close();
            // person:document, then the tab that kept it.
            resolve(keys.result.filter((key) => String(key).split(":")[1] === docId).length);
          };
          keys.onerror = () => {
            db.close();
            resolve(-1);
          };
        };
      }),
    id,
  );
}

/** The bodies of the saves the page sends for the document, from now on. */
function savesSent(page: Page, id: string): string[] {
  const sent: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && path === `/api/docs/${id}/save`)
      sent.push(request.postData() ?? "");
  });
  return sent;
}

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

test.describe("one editor at a time, as Sam Reyes", () => {
  test("Sam reads while Dana edits, asks, and edits once Dana hands over, from her newest text", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const id = await make("ask", text("Dana's draft."));
    await signInAs(page, "Sam");
    expect(await takeLease(id, "dana")).toMatchObject({ held: true });

    await openDocument(page, id);
    await expect(editing(page)).toContainText("Dana Okafor is editing");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    await expect(bold(page)).toBeDisabled();
    await expectAccessible(page);

    await editing(page).getByRole("button", { name: "Ask to edit" }).click();
    await expect(editing(page)).toContainText("Asked to edit");
    expect((await leaseOf(id)).asks).toEqual(["Sam Reyes"]);

    // Dana keeps editing: Sam hears so at the next poll, and may ask again.
    await takeLease(id, "dana");
    expect(await answerEditRequest(id, "dana", false)).toBe(true);
    await expect(editing(page)).toContainText("Dana Okafor is still editing", NEXT_POLL);
    await editing(page).getByRole("button", { name: "Ask again" }).click();
    await expect(editing(page)).toContainText("Asked to edit");

    // Dana saves once more, then hands over: Sam's editor shows her newest text before it turns editable.
    await takeLease(id, "dana");
    await saveAs(id, "dana", text("Dana's draft, finished."));
    expect(await answerEditRequest(id, "dana", true)).toBe(true);
    await expect(body(page)).toHaveAttribute("contenteditable", "true", NEXT_POLL);
    await expect(body(page)).toHaveText("Dana's draft, finished.");
    await expect(editing(page)).toHaveCount(0);
    expect((await leaseOf(id)).holder).toBe("Sam Reyes");

    await caretAfter(page, "Dana's draft, finished.");
    await page.keyboard.type(" Sam's edit.");
    await expect(status(page)).toHaveText("Saved");
    await expect(staleNotice(page)).toHaveCount(0);
    expect((await documentRow(id)).body_text).toBe("Dana's draft, finished. Sam's edit.");
  });
});

test.describe("one editor at a time, offline, and why saving stopped, as Dana Okafor", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("the holder: Keep editing turns a request down; Hand over saves what's typed first, then reads", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await make("hand over", text("Opening text."));
    await openDocument(page, id);
    await expect.poll(async () => (await leaseOf(id)).holder).toBe("Dana Okafor");

    await askToEdit(id, "sam");
    await expect(editing(page)).toContainText("Sam Reyes asks to edit", NEXT_POLL);
    await expectAccessible(page);
    await editing(page).getByRole("button", { name: "Keep editing" }).click();
    await expect(editing(page)).toHaveCount(0);
    expect(await leaseOf(id)).toEqual({ holder: "Dana Okafor", asks: [] });

    await askToEdit(id, "sam");
    await expect(editing(page)).toContainText("Sam Reyes asks to edit", NEXT_POLL);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed just before handing over.");
    await editing(page).getByRole("button", { name: "Hand over" }).click();
    await expect(editing(page)).toContainText("Sam Reyes is editing");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    expect((await documentRow(id)).body_text).toBe("Opening text. Typed just before handing over.");
    expect((await leaseOf(id)).holder).toBe("Sam Reyes");
  });

  test("leaving the document lets the lease go: another page, or closing the tab", async ({
    page,
    context,
  }) => {
    const id = await make("leaving", text("Opening text."));
    await openDocument(page, id);
    await expect.poll(async () => (await leaseOf(id)).holder).toBe("Dana Okafor");

    await sidebarLink(page, "Clients").click();
    await expect(page).toHaveURL(/\/clients(\?|$)/);
    await expect.poll(async () => (await leaseOf(id)).holder).toBeNull();

    const tab = await context.newPage();
    await openDocument(tab, id);
    await expect.poll(async () => (await leaseOf(id)).holder).toBe("Dana Okafor");
    await tab.close({ runBeforeUnload: true });
    await expect.poll(async () => (await leaseOf(id)).holder).toBeNull();
  });

  test("two tabs as Dana: one falling behind, then closing, leaves the lease with the other while Sam polls", async ({
    page,
    context,
  }) => {
    const id = await make("two tabs", text("Opening text."));
    await openDocument(page, id);
    const second = await context.newPage();
    await openDocument(second, id);
    await expect.poll(async () => (await leaseOf(id)).holder).toBe("Dana Okafor");

    // The second tab falls behind: the first saves, and the second's save is refused as stale.
    await page.bringToFront();
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" From the first tab.");
    await expect(status(page)).toHaveText("Saved");
    await second.bringToFront();
    await caretAfter(second, "Opening text.");
    await second.keyboard.type(" From the second tab.");
    await expect(staleNotice(second)).toBeVisible();

    // Saving stopped there, but the first tab still edits: Sam's poll doesn't get the lease.
    await page.waitForTimeout(1_000);
    expect(await takeLease(id, "sam")).toMatchObject({ held: false, holder_name: "Dana Okafor" });
    // Nor once the second tab closes.
    second.on("dialog", (dialog) => void dialog.accept());
    await second.close({ runBeforeUnload: true });
    await page.waitForTimeout(1_000);
    expect(await takeLease(id, "sam")).toMatchObject({ held: false, holder_name: "Dana Okafor" });

    // The first tab edits on.
    await page.bringToFront();
    await caretAfter(page, "Opening text. From the first tab.");
    await page.keyboard.type(" Still editing.");
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe(
      "Opening text. From the first tab. Still editing.",
    );
    // The last tab closing lets it go.
    await page.close({ runBeforeUnload: true });
    await expect.poll(async () => (await leaseOf(id)).holder).toBeNull();
  });

  test("until the lease's first answer the editor reads; with none in 3 seconds it edits as before", async ({
    page,
  }) => {
    const id = await make("first answer", text("Opening text."));
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(`**/api/docs/${id}/lock`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/docs/${id}`);
    await expect(body(page)).toHaveAttribute("aria-busy", "true");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    // No answer: after 3 seconds it edits as before, and keeps asking.
    await expect(body(page)).toHaveAttribute("contenteditable", "true", { timeout: 10_000 });
    await expect(body(page)).toHaveAttribute("aria-busy", "false");
    answer();
    await expect.poll(async () => (await leaseOf(id)).holder, NEXT_POLL).toBe("Dana Okafor");
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed after the answer.");
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe("Opening text. Typed after the answer.");
  });

  test("a tab closed without letting go: its lease lapses a minute after its last heartbeat, and the reader takes it with the newest text", async ({
    page,
  }) => {
    const id = await make("lapsed", text("Opening text."));
    expect(await takeLease(id, "sam")).toMatchObject({ held: true });
    await openDocument(page, id);
    await expect(editing(page)).toContainText("Sam Reyes is editing");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");

    // Sam saves, then his tab goes without letting go: a minute on, the lease has lapsed.
    await saveAs(id, "sam", text("Opening text. Sam's last words."));
    await ageLease(id, 61);
    await expect(body(page)).toHaveAttribute("contenteditable", "true", NEXT_POLL);
    await expect(body(page)).toHaveText("Opening text. Sam's last words.");
    await expect(editing(page)).toHaveCount(0);
    expect((await leaseOf(id)).holder).toBe("Dana Okafor");

    await caretAfter(page, "Opening text. Sam's last words.");
    await page.keyboard.type(" Dana's reply.");
    await expect(status(page)).toHaveText("Saved");
    await expect(staleNotice(page)).toHaveCount(0);
    expect((await documentRow(id)).body_text).toBe("Opening text. Sam's last words. Dana's reply.");
  });

  test("offline: what's typed says Offline, is kept in the browser, and saves once the connection is back", async ({
    page,
    context,
  }) => {
    const id = await make("offline", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");

    await context.setOffline(true);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed offline.");
    await expect(status(page)).toHaveText("Offline");
    await expect.poll(() => keptCopies(page, id)).toBe(1);
    expect((await documentRow(id)).body_text).toBe("Opening text.");

    // Back online it saves on its own (held a moment here, to see it go), and the browser's copy is let go.
    await page.route(`**/api/docs/${id}/save`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.continue();
    });
    await context.setOffline(false);
    await expect(status(page)).toHaveText("Saving…");
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe("Opening text. Typed offline.");
    await expect.poll(() => keptCopies(page, id)).toBe(0);
  });

  test("a tab closed offline: opening the document again offers the kept text back, and Restore saves it", async ({
    page,
    context,
  }) => {
    const id = await make("kept", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");

    await context.setOffline(true);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Kept in this browser.");
    await expect(status(page)).toHaveText("Offline");
    await expect.poll(() => keptCopies(page, id)).toBe(1);
    await page.close();
    await context.setOffline(false);

    const again = await context.newPage();
    await openDocument(again, id);
    await expect(body(again)).toHaveText("Opening text.");
    const offer = again.getByRole("region", { name: "Unsaved changes" });
    await expect(offer).toContainText("You have changes that weren't saved");
    await expectAccessible(again);
    await offer.getByRole("button", { name: "Restore" }).click();
    await expect(offer).toHaveCount(0);
    await expect(body(again)).toHaveText("Opening text. Kept in this browser.");
    await expect(status(again)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe("Opening text. Kept in this browser.");
    await expect.poll(() => keptCopies(again, id)).toBe(0);
  });

  test("a tab left open on an older build: its save is refused, it says to reload for the new version, and the text is offered back", async ({
    page,
  }) => {
    const id = await make("outdated", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");

    // An older build's saves don't say which document schema they know.
    await page.route(`**/api/docs/${id}/save`, async (route) => {
      const { schema, ...older } = JSON.parse(route.request().postData() ?? "{}") as {
        schema?: number;
      };
      expect(schema).toBeGreaterThan(0);
      await route.continue({ postData: JSON.stringify(older) });
    });
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed in the old tab.");
    const notice = page.getByRole("alert").filter({ hasText: "new version of Spector" });
    await expect(notice).toContainText("Reload the page to get the new version of Spector");
    await expect(notice).toContainText("This browser kept what you typed since");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    await expectAccessible(page);
    expect((await documentRow(id)).body_text).toBe("Opening text.");

    // Reloading doesn't ask, and the new build offers the text back.
    let asked = false;
    page.on("dialog", (dialog) => {
      asked = true;
      void dialog.accept();
    });
    await page.unroute(`**/api/docs/${id}/save`);
    await notice.getByRole("button", { name: "Reload" }).click();
    const offer = page.getByRole("region", { name: "Unsaved changes" });
    await expect(offer).toBeVisible();
    expect(asked).toBe(false);
    await expect(body(page)).toHaveText("Opening text.");
    await offer.getByRole("button", { name: "Restore" }).click();
    await expect(body(page)).toHaveText("Opening text. Typed in the old tab.");
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe("Opening text. Typed in the old tab.");
    await expect.poll(() => keptCopies(page, id)).toBe(0);
  });

  test("kept text offered, then the document opened again after Sam saved: offered to compare instead, kept until discarded, and typing saves on Sam's text", async ({
    page,
    context,
  }) => {
    // Compare, then Discard or a separate draft, on top of the rest.
    test.slow();
    const title = `${PREFIX} kept, then newer`;
    const id = await make("kept, then newer", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");
    await context.setOffline(true);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Kept in this browser.");
    await expect(status(page)).toHaveText("Offline");
    await expect.poll(() => keptCopies(page, id)).toBe(1);
    await page.close();
    await context.setOffline(false);

    const again = await context.newPage();
    await openDocument(again, id);
    const offer = again.getByRole("region", { name: "Unsaved changes" });
    await expect(offer).toBeVisible();

    // Dana goes to another page (this one is kept for Back), and Sam saves meanwhile.
    await sidebarLink(again, "Clients").click();
    await expect(again).toHaveURL(/\/clients(\?|$)/);
    await expect.poll(async () => (await leaseOf(id)).holder).toBeNull();
    await saveAs(id, "sam", text("Opening text. Sam's newer text."));

    // She opens it again from the Docs home: Sam's text, nothing offered to put on top of it, and what she kept
    // offered to compare instead. It's still in the browser.
    await again.getByRole("link", { name: "Docs", exact: true }).first().click();
    await again.getByRole("main").getByRole("link", { name: title, exact: true }).first().click();
    await expect(again).toHaveURL(`/docs/${id}`);
    await expect(body(again)).toHaveText("Opening text. Sam's newer text.");
    await expectLeaseSettled(again);
    await expect(body(again)).toHaveAttribute("contenteditable", "true");
    await expect(offer).toHaveCount(0);
    const conflict = conflictNotice(again);
    await expect(conflict).toBeVisible();
    await expect.poll(() => keptCopies(again, id)).toBe(1);

    // Compare: both, side by side, read-only. Discard asks first; Back keeps it.
    await conflict.getByRole("button", { name: "Compare" }).click();
    const dialog = again.getByRole("dialog", { name: "Compare your unsaved changes" });
    await expect(dialog.getByRole("region", { name: /^Your changes, kept at/ })).toContainText(
      "Opening text. Kept in this browser.",
    );
    await expect(dialog.getByRole("region", { name: "The document now" })).toContainText(
      "Opening text. Sam's newer text.",
    );
    await expectAccessible(again);
    await dialog.getByRole("button", { name: "Discard…" }).click();
    const confirm = again.getByRole("dialog", { name: "Discard your unsaved changes?" });
    await confirm.getByRole("button", { name: "Back" }).click();
    await dialog.getByRole("button", { name: "Discard…" }).click();
    await confirm.getByRole("button", { name: "Discard" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(conflict).toHaveCount(0);
    await expect.poll(() => keptCopies(again, id)).toBe(0);

    // What she types next goes on Sam's text, never on what she first read.
    await caretAfter(again, "Opening text. Sam's newer text.");
    await again.keyboard.type(" Dana's reply.");
    await expect(status(again)).toHaveText("Saved");
    await expect(staleNotice(again)).toHaveCount(0);
    expect((await documentRow(id)).body_text).toBe("Opening text. Sam's newer text. Dana's reply.");
  });

  test("kept text, while Sam edits and then hands over: no offer to restore, a conflict to compare, and Sam's text stays", async ({
    page,
    context,
  }) => {
    const id = await make("kept, handed over", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");
    await context.setOffline(true);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Kept in this browser.");
    await expect(status(page)).toHaveText("Offline");
    await expect.poll(() => keptCopies(page, id)).toBe(1);
    await page.close();
    await context.setOffline(false);

    // Sam has the lease when Dana opens it again: she reads, and isn't offered what she kept.
    await ageLease(id, 61);
    expect(await takeLease(id, "sam")).toMatchObject({ held: true });
    const again = await context.newPage();
    await openDocument(again, id);
    await expect(editing(again)).toContainText("Sam Reyes is editing");
    const offer = again.getByRole("region", { name: "Unsaved changes" });
    await expect(offer).toHaveCount(0);

    // Sam saves, and hands over to Dana: her editor takes his text, and still offers nothing.
    await saveAs(id, "sam", text("Opening text. Sam's newer text."));
    await editing(again).getByRole("button", { name: "Ask to edit" }).click();
    await expect(editing(again)).toContainText("Asked to edit");
    expect(await answerEditRequest(id, "sam", true)).toBe(true);
    await expect(body(again)).toHaveAttribute("contenteditable", "true", NEXT_POLL);
    await expect(body(again)).toHaveText("Opening text. Sam's newer text.");
    await expect(offer).toHaveCount(0);
    await expect(conflictNotice(again)).toBeVisible();
    await expect.poll(() => keptCopies(again, id)).toBe(1);
    expect((await documentRow(id)).body_text).toBe("Opening text. Sam's newer text.");
  });

  test("offline while someone else saved: the stale notice, the text kept, Reload offers it to compare and never sends it, and it saves as a separate draft", async ({
    page,
    context,
  }) => {
    // Compare, then Discard or a separate draft, on top of the rest.
    test.slow();
    const id = await make("offline stale", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");
    await expect.poll(async () => (await leaseOf(id)).holder).toBe("Dana Okafor");

    await context.setOffline(true);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed offline.");
    await expect(status(page)).toHaveText("Offline");
    await expect.poll(() => keptCopies(page, id)).toBe(1);

    // Offline, Dana's tab can't renew the lease: a minute on it has lapsed, and Sam saves.
    await ageLease(id, 61);
    await saveAs(id, "sam", text("Opening text. Sam's newer text."));
    await context.setOffline(false);

    const notice = staleNotice(page);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Sam Reyes saved it at");
    await expect(body(page)).toHaveText("Opening text. Typed offline.");
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    expect((await documentRow(id)).body_text).toBe("Opening text. Sam's newer text.");
    // Kept in the browser, to compare after the reload.
    await expect.poll(() => keptCopies(page, id)).toBe(1);

    const sent = savesSent(page, id);
    await notice.getByRole("button", { name: "Reload" }).click();
    await expect(body(page)).toHaveText("Opening text. Sam's newer text.");
    await expect(status(page)).toHaveText("Saved");
    await expect(conflictNotice(page)).toBeVisible();
    expect(sent.filter((save) => save.includes("Typed offline"))).toEqual([]);
    expect((await documentRow(id)).body_text).toBe("Opening text. Sam's newer text.");

    // Saved as a separate draft: a new document with her text, opened; this one keeps Sam's.
    await conflictNotice(page).getByRole("button", { name: "Compare" }).click();
    await page.getByRole("button", { name: "Save as a separate draft" }).click();
    await expect(page).not.toHaveURL(`/docs/${id}`);
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    const draft = page.url().split("/").at(-1)!;
    await expect(body(page)).toHaveText("Opening text. Typed offline.");
    expect((await documentRow(draft)).body_text).toBe("Opening text. Typed offline.");
    expect((await documentRow(id)).body_text).toBe("Opening text. Sam's newer text.");
    await expect.poll(() => keptCopies(page, id)).toBe(0);
    await deleteDocuments([draft]);
  });

  test("a save whose answer was lost, then the tab closed: reopened, it's saved, and nothing is offered", async ({
    page,
    context,
  }) => {
    const id = await make("lost answer", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");
    // Every save reaches the server, and its answer never comes back.
    await page.route(`**/api/docs/${id}/save`, async (route) => {
      await route.fetch().catch(() => undefined);
      await route.abort("connectionreset");
    });
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Landed.");
    await expect.poll(async () => (await documentRow(id)).body_text).toBe("Opening text. Landed.");
    await expect.poll(() => keptCopies(page, id)).toBe(1);
    await page.close();

    const again = await context.newPage();
    await openDocument(again, id);
    await expect(body(again)).toHaveText("Opening text. Landed.");
    await expectLeaseSettled(again);
    await expect(again.getByRole("region", { name: "Unsaved changes" })).toHaveCount(0);
    await expect(conflictNotice(again)).toHaveCount(0);
    await expect.poll(() => keptCopies(again, id)).toBe(0);
  });

  test("signed out: saving stops and says so, Sign in again opens a tab, and back here it saves", async ({
    page,
    context,
  }) => {
    const id = await make("signed out", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");

    const sent = savesSent(page, id);
    await context.clearCookies();
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed signed out.");
    await expect(status(page)).toContainText("You were signed out.");
    await expect.poll(() => keptCopies(page, id)).toBe(1);
    // It doesn't keep trying on its own: past the first two retries' waits, still the one save.
    const tried = sent.length;
    await page.waitForTimeout(3_500);
    expect(sent).toHaveLength(tried);
    expect((await documentRow(id)).body_text).toBe("Opening text.");

    const signIn = status(page).getByRole("link", { name: "Sign in again" });
    const [tab] = await Promise.all([page.waitForEvent("popup"), signIn.click()]);
    await tab.getByRole("button", { name: "Sign in as Dana" }).click();
    await expect(tab.getByRole("navigation", { name: "Main" })).toBeVisible();
    await tab.close();

    // Back in this tab (the browser says it's visible again), it tries once more, and saves.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(status(page)).toHaveText("Saved");
    expect((await documentRow(id)).body_text).toBe("Opening text. Typed signed out.");
    await expect.poll(() => keptCopies(page, id)).toBe(0);
  });

  test("a document deleted while it's open, or access removed: saving stops for good and says which", async ({
    page,
  }) => {
    const id = await make("deleted", text("Opening text."));
    await openDocument(page, id);
    await expect(status(page)).toHaveText("Saved");

    const sent = savesSent(page, id);
    await deleteDocuments([id]);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed after it went.");
    const gone = page
      .getByRole("alert")
      .filter({ hasText: "This document was deleted, or your access to it was removed" });
    await expect(gone).toBeVisible();
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    await expect(body(page)).toHaveText("Opening text. Typed after it went.");
    await expectAccessible(page);
    // Never tried again.
    await page.waitForTimeout(1_500);
    expect(sent).toHaveLength(1);

    // A save refused outright (403) says access was removed.
    const other = await make("forbidden", text("Opening text."));
    await page.route(`**/api/docs/${other}/save`, (route) =>
      route.fulfill({ status: 403, json: { error: "forbidden" } }),
    );
    await openDocument(page, other);
    await caretAfter(page, "Opening text.");
    await page.keyboard.type(" Typed after access went.");
    await expect(
      page.getByRole("alert").filter({ hasText: "Your access to this document was removed" }),
    ).toBeVisible();
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
  });

  test("the record's documents list shows a document started from it, back on the record", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    const card = page.getByRole("region", { name: /^Documents/ });
    await expectHydrated(page.getByRole("button", { name: "Actions", exact: true }));
    await expect(card.getByRole("link").first()).toBeVisible();

    await card.getByRole("button", { name: "New document" }).click();
    await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").pop()!;
    made.push(id);
    await expect(body(page)).toBeVisible();

    await page.goBack();
    await expect(card.locator(`a[href="/docs/${id}"]`)).toBeVisible();
  });
});
