import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, composer, expectAccessible, expectMenuAccessible, log, MESSAGES_AUTH, openChannel, openDirect, pageAs, press, ready, said, send, sidebar, toChannel } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

/*
 * Being told of new messages outside the page. A headless browser shows no notifications, so the page's own are kept in
 * a list here instead, in each of its tabs. One tab asks every twenty seconds; coming back online has it ask at once.
 */

interface Told {
  title: string;
  body?: string;
  onclick?: () => void;
}
const listen = (page: Page) =>
  page.context().addInitScript(() => {
    const told: unknown[] = [];
    Object.assign(window, {
      told,
      Notification: class {
        static permission = "granted";
        static async requestPermission() {
          return "granted";
        }
        title: string;
        body?: string;
        constructor(title: string, options: { body?: string } = {}) {
          this.title = title;
          this.body = options.body;
          told.push(this);
        }
        close() {}
      },
    });
  });
const told = (page: Page) => page.evaluate(() => (window as unknown as { told: Told[] }).told.map(({ title, body }) => `${title}: ${body}`));
/** Clicks the last one that was shown. */
const open = (page: Page) => page.evaluate(() => (window as unknown as { told: Told[] }).told.at(-1)!.onclick!());
const askNow = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event("online")));
/** Asks until it's been told of, by the tab that asks or by another. */
const isTold = (page: Page, what: RegExp | string, by = page) =>
  expect
    .poll(
      async () => {
        await askNow(page);
        return told(by);
      },
      { intervals: [700] },
    )
    .toContainEqual(typeof what === "string" ? what : expect.stringMatching(what));
const row = (page: Page, channel: string) => sidebar(page).getByRole("link", { name: new RegExp(`^${channel} channel`) });
const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
const inApp = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Messages/ });
/** Another page of Spector, with a first look behind it: what comes from now on is news there. */
async function elsewhere(page: Page) {
  const looked = page.waitForResponse((r) => r.url().includes("/api/messages/notices") && r.ok());
  await page.goto("/clients", { waitUntil: "commit" });
  await looked;
  await expect(inApp(page)).toBeVisible();
}

