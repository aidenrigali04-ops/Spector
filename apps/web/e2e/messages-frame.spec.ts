import { expect, test, type Browser, type Page } from "@playwright/test";
import { CHANNELS, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, openDirect, pageAs, ready, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

/** Priya mentions Dana in their direct message, which makes it the latest one. */
async function priyaMentionsDana(browser: Browser) {
  const priya = await pageAs(browser, "priya");
  await priya.goto("/messages", { waitUntil: "commit" });
  await openDirect(priya, "Dana Okafor");
  await composer(priya).pressSequentially("@dana");
  await expect(priya.getByRole("option", { name: "Dana Okafor" })).toBeVisible();
  await composer(priya).press("Enter");
  const stamp = `${Date.now()}`;
  await composer(priya).pressSequentially(`the letter is back ${stamp}`);
  await composer(priya).press("Enter");
  await expect(log(priya).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: stamp })).toBeVisible();
  await priya.context().close();
}

/** The channels in the sidebar, by name, from top to bottom. */
const channels = (page: Page) => sidebar(page).locator("section").filter({ has: page.getByRole("button", { name: "Channels" }) }).locator("[data-conversation]").evaluateAll((all) => all.map((a) => a.textContent!.replace(/ channel.*$/, "")));

test.describe("the Messages frame", () => {
  test("Messages opens on #firm-general with the composer focused", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await expect(composer(page)).toBeFocused();
    // The app's rail shows icons only beside Messages' own.
    await expect(page.getByRole("navigation", { name: "Messages" }).getByRole("link", { name: "Home" })).toBeVisible();
  });

  test("the sidebar lists channels A to Z and direct messages by latest, with unread channels bold and mentions counted", async ({ page, browser }) => {
    const sam = await pageAs(browser, "sam");
    await sam.goto("/messages", { waitUntil: "commit" });
    await openChannel(sam, CHANNELS.dispute);
    await send(sam, `Any word on 5.1? ${Date.now()}`);
    await openDirect(sam, "Dana Okafor");
    await send(sam, `Ten minutes late ${Date.now()}`);
    await sam.context().close();
    await priyaMentionsDana(browser);
    await page.goto("/messages", { waitUntil: "commit" });
    const section = (title: string) => sidebar(page).locator("section").filter({ has: page.getByRole("button", { name: title }) });
    // Dana is in the channel of each record they lead or are responsible for, among any that were made since.
    const theirs = [CHANNELS.dispute, "bellhaven-lease-renewal", CHANNELS.client, CHANNELS.general, CHANNELS.ridgeway, "ridgeway-holdings-llc"];
    await expect(section("Channels").getByRole("link", { name: "ridgeway-holdings-llc channel" })).toBeVisible();
    const listed = await channels(page);
    expect(listed.filter((name) => theirs.includes(name))).toEqual(theirs);
    expect(listed).toEqual(listed.toSorted((a, b) => a.localeCompare(b, "en")));
    // Dana: Sam's message in the contract dispute is bold with no badge. Every direct message counts, Priya's among them.
    await expect(sidebar(page).getByRole("link", { name: `${CHANNELS.dispute} channel, unread` })).toHaveAttribute("data-unread", "true");
    await expect(sidebar(page).getByRole("link", { name: /^Priya Natarajan\s*, (active|away), \d+ unread$/ })).toBeVisible();
    // Direct messages by latest: Priya's just now, Sam's just before, then the group's from days ago.
    await expect(section("Direct messages").getByRole("link")).toHaveText([/^Priya Natarajan\s*, (active|away), \d+ unread$/, /^Sam Reyes\s*, (active|away)/, /^Priya Natarajan, Sam Reyes/]);
  });

  test("a matter's Open channel lands on its channel, and the header chip opens the matter in the preview", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.dispute);
    await page.getByRole("button", { name: "Open Bellhaven contract dispute in the preview" }).click();
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByText("Bellhaven contract dispute").first()).toBeVisible();
    // From the matter's record.
    await page.goto("/matters/5eed0000-0000-4000-8000-00000000a771");
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open channel" }).click();
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.dispute })).toBeVisible();
  });

  test("Alt+Down and Alt+Shift+Down move between channels and between unread channels", async ({ page, browser }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await ready(page);
    await page.keyboard.press("Shift+Escape");
    await expect(sidebar(page).locator("[data-conversation][data-unread]")).toHaveCount(0);
    const listed = await channels(page);
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByRole("heading", { level: 1, name: listed[listed.indexOf(CHANNELS.general) - 1], exact: true })).toBeVisible();
    await ready(page);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await ready(page);
    // The only unread one after #firm-general is Priya's direct message.
    await priyaMentionsDana(browser);
    await expect(sidebar(page).locator("[data-conversation][data-unread]")).toHaveCount(1);
    await page.keyboard.press("Alt+Shift+ArrowDown");
    await expect(page.getByRole("heading", { level: 1, name: "Priya Natarajan" })).toBeVisible();
  });

  test("the frame has no axe violations", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await expectAccessible(page);
  });
});
