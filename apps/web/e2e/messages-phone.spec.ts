import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { expectHydrated } from "./docs-support";
import { CHANNELS, composer, expectAccessible, log, MESSAGES_AUTH, pageAs, said, sidebar } from "./messages-support";

/*
 * Messages on a phone, with a finger: one thing at a time, the list or a conversation, and a way back from each. The
 * other specs' helpers point with a mouse and send with Enter, which a phone doesn't, so this one has its own.
 */

test.use({ storageState: MESSAGES_AUTH.dana, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });

const tabs = (page: Page) => page.getByRole("navigation", { name: "Messages" });
const back = (page: Page) => page.getByRole("link", { name: "Back", exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const FIRM = "Marrow & Lisle LLP";
const row = (page: Page, channel: string) => sidebar(page).getByRole("link", { name: new RegExp(`^${channel} channel`) });

const home = async (page: Page) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await expect(page).toHaveURL(/\/messages\/home$/);
  await expect(heading(page, FIRM)).toBeVisible();
  await expectHydrated(sidebar(page).getByRole("link").first());
};
const openFromHome = async (page: Page, channel: string) => {
  await row(page, channel).tap();
  await expect(heading(page, channel)).toBeVisible();
  await expect(composer(page)).toBeVisible();
  await expectHydrated(composer(page));
};
/** Writes in the composer and presses Send. */
const say = async (page: Page, text: string) => {
  await composer(page).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).tap();
  await expect(said(log(page), text)).toBeVisible();
};
/** Holds a finger on a message until its actions open, then lifts it. */
const hold = async (page: Page, message: Locator): Promise<Locator> => {
  const finger = await page.context().newCDPSession(page);
  // A finger only reaches what's on the screen.
  await message.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await message.boundingBox())!;
  await finger.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
  const sheet = page.getByRole("dialog", { name: /’s message$/ });
  await expect(sheet).toBeVisible();
  await finger.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await finger.detach();
  return sheet;
};
/** Nothing is wider than the screen. */
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