test.describe("notifications", () => {
  test("a direct message is told of on any page of Spector, once, and a click opens it beside that page", async ({ page, browser }) => {
    const s = Date.now();
    await listen(page);
    await goTo(page, CHANNELS.general);
    await page.keyboard.press("Shift+Escape");
    await elsewhere(page);
    await expect(inApp(page)).toHaveAccessibleName("Messages");
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    // Said to everyone, it isn't said to you.
    await send(sam, `to the room ${s}`);
    await openDirect(sam, "Dana Okafor");
    await send(sam, `are you in ${s}`);
    await isTold(page, `Sam Reyes: are you in ${s}`);
    await expect(inApp(page)).toHaveAccessibleName(/^Messages\s*, 1 waiting for you$/);
    await askNow(page);
    await page.waitForTimeout(500);
    expect(await told(page)).toEqual([`Sam Reyes: are you in ${s}`]);
    const opened = page.context().waitForEvent("page");
    await open(page);
    const beside = await opened;
    await expect(beside.locator("[data-highlighted]")).toContainText(`are you in ${s}`);
    // Read there, it doesn't wait here anymore, and this page is as it was.
    await expect(inApp(page)).toHaveAccessibleName("Messages");
    expect(new URL(page.url()).pathname).toBe("/clients");

    // The tab that's on Messages tells of the next one, and opens it.
    await toChannel(beside, CHANNELS.general);
    await send(sam, `or are you out ${s}`);
    await isTold(page, `Sam Reyes: or are you out ${s}`, beside);
    expect(await told(page)).toHaveLength(1);
    await open(beside);
    await expect(beside.locator("[data-highlighted]")).toContainText(`or are you out ${s}`);
    expect(page.context().pages()).toHaveLength(2);
    await sam.context().close();
  });

  test("nothing is told of what's in front of you, or while you're paused, and colleagues see that you are", async ({ page, browser }) => {
    const s = Date.now();
    await listen(page);
    await goTo(page, CHANNELS.general);
    await openDirect(page, "Sam Reyes");
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await openDirect(sam, "Dana Okafor");
    await send(sam, `right here ${s}`);
    await expect(said(log(page), `right here ${s}`)).toBeVisible();
    await askNow(page);
    await page.waitForTimeout(500);
    expect(await told(page)).toEqual([]);

    await composer(page).fill("/dnd 1 hour");
    await composer(page).press("Enter");
    await expect(page.getByText(/^Notifications are paused until /)).toBeVisible();
    await expect(sam.getByText(/^Dana Okafor has notifications paused until /)).toBeVisible();
    await expect(page.getByRole("button", { name: /^You: .*notifications paused$/ })).toBeVisible();
    await elsewhere(page);
    await send(sam, `no hurry ${s}`);
    await askNow(page);
    await expect(inApp(page)).toHaveAccessibleName(/^Messages\s*, 1 waiting for you$/);
    expect(await told(page)).toEqual([]);
    // Back on, what came meanwhile isn't told of afterwards. What comes next is.
    await goTo(page, CHANNELS.general);
    await page.getByRole("button", { name: /^You: / }).click();
    await expectMenuAccessible(page);
    await page.getByRole("menuitem", { name: "Resume notifications" }).click();
    await expect(sam.getByText(/^Dana Okafor has notifications paused/)).toHaveCount(0);
    await elsewhere(page);
    await send(sam, `now then ${s}`);
    await isTold(page, `Sam Reyes: now then ${s}`);
    expect(await told(page)).toHaveLength(1);
    await sam.context().close();
  });

  test("a channel notifies you of what you choose for it, and without what was said if you'd rather", async ({ page, browser }) => {
    const s = Date.now();
    await listen(page);
    await goTo(page, CHANNELS.general);
    const about = async (choice: string | RegExp) => {
      await row(page, CHANNELS.client).click({ button: "right" });
      await page.getByRole("menuitem", { name: "Notify me about" }).click();
      await page.getByRole("menuitemradio", { name: choice }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
    };
    const previews = async () => {
      await page.getByRole("button", { name: "Marrow & Lisle LLP", exact: true }).click();
      await page.getByRole("menuitem", { name: "Preferences" }).click();
      const dialog = page.getByRole("dialog", { name: "Preferences" });
      await expect(dialog.getByRole("switch").first()).toBeVisible();
      await expectAccessible(page);
      await dialog.getByText("Show who wrote, and what").click();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    };
    await about("All messages");
    await elsewhere(page);
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await send(sam, `for everyone here ${s}`);
    await isTold(page, new RegExp(`^Sam Reyes in #${CHANNELS.client}: for everyone here ${s}$`));

    await goTo(page, CHANNELS.general);
    await previews();
    await elsewhere(page);
    await send(sam, `on a shared screen ${s}`);
    await isTold(page, "Spector: You have a new message.");
    expect((await told(page)).join()).not.toContain("shared screen");
    await goTo(page, CHANNELS.general);
    await previews();
    await about(/^Default/);
    await sam.context().close();
  });

  test("a reminder that's due is told of wherever you are in Spector", async ({ page, request }) => {
    const text = `send the engagement letter ${Date.now()}`;
    await listen(page);
    await goTo(page, CHANNELS.general);
    await send(page, text);
    const m = said(log(page), text);
    const message = await m.getAttribute("data-message-id");
    await press(m, "Save for later");
    await expect(m.getByText("Saved for later")).toBeVisible();
    await page.getByRole("navigation", { name: "Messages" }).getByRole("link", { name: /^Later/ }).click();
    const saved = page.getByRole("listitem").filter({ hasText: text });
    await saved.getByRole("button", { name: "Remind me" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^In 20 minutes/ }).click();
    await expect(saved).toContainText(/Reminder (today|tomorrow) at/);
    await elsewhere(page);
    expect((await request.post("/api/messages/e2e", { data: { op: "reminder-due", message } })).ok()).toBe(true);
    await isTold(page, `Reminder: You in #${CHANNELS.general}: ${text}`);
    const opened = page.context().waitForEvent("page");
    await open(page);
    await expect((await opened).locator("[data-highlighted]")).toContainText(text);
  });

  test("a walled matter's messages are never told of to someone behind the wall", async ({ page, browser }) => {
    const s = Date.now();
    const priya = await pageAs(browser, "priya");
    await listen(priya);
    await goTo(priya, CHANNELS.general);
    await elsewhere(priya);
    await goTo(page, CHANNELS.ridgeway);
    await send(page, `the price is final ${s}`);
    await toChannel(page, CHANNELS.dispute);
    await composer(page).pressSequentially("@priya");
    await composer(page).press("Enter");
    await composer(page).pressSequentially(`can you take this ${s}`);
    await composer(page).press("Enter");
    await isTold(priya, new RegExp(`can you take this ${s}`));
    expect((await told(priya)).join()).not.toMatch(/ridgeway|price is final/i);
    await priya.context().close();
  });

  test("the tab says how much waits for you while Messages is open", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.general);
    await page.keyboard.press("Shift+Escape");
    await expect(page).toHaveTitle(/^(?!\()/);
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await openDirect(sam, "Dana Okafor");
    await send(sam, `one ${s}`);
    await expect(page).toHaveTitle(/^\(1\) /);
    await openDirect(page, "Sam Reyes");
    await expect(page).toHaveTitle(/^(?!\()/);
    await ready(page);
    await sam.context().close();
  });
});
