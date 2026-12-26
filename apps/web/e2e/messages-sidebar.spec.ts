import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, openDirect, pageAs, ready, said, send, sidebar, toChannel } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

/*
 * The sidebar as its owner arranges it, and reading across conversations: sections, dragging, muting, Unreads and marking
 * everything read. What a test changes for good (a mute, a filter) it puts back: the specs share one firm.
 */

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const row = (page: Page, channel: string) => sidebar(page).getByRole("link", { name: new RegExp(`^${channel} channel`) });
const section = (page: Page, name: string) => sidebar(page).locator("section").filter({ has: page.getByRole("button", { name, exact: true }) });
const item = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name });
const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
/** Everything's read, so what a test counts is its own. */
const readAll = async (page: Page) => {
  await page.keyboard.press("Shift+Escape");
  await expect(page.getByText(/Everything is marked as read|You’re up to date/)).toBeVisible();
};

test.describe("the sidebar", () => {
  test("a section of your own: made from a menu, filled by dragging, closed, and there after a reload", async ({ page }) => {
    const name = `Trial prep ${Date.now()}`;
    await goTo(page, CHANNELS.general);
    await row(page, CHANNELS.client).click({ button: "right" });
    await item(page, "Move to").click();
    await item(page, "New section").click();
    const dialog = page.getByRole("dialog", { name: "New section" });
    await expect(dialog.getByRole("textbox", { name: "Name" })).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    const mine = section(page, name);
    await expect(mine.getByRole("link")).toHaveCount(1);
    await expect(mine.getByRole("link")).toHaveAccessibleName(new RegExp(`^${CHANNELS.client} channel`));

    await row(page, CHANNELS.dispute).dragTo(mine);
    await expect(mine.getByRole("link")).toHaveCount(2);
    await expect(section(page, "Channels").getByRole("link", { name: new RegExp(`^${CHANNELS.dispute}`) })).toHaveCount(0);
    await expectAccessible(page);

    // Closed, it's out of the way, and still so in a new page.
    await mine.getByRole("button", { name, exact: true }).click();
    await expect(mine.getByRole("button", { name, exact: true })).toHaveAttribute("aria-expanded", "false");
    await page.reload({ waitUntil: "commit" });
    await ready(page);
    await expect(mine.getByRole("button", { name, exact: true })).toHaveAttribute("aria-expanded", "false");
    await expect(mine.getByRole("link", { name: new RegExp(`^${CHANNELS.client}`) })).toHaveCount(0);
    await mine.getByRole("button", { name, exact: true }).click();
    await expect(mine.getByRole("link")).toHaveCount(2);

    // Deleted, it says where they go, and they do.
    await mine.getByRole("button", { name, exact: true }).click({ button: "right" });
    await item(page, "Delete section").click();
    await expect(page.getByRole("dialog", { name: `Delete ${name}?` })).toContainText("The 2 conversations in it go back to Channels.");
    await page.getByRole("button", { name: "Delete section" }).click();
    await expect(mine).toHaveCount(0);
    await expect(section(page, "Channels").getByRole("link", { name: new RegExp(`^${CHANNELS.dispute}`) })).toHaveCount(1);
  });

  test("muted is quiet: not bold for a message, and a badge for a mention", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.general);
    await readAll(page);
    await row(page, CHANNELS.client).focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menu", { name: CHANNELS.client })).toBeVisible();
    await expectAccessible(page);
    // The first there is, with nothing unread; another by its first letter.
    await expect(item(page, "Mute")).toBeFocused();
    await page.keyboard.press("c");
    await expect(item(page, "Copy link")).toBeFocused();
    await page.keyboard.press("Home");
    await expect(item(page, "Mute")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, muted`);
    await expect(row(page, CHANNELS.client)).toBeFocused();

    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await send(sam, `nothing urgent ${s}`);
    // The other channel is there to say that news arrived.
    await toChannel(sam, CHANNELS.dispute);
    await send(sam, `and here ${s}`);
    await expect(row(page, CHANNELS.dispute)).toHaveAccessibleName(`${CHANNELS.dispute} channel, unread`);
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, muted`);
    await toChannel(sam, CHANNELS.client);
    await composer(sam).pressSequentially("@dana");
    await composer(sam).press("Enter");
    await composer(sam).pressSequentially(`this one is ${s}`);
    await composer(sam).press("Enter");
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, muted, 1 mention`);
    await row(page, CHANNELS.client).click({ button: "right" });
    await item(page, "Unmute").click();
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, 1 mention`);
    await sam.context().close();
  });

  test("Unread only, and Unreads: everything new on one page, marked read one at a time or all at once, and back", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.general);
    await readAll(page);
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await send(sam, `first of two ${s}`);
    await send(sam, `second of two ${s}`);
    await openDirect(sam, "Dana Okafor");
    await send(sam, `to you alone ${s}`);

    await page.getByRole("button", { name: "Marrow & Lisle LLP", exact: true }).click();
    await item(page, "Show unread conversations only").click();
    // What's open stays, with what's unread.
    await expect(sidebar(page).locator("[data-conversation]")).toHaveCount(3);
    await sidebar(page).getByRole("button", { name: "Show all" }).click();
    await expect(row(page, CHANNELS.ridgeway)).toBeVisible();

    await page.keyboard.press("ControlOrMeta+Shift+a");
    await expect(heading(page, "Unreads")).toBeVisible();
    const cards = page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2 }) });
    await expect(cards.getByRole("heading", { level: 2 })).toHaveText(["Sam Reyes", `#${CHANNELS.client}`]);
    const client = cards.filter({ hasText: CHANNELS.client });
    await expect(client).toContainText("2 new messages");
    await expectAccessible(page);
    // What comes while you read joins it.
    await toChannel(sam, CHANNELS.client);
    await send(sam, `and a third ${s}`);
    await expect(client).toContainText(`and a third ${s}`);
    await client.getByRole("button", { name: /^Mark as read/ }).click();
    await expect(client).toContainText("Marked as read");
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel`);
    await client.getByRole("button", { name: /^Undo/ }).click();
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, unread`);

    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(sidebar(page).locator("[data-conversation][data-unread]")).toHaveCount(0);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, unread`);
    await expect(sidebar(page).getByRole("link", { name: /^Sam Reyes\s*, (active|away)(, [^,]+)?, 1 unread$/ })).toBeVisible();
    // It opens where the news begins.
    await page.getByRole("link", { name: `#${CHANNELS.client}` }).first().click();
    await expect(page.locator('[role="separator"][aria-label="New messages"] + [role="article"]')).toContainText(`first of two ${s}`);
    await sam.context().close();
  });

  test("⌘K goes to a conversation, writes to a colleague, and finds a channel you aren't in", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await sidebar(sam).getByRole("button", { name: "Add channels" }).click();
    await item(sam, "Create a channel").click();
    await sam.keyboard.type(`appeals-${s}`);
    await sam.keyboard.press("Enter");
    await expect(heading(sam, `appeals-${s}`)).toBeVisible();
    await sam.context().close();

    await goTo(page, CHANNELS.general);
    const palette = page.getByRole("dialog").getByRole("combobox");
    const find = async (words: string, found: RegExp) => {
      await page.keyboard.press("ControlOrMeta+k");
      await expect(palette).toBeFocused();
      await palette.fill(words);
      await expect(page.getByRole("option", { name: found }).first()).toBeVisible();
    };
    await find("ridgeway-acq", /^ridgeway-acquisition-review/);
    await expectAccessible(page);
    await page.keyboard.press("Enter");
    await expect(heading(page, CHANNELS.ridgeway)).toBeVisible();
    await ready(page);
    await find(`appeals-${s}`, /You aren’t in it/);
    await page.keyboard.press("Enter");
    await expect(heading(page, `appeals-${s}`)).toBeVisible();
    await ready(page);
    await find("priya", /^Priya Natarajan/);
    await page.keyboard.press("Enter");
    await expect(heading(page, "Priya Natarajan")).toBeVisible();
    await ready(page);
    await page.keyboard.press("ControlOrMeta+/");
    await expect(page.getByRole("dialog", { name: /shortcuts/i })).toContainText("Mark everything as read");
  });

  test("where a conversation opens, and when it's read, is as you prefer", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.general);
    const prefer = async (choice: RegExp) => {
      await page.getByRole("button", { name: "Marrow & Lisle LLP", exact: true }).click();
      await item(page, "Preferences").click();
      const dialog = page.getByRole("dialog", { name: "Preferences" });
      await dialog.getByRole("tab", { name: "Mark as read" }).click();
      await dialog.getByRole("radio", { name: choice }).click();
      await expect(dialog.getByRole("radio", { name: choice })).toBeChecked();
      await expectAccessible(page);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    };
    await prefer(/leave it unread/);
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await send(sam, `keep me ${s}`);
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, unread`);
    await toChannel(page, CHANNELS.client);
    await expect(said(log(page), `keep me ${s}`)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /new messages? since/ })).toBeVisible();
    await toChannel(page, CHANNELS.general);
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, unread`);
    await toChannel(page, CHANNELS.client);
    await page.getByRole("status").filter({ hasText: /new messages? since/ }).getByRole("button", { name: "Mark as read" }).click();
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel`);
    await prefer(/and mark it read/);
    await sam.context().close();
  });

  test("commands: what they do is for you alone, and a signature isn't one", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    const box = composer(page);
    const run = async (command: string) => {
      await box.fill(command);
      await box.press("Enter");
      await expect(box).toHaveValue("");
    };
    // Whatever was being written here goes.
    await box.fill("/");
    await expect(page.getByRole("option", { name: /^\/remind/ })).toBeVisible();
    await expectAccessible(page);
    await box.pressSequentially("mu");
    await expect(page.getByRole("option")).toHaveCount(1);
    await box.press("Enter");
    await box.press("Enter");
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, muted`);
    await run("/mute");
    await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel`);
    await run(`/topic Annual review ${s}`);
    await expect(page.getByRole("button", { name: `Edit the topic: Annual review ${s}` })).toBeVisible();
    await run(`/remind me to file the brief ${s} tomorrow at 9`);
    await expect(page.getByText(/^Reminder set for tomorrow at 9:00 AM/)).toBeVisible();

    // One that can't be done says why, and is still there to change.
    await box.fill("/remind me sometime");
    await box.press("Enter");
    await expect(box).toHaveValue("/remind me sometime");
    await expect(page.getByText(/when/i).first()).toBeVisible();
    await box.fill(`/s/ Dana Okafor ${s}`);
    await box.press("Enter");
    await expect(said(log(page), `/s/ Dana Okafor ${s}`)).toBeVisible();

    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await expect(said(log(sam), `/s/ Dana Okafor ${s}`)).toBeVisible();
    for (const told of ["/mute", "/remind", "file the brief"]) await expect(log(sam).getByText(told)).toHaveCount(0);
    await page.getByRole("navigation", { name: "Messages" }).getByRole("link", { name: /^Later/ }).click();
    await expect(page.getByRole("listitem").filter({ hasText: `file the brief ${s}` })).toContainText("tomorrow at 9:00 AM");
    await sam.context().close();
  });
});