test.describe("on a phone", () => {
  test("Messages opens on the list, a conversation has the whole screen, and Back goes to the list", async ({ page }) => {
    await home(page);
    for (const tab of ["Home", "DMs", "Activity"]) await expect(tabs(page).getByRole("link", { name: new RegExp(`^${tab}`) })).toBeVisible();
    await expect(tabs(page).getByRole("button", { name: /^You/ })).toBeVisible();
    await expect(tabs(page).getByRole("link", { name: /^Later/ })).toBeHidden();
    await expect(sidebar(page).getByRole("link", { name: /^Later/ })).toBeVisible();
    await fits(page);
    await expectAccessible(page);

    await openFromHome(page, CHANNELS.dispute);
    await expect(tabs(page)).toBeHidden();
    await expect(sidebar(page)).toBeHidden();
    // A keyboard over half the screen is for whoever asks for it.
    await expect(composer(page)).not.toBeFocused();
    await fits(page);
    await expectAccessible(page);
    await back(page).tap();
    await expect(heading(page, FIRM)).toBeVisible();
    await expect(tabs(page)).toBeVisible();

    // From a link, with nothing of Messages before it, Back goes to the list as well.
    await openFromHome(page, CHANNELS.general);
    const link = page.url();
    await page.goto("/clients", { waitUntil: "commit" });
    await page.goto(link, { waitUntil: "commit" });
    await expect(composer(page)).toBeVisible();
    await expectHydrated(composer(page));
    await back(page).tap();
    await expect(page).toHaveURL(/\/messages\/home$/);
  });

  test("Back returns to a list as it was left", async ({ page }) => {
    await home(page);
    await tabs(page).getByRole("link", { name: /^DMs/ }).tap();
    const find = page.getByRole("textbox", { name: "Find a direct message" });
    await find.fill("priya");
    const direct = page.getByRole("main").getByRole("listitem").filter({ visible: true });
    await expect(direct).toHaveCount(2);
    await direct.filter({ hasNotText: "Sam" }).getByRole("link").tap();
    await expect(heading(page, "Priya Natarajan")).toBeVisible();
    await expect(tabs(page)).toBeHidden();
    await back(page).tap();
    await expect(heading(page, "Direct messages")).toBeVisible();
    await expect(find).toHaveValue("priya");
    await expect(direct).toHaveCount(2);

    await tabs(page).getByRole("link", { name: /^Home/ }).tap();
    await sidebar(page).getByRole("link", { name: /^Later/ }).tap();
    await expect(heading(page, "Later")).toBeVisible();
    await expect(tabs(page).getByRole("link", { name: /^Home/ })).toHaveAttribute("aria-current", "page");
    await fits(page);
    await back(page).tap();
    await expect(heading(page, FIRM)).toBeVisible();
  });

  test("Enter is a new line and Send sends, and formatting is there while you write", async ({ page }) => {
    const s = Date.now();
    await home(page);
    await openFromHome(page, CHANNELS.client);
    const formatting = page.getByRole("toolbar", { name: "Formatting" });
    await expect(formatting).toBeHidden();
    await composer(page).tap();
    await expect(formatting).toBeVisible();
    await page.keyboard.type(`first line ${s}`);
    await page.keyboard.press("Enter");
    await page.keyboard.type(`second line ${s}`);
    await expect(composer(page)).toHaveValue(`first line ${s}\nsecond line ${s}`);
    await expectAccessible(page);
    await page.getByRole("button", { name: "Send", exact: true }).tap();
    await expect(said(log(page), `first line ${s}`)).toContainText(`second line ${s}`);
    await expect(composer(page)).toHaveValue("");
    // The keyboard stays up for what's written next.
    await expect(composer(page)).toBeFocused();
  });

  test("a message that's held shows what can be done with it: react, save, change it", async ({ page }) => {
    const s = Date.now();
    await home(page);
    await openFromHome(page, CHANNELS.dispute);
    await say(page, `stays ${s}`);
    await say(page, `held ${s}`);
    const m = said(log(page), `held ${s}`);
    let sheet = await hold(page, m);
    await expect(sheet).toHaveAccessibleName("Dana Okafor’s message");
    await expectAccessible(page);
    await sheet.getByRole("button", { name: /^React with / }).first().tap();
    await expect(sheet).toHaveCount(0);
    await expect(m.getByRole("list", { name: "Reactions" }).getByRole("button")).toHaveCount(1);
    sheet = await hold(page, m);
    await sheet.getByRole("button", { name: "Save for later" }).tap();
    await expect(m).toContainText("Saved for later");
    sheet = await hold(page, m);
    await sheet.getByRole("button", { name: "Edit message" }).tap();
    const box = page.getByRole("textbox", { name: "Edit message" });
    await expect(box).toBeFocused();
    await box.fill(`changed ${s}`);
    await box.press("Enter");
    await page.keyboard.type("with a second line");
    await page.getByRole("button", { name: "Save", exact: true }).tap();
    await expect(said(log(page), `changed ${s}`)).toContainText("with a second line");
    await expect(said(log(page), `changed ${s}`)).toContainText("(edited)");
    // A tap alone does nothing to a message.
    await said(log(page), `changed ${s}`).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    sheet = await hold(page, said(log(page), `changed ${s}`));
    await sheet.getByRole("button", { name: "Delete message" }).tap();
    await page.getByRole("dialog", { name: "Delete message?" }).getByRole("button", { name: "Delete" }).tap();
    await expect(said(log(page), `changed ${s}`)).toHaveCount(0);

    // The phone's own Back closes what covers the conversation, and then leaves it.
    sheet = await hold(page, said(log(page), `stays ${s}`));
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(heading(page, CHANNELS.dispute)).toBeVisible();
    await page.goBack();
    await expect(heading(page, FIRM)).toBeVisible();
  });

  test("a thread covers its conversation, and the phone's own Back closes it, with what's half written kept", async ({ page, browser }) => {
    const s = Date.now();
    await home(page);
    await openFromHome(page, CHANNELS.dispute);
    await say(page, `starts a thread ${s}`);
    await composer(page).fill(`half written ${s}`);
    const sheet = await hold(page, said(log(page), `starts a thread ${s}`));
    await sheet.getByRole("button", { name: "Reply in thread" }).tap();
    const thread = page.getByRole("complementary", { name: "Thread" });
    await expect(thread).toBeVisible();
    await expect(composer(page)).toBeHidden();
    const reply = thread.getByRole("textbox", { name: /^Reply to the thread in / });
    await reply.fill(`answered ${s}`);
    await thread.getByRole("button", { name: "Send", exact: true }).tap();
    await expect(said(thread.getByRole("log"), `answered ${s}`)).toBeVisible();
    await fits(page);
    await expectAccessible(page);
    // What others write meanwhile refreshes the page under it, and Back still closes only the thread.
    const sam = await pageAs(browser, "sam");
    await sam.goto(page.url(), { waitUntil: "commit" });
    await expect(composer(sam)).toBeVisible();
    await expectHydrated(composer(sam));
    await say(sam, `news ${s}`);
    await sam.context().close();
    await page.goBack();
    await expect(thread).toHaveCount(0);
    await expect(heading(page, CHANNELS.dispute)).toBeVisible();
    await expect(composer(page)).toHaveValue(`half written ${s}`);
    await expect(said(log(page), `news ${s}`)).toBeVisible();
    await expect(said(log(page), `starts a thread ${s}`).getByRole("button", { name: /^1 reply/ })).toBeVisible();
    await composer(page).fill("");
    await page.goBack();
    await expect(heading(page, FIRM)).toBeVisible();
  });

  test("search from the list, open what's found, and come back to the results", async ({ page }) => {
    const s = Date.now();
    await home(page);
    await openFromHome(page, CHANNELS.client);
    await say(page, `the escrow letter ${s}`);
    await back(page).tap();
    const box = page.getByRole("combobox", { name: "Search messages, files, channels and people" });
    await sidebar(page).getByRole("button", { name: "Search messages" }).tap();
    await expect(box).toBeFocused();
    await page.goBack();
    await expect(box).toHaveCount(0);
    await expect(heading(page, FIRM)).toBeVisible();
    await sidebar(page).getByRole("button", { name: "Search messages" }).tap();
    await box.fill(`escrow ${s}`);
    await expectAccessible(page);
    await page.getByRole("option", { name: `Search for escrow ${s}` }).tap();
    const found = page.getByRole("list", { name: "Messages", exact: true }).getByRole("listitem");
    await expect(found).toHaveCount(1);
    await fits(page);
    await expectAccessible(page);
    await found.getByRole("link").tap();
    await expect(said(log(page), `the escrow letter ${s}`)).toBeInViewport();
    await back(page).tap();
    await expect(found).toHaveCount(1);
    await back(page).tap();
    await expect(heading(page, FIRM)).toBeVisible();
  });

  test("turned on its side, the list has a conversation beside it", async ({ page }) => {
    await home(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(composer(page)).toBeVisible();
    await expect(sidebar(page)).toBeVisible();
    await expect(back(page)).toBeHidden();
    await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
    // Turned back, it's the conversation alone.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(composer(page)).toBeVisible();
    await expect(sidebar(page)).toBeHidden();
    await expect(back(page)).toBeVisible();
  });
});
