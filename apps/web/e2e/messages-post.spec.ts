import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, choose, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

/** Where a message is sent. */
const POST = "**/api/messages/post";
/** Presses Enter on it, and waits for nothing. */
const write = async (page: Page, text: string) => {
  await composer(page).fill(text);
  await composer(page).press("Enter");
};
const shown = (page: Page, text: string) => log(page).getByRole("article").filter({ hasText: text });
/** On screen as the database has it. */
const stored = (page: Page, text: string) => log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text });
/**
 * Empties the field and waits for the server to keep that. The server keeps what's typed, so a test that leaves before
 * the emptied draft is saved hands what it typed to the next one, which finds it in the field with the caret before it.
 */
const clearDraft = async (page: Page) => {
  const saved = page.waitForResponse(
    (r) => r.request().method() === "POST" && !!r.request().headers()["next-action"] && !!r.request().postData()?.includes('"text":""'),
  );
  await composer(page).fill("");
  await saved;
};
/** What this browser still has to send. */
const waiting = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes(":unsent/")));

test.describe("post, edit and delete", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.client);
  });

  test("Enter sends and Shift+Enter starts a new line", async ({ page }) => {
    const stamp = Date.now();
    await composer(page).fill(`first line ${stamp}`);
    await composer(page).press("Shift+Enter");
    await composer(page).pressSequentially(`second line ${stamp}`);
    await composer(page).press("Enter");
    const message = log(page).getByRole("article").filter({ hasText: `first line ${stamp}` });
    await expect(message).toContainText(`second line ${stamp}`);
    await expect(composer(page)).toHaveValue("");
  });

  test("a double Enter creates one message", async ({ page }) => {
    const text = `once ${Date.now()}`;
    await composer(page).fill(text);
    await composer(page).press("Enter");
    await composer(page).press("Enter");
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
    // Stored before the reload: a reload ends a send still on its way.
    await expect(log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ has: page.getByText(text, { exact: true }) })).toHaveCount(1);
    await page.reload({ waitUntil: "commit" });
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
  });

  test("Up edits the last message in place, and Esc cancels", async ({ page }) => {
    const text = `to edit ${Date.now()}`;
    await send(page, text);
    await composer(page).press("ArrowUp");
    const box = page.getByRole("textbox", { name: "Edit message" });
    await expect(box).toBeFocused();
    await box.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
    await composer(page).press("ArrowUp");
    await box.fill(`${text} (fixed)`);
    await box.press("Enter");
    const message = log(page).getByRole("article").filter({ hasText: `${text} (fixed)` });
    await expect(message).toContainText("(edited)");
  });

  test("deleting asks first, then leaves the deleted line", async ({ page }) => {
    const text = `to delete ${Date.now()}`;
    await send(page, text);
    const message = log(page).getByRole("article").filter({ hasText: text });
    await choose(page, message, "Delete message");
    const dialog = page.getByRole("dialog", { name: "Delete message?" });
    await expect(dialog).toContainText("A record of it stays with the firm.");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(0);
    await expect(log(page).getByText("This message was deleted.").last()).toBeVisible();
  });

  test("messages written offline wait in order, and go out by themselves once there's a connection", async ({ page, context }) => {
    const s = Date.now();
    const texts = ["first", "second", "third"].map((n) => `${n} ${s}`);
    await context.setOffline(true);
    for (const text of texts) await write(page, text);
    await expect(page.getByText("You’re offline. 3 messages go out when you’re back.")).toBeVisible();
    for (const text of texts) await expect(shown(page, text)).toContainText("Waiting to send");
    await context.setOffline(false);
    for (const text of texts) await expect(stored(page, text)).toHaveCount(1);
    await expect(page.getByText(/^You’re offline/)).toHaveCount(0);
    await expect.poll(() => waiting(page)).toEqual([]);
    // As everyone else has them: each once, as they were written.
    await page.reload({ waitUntil: "commit" });
    await expect(shown(page, String(s))).toHaveText(texts.map((t) => new RegExp(t)));
  });

  test("a waiting message outlives its page, and goes out from any other of Spector", async ({ page, context }) => {
    const text = `outlives its page ${Date.now()}`;
    await context.setOffline(true);
    await write(page, text);
    await expect(shown(page, text)).toContainText("Waiting to send");
    await page.close();
    await context.setOffline(false);
    const other = await context.newPage();
    await other.goto("/clients", { waitUntil: "commit" });
    await expect.poll(() => waiting(other)).toEqual([]);
    await other.goto("/messages", { waitUntil: "commit" });
    await openChannel(other, CHANNELS.client);
    await expect(stored(other, text)).toHaveCount(1);
  });

  test("one that's refused says why and is marked in the sidebar, the rest go on, and Retry sends it", async ({ page }) => {
    const s = Date.now();
    await page.route(POST, (route) => (route.request().postData()?.includes(`refused ${s}`) ? route.fulfill({ json: { ok: false, error: "Not this one." } }) : route.fallback()));
    await write(page, `refused ${s}`);
    await write(page, `goes on ${s}`);
    await expect(stored(page, `goes on ${s}`)).toHaveCount(1);
    const refused = shown(page, `refused ${s}`);
    await expect(refused.getByRole("alert")).toContainText("Not this one.");
    // Its conversation, and Drafts & sent, which lists it.
    const marked = sidebar(page).getByRole("link", { name: /, a message wasn’t sent$/ });
    await expect(marked).toHaveCount(2);
    await expect(marked.first()).toHaveAccessibleName(/^Drafts & sent/);
    await expectAccessible(page);
    await page.unroute(POST);
    await refused.getByRole("button", { name: "Retry" }).click();
    await expect(stored(page, `refused ${s}`)).toHaveCount(1);
    await expect(refused.getByRole("alert")).toHaveCount(0);
    await expect(marked).toHaveCount(0);
  });

  test("one that's waiting can be deleted, and is never sent", async ({ page, context }) => {
    const s = Date.now();
    await context.setOffline(true);
    await write(page, `better not ${s}`);
    await write(page, `this instead ${s}`);
    await shown(page, `better not ${s}`).getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete message?" }).getByRole("button", { name: "Delete" }).click();
    await expect(shown(page, `better not ${s}`)).toHaveCount(0);
    await context.setOffline(false);
    await expect(stored(page, `this instead ${s}`)).toHaveCount(1);
    await page.reload({ waitUntil: "commit" });
    await expect(shown(page, String(s))).toHaveText([/this instead/]);
  });

  test("offline, what would leave the page says so and stays", async ({ page, context }) => {
    const at = page.url();
    await composer(page).fill("half a thought, offline");
    await context.setOffline(true);
    await sidebar(page).getByRole("link", { name: new RegExp(`^${CHANNELS.general} channel`) }).click();
    await expect(page.getByText("You’re offline. That opens once you’re back.")).toBeVisible();
    await composer(page).press("Alt+ArrowDown");
    await expect(composer(page)).toHaveValue("half a thought, offline");
    expect(page.url()).toBe(at);
    await context.setOffline(false);
    await openChannel(page, CHANNELS.general);
    await openChannel(page, CHANNELS.client);
    await clearDraft(page);
  });

  test("a connection that goes while the page is being refreshed leaves it open, with what's typed on it", async ({ page, context, browser }) => {
    const sam = await pageAs(browser, "sam");
    await sam.goto("/messages", { waitUntil: "commit" });
    await openChannel(sam, CHANNELS.client);
    /** The router's own requests, and not those for pages that may be opened later. */
    const forPage = (r: { url: () => string; headers: () => Record<string, string> }) => new URL(r.url()).searchParams.has("_rsc") && !r.headers()["next-router-prefetch"];
    const asked = Promise.withResolvers<void>();
    const gone = Promise.withResolvers<void>();
    let lost = 0;
    await page.route(
      (url) => url.searchParams.has("_rsc"),
      async (route) => {
        if (lost || !forPage(route.request())) return route.continue();
        lost += 1;
        asked.resolve();
        await gone.promise;
        await route.abort("internetdisconnected");
      },
    );
    // What Sam writes is read as it comes, and the page refreshed for that.
    await send(sam, `are you in today ${Date.now()}`);
    await asked.promise;
    await composer(page).pressSequentially("on my way to c");
    await context.setOffline(true);
    gone.resolve();
    await expect(page.getByText("You’re offline. Messages you write go out when you’re back.")).toBeVisible();
    // Long enough for the browser to have gone to its own page.
    await page.waitForTimeout(1_000);
    await composer(page).pressSequentially("ourt");
    await expect(composer(page)).toHaveValue("on my way to court");
    const refreshed = page.waitForResponse((r) => forPage(r.request()) && r.ok());
    await context.setOffline(false);
    await refreshed;
    await expect(composer(page)).toHaveValue("on my way to court");
    await clearDraft(page);
    await sam.context().close();
  });

  test("a send whose answer is lost shows once, as sent, with nothing left to send", async ({ page }) => {
    const text = `answer lost ${Date.now()}`;
    let lost = 0;
    await page.route(POST, async (route) => {
      if (lost || !route.request().postData()?.includes(text)) return route.fallback();
      lost += 1;
      // The server gets the message and stores it; the page only sees the connection drop. It asks again by itself.
      await route.fetch();
      await route.abort("connectionreset");
    });
    await write(page, text);
    await expect(stored(page, text)).toHaveCount(1);
    expect(lost).toBe(1);
    await expect.poll(() => waiting(page)).toEqual([]);
    await page.reload({ waitUntil: "commit" });
    await expect(shown(page, text)).toHaveCount(1);
  });

  test("a draft survives switching channels", async ({ page }) => {
    await composer(page).fill("half a thought");
    await openChannel(page, CHANNELS.general);
    await openChannel(page, CHANNELS.client);
    await expect(composer(page)).toHaveValue("half a thought");
    await clearDraft(page);
  });

  test("past 40,000 characters Send is off and the field says why", async ({ page }) => {
    await composer(page).fill("a".repeat(40_001));
    await expect(page.getByText("Messages can be up to 40,000 characters.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});
