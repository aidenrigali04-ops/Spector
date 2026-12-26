import { expect, test, type Locator, type Page } from "@playwright/test";
import { CHANNELS, choose, composer, expectAccessible, MESSAGES_AUTH, openChannel, pageAs, press, ready, said, send, sidebar, toChannel } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

const conversation = (page: Page) => page.getByRole("log", { name: /^Messages in #/ });
const panel = (page: Page) => page.getByRole("complementary", { name: "Thread" });
const replies = (page: Page) => panel(page).getByRole("log");
const replyBox = (within: Locator) => within.getByRole("textbox", { name: /^Reply to the thread in / });

const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
/** Opens the thread a message in the conversation starts, or could start. */
const openThread = async (page: Page, text: string) => {
  const m = said(conversation(page), text);
  await press(m, "Reply in thread");
  await expect(replyBox(panel(page))).toBeFocused();
};
const reply = async (page: Page, text: string) => {
  await replyBox(panel(page)).fill(text);
  await replyBox(panel(page)).press("Enter");
  await expect(said(replies(page), text)).toBeVisible();
};

test.describe("threads", () => {
  test("two people answer a thread beside the channel, which counts its replies and shows only those sent to it too", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    await goTo(page, CHANNELS.dispute);
    await goTo(sam, CHANNELS.dispute);
    await send(sam, `terms ${s}`);
    // The first with these words: a reply also sent to the channel quotes them.
    const root = conversation(page).getByRole("article").filter({ hasText: `terms ${s}` }).first();
    await expect(root).toBeVisible();
    await openThread(page, `terms ${s}`);
    await reply(page, `is 2.3 new ${s}`);

    await said(conversation(sam), `terms ${s}`).getByRole("button", { name: /^1 reply/ }).click();
    await expect(said(replies(sam), `is 2.3 new ${s}`)).toBeVisible();
    await reply(sam, `yes ${s}`);
    await expect(said(replies(page), `yes ${s}`)).toBeVisible();
    await expect(root.getByRole("button", { name: /^2 replies/ })).toBeVisible();
    for (const p of [page, sam]) await expect(conversation(p).getByText(new RegExp(`(is 2.3 new|yes) ${s}`))).toHaveCount(0);

    await panel(sam).getByRole("checkbox", { name: `Also send to #${CHANNELS.dispute}` }).check();
    await reply(sam, `for everyone ${s}`);
    await expect(said(conversation(page), `for everyone ${s}`)).toBeVisible();
    await expect(said(replies(page), `for everyone ${s}`)).toBeVisible();
    await expect(root.getByRole("button", { name: /^3 replies/ })).toBeVisible();
    await expectAccessible(page);
    await sam.context().close();
  });

  test("a thread is opened, answered, closed and opened again from the keyboard alone", async ({ page }) => {
    await goTo(page, CHANNELS.dispute);
    const s = Date.now();
    await send(page, `by the keys ${s}`);
    const m = said(conversation(page), `by the keys ${s}`);
    const start = m.getByRole("button", { name: "Reply in thread" });
    const until = async (key: string, there: Locator) =>
      expect(async () => {
        await page.keyboard.press(key);
        await expect(there).toBeFocused({ timeout: 100 });
      }).toPass({ intervals: [0] });
    await composer(page).focus();
    await until("Shift+Tab", m);
    await until("Tab", start);
    await page.keyboard.press("Enter");
    await expect(replyBox(panel(page))).toBeFocused();
    await page.keyboard.type(`answered ${s}`);
    await page.keyboard.press("Enter");
    await expect(said(replies(page), `answered ${s}`)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(m).toBeFocused();
    await page.keyboard.press("ControlOrMeta+.");
    await expect(replyBox(panel(page))).toBeFocused();
    await page.keyboard.press("ControlOrMeta+.");
    await expect(panel(page)).toHaveCount(0);
    await expect(m).toBeFocused();
  });

  test("a link to a reply opens its thread there, and tells someone walled off nothing", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.ridgeway);
    await send(page, `walled ${s}`);
    await openThread(page, `walled ${s}`);
    await reply(page, `walled reply ${s}`);
    const id = await said(replies(page), `walled reply ${s}`).getAttribute("data-message-id");
    const url = `${page.url().split("?")[0]}?m=${id}`;
    await page.goto(url, { waitUntil: "commit" });
    await expect(replies(page).locator("[data-highlighted]")).toContainText(`walled reply ${s}`);

    const priya = await pageAs(browser, "priya");
    await priya.goto(url, { waitUntil: "commit" });
    await expect(priya.getByRole("heading", { name: "This conversation isn't available" })).toBeVisible();
    for (const view of ["threads", "activity"]) {
      await priya.goto(`/messages/${view}`, { waitUntil: "commit" });
      await expect(priya.locator("section[aria-busy]")).toHaveCount(0);
      await expect(priya.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(priya.getByText(`${s}`)).toHaveCount(0);
    }
    await priya.context().close();
  });

  test("new replies to your threads are counted, read in Threads and answered there, until you turn them off", async ({ page, browser }) => {
    // Tall enough for every thread's end to be on screen, so that opening Threads reads them all.
    await page.setViewportSize({ width: 1280, height: 4_000 });
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    await send(page, `the review ${s}`);
    await openChannel(page, CHANNELS.general);
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await openThread(sam, `the review ${s}`);
    await reply(sam, `which matters ${s}`);

    await sidebar(page).getByRole("link", { name: /^Threads\s*, \d+ unread$/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Threads" })).toBeVisible();
    const card = page.getByRole("listitem").filter({ has: page.getByRole("log", { name: `Thread in #${CHANNELS.client}` }) }).filter({ hasText: `the review ${s}` });
    await expect(card.getByRole("separator", { name: "New messages" })).toBeVisible();
    const threads = sidebar(page).getByRole("link", { name: "Threads", exact: true });
    await expect(threads).toBeVisible();
    await expectAccessible(page);

    await card.getByRole("button", { name: `Reply to the thread in #${CHANNELS.client}` }).click();
    await expect(replyBox(card)).toBeFocused();
    await page.keyboard.type(`the open ones ${s}`);
    await page.keyboard.press("Enter");
    await expect(said(replies(sam), `the open ones ${s}`)).toBeVisible();

    await card.getByRole("button", { name: "Turn off notifications for replies" }).click();
    await expect(card.getByRole("button", { name: "Get notified about new replies" })).toBeVisible();
    await toChannel(page, CHANNELS.general);
    await reply(sam, `thanks ${s}`);
    // Dana's own stream has it by the time the next message is here.
    await openChannel(sam, CHANNELS.general);
    await send(sam, `done with the review ${s}`);
    await expect(conversation(page).getByText(`done with the review ${s}`)).toBeVisible();
    await expect(threads).toBeVisible();
    await sam.context().close();
  });

  test("a half-written reply is kept, listed in Drafts & sent, and opens in its thread", async ({ page }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.dispute);
    await send(page, `unfinished ${s}`);
    await openThread(page, `unfinished ${s}`);
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().postData()?.includes(`half a reply ${s}`)));
    await replyBox(panel(page)).fill(`half a reply ${s}`);
    await saved;
    await sidebar(page).getByRole("link", { name: "Drafts & sent" }).click();
    await page.getByRole("listitem").filter({ hasText: `half a reply ${s}` }).getByRole("link").click();
    await expect(replyBox(panel(page))).toHaveValue(`half a reply ${s}`);
    await expect(said(replies(page), `unfinished ${s}`)).toBeVisible();
    await expect(composer(page)).toHaveValue("");
    await replyBox(panel(page)).fill("");
  });

  test("a file stays on a reply while its thread is closed, and goes with it", async ({ page }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.dispute);
    await send(page, `the signed copy ${s}`);
    await openThread(page, `the signed copy ${s}`);
    await panel(page).getByLabel("Files to attach").setInputFiles({ name: `signed-${s}.txt`, mimeType: "text/plain", buffer: Buffer.from("Synthetic lease") });
    await replyBox(panel(page)).fill(`here it is ${s}`);
    await replyBox(panel(page)).press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await openThread(page, `the signed copy ${s}`);
    await expect(replyBox(panel(page))).toHaveValue(`here it is ${s}`);
    await expect(panel(page).getByRole("list", { name: "Attached files" })).toContainText(`signed-${s}.txt`);
    await expect(panel(page).getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await replyBox(panel(page)).press("Enter");
    const m = said(replies(page), `here it is ${s}`);
    const link = m.getByRole("link", { name: new RegExp(`signed-${s}`) });
    expect(await (await page.request.get((await link.getAttribute("href"))!)).text()).toBe("Synthetic lease");
    await expect(panel(page).getByRole("list", { name: "Attached files" })).toHaveCount(0);
  });

  test("a task made from a message is on it for both, is told to the thread and is finished from its card", async ({ page, browser }) => {
    const s = Date.now();
    const text = `redline section 5.1 ${s}`;
    const sam = await pageAs(browser, "sam");
    await goTo(page, CHANNELS.dispute);
    await goTo(sam, CHANNELS.dispute);
    const dialog = page.getByRole("dialog", { name: "Create or link a task" });
    const tell = page.getByRole("dialog", { name: "Tell the thread?" });
    // The matter's other open task.
    const other = `check the exhibits ${s}`;
    await send(page, other);
    await choose(page, said(conversation(page), other), "Create or link a task");
    await dialog.getByRole("button", { name: "Create task" }).click();
    await tell.getByRole("button", { name: "Not now" }).click();
    await send(page, text);
    await choose(page, said(conversation(page), text), "Create or link a task");
    await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(text);
    await dialog.getByRole("combobox", { name: "Owner" }).click();
    await page.getByRole("option", { name: "Sam Reyes" }).click();
    await dialog.getByRole("button", { name: "Create task" }).click();
    await tell.getByRole("button", { name: "Post in the thread" }).click();
    await expect(tell).toHaveCount(0);
    // Asked for once more, it says there's one, and offers the matter's others.
    const onDana = said(conversation(page), text);
    await choose(page, onDana, "Create or link a task");
    await expect(dialog).toContainText("This message already has this task: Sam Reyes.");
    await dialog.getByRole("radio", { name: "Existing task" }).click();
    await expect(dialog.getByRole("button", { name: text })).toHaveCount(0);
    await dialog.getByRole("list", { name: "Open tasks" }).getByRole("button", { name: other }).click();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Link task" }).click();
    await tell.getByRole("button", { name: "Not now" }).click();
    await expect(onDana.getByRole("checkbox")).toHaveCount(2);

    const onSam = said(conversation(sam), text);
    await expect(onSam).toContainText("Task for you");
    await onSam.getByRole("button", { name: /^1 reply/ }).click();
    await expect(said(replies(sam), "Linked a task to this message.")).toBeVisible();
    await onSam.getByRole("checkbox", { name: `Done: ${text}` }).check();
    await expect(onDana.getByRole("checkbox", { name: `Done: ${text}` })).toBeChecked();
    await sam.context().close();
  });

  test("in a narrow window the thread covers the conversation, and Back closes it, its own or the browser's", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await goTo(page, CHANNELS.dispute);
    await send(page, `small screen ${s}`);
    const at = page.url();
    await page.setViewportSize({ width: 390, height: 844 });
    await openThread(page, `small screen ${s}`);
    await expect(conversation(page)).toBeHidden();
    await reply(page, `it fits ${s}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expectAccessible(page);
    await panel(page).getByRole("button", { name: "Back to the conversation" }).click();
    await expect(said(conversation(page), `small screen ${s}`)).toBeFocused();
    await openThread(page, `small screen ${s}`);
    // News elsewhere refreshes the page meanwhile: the conversation is still where it was, one step back.
    await send(sam, `meanwhile ${s}`);
    await expect(page.locator("a[data-unread]", { hasText: CHANNELS.general })).toHaveCount(1);
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(said(conversation(page), `small screen ${s}`)).toBeFocused();
    expect(page.url()).toBe(at);
    await page.setViewportSize({ width: 1280, height: 720 });
    await ready(page);
    await sam.context().close();
  });
});
