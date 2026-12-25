import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, choose, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, press, ready, said, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

const rail = (page: Page) => page.getByRole("navigation", { name: "Messages" });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
const VIEWS = { Threads: "threads", "Direct messages": "dms", Activity: "activity", Later: "later" } as const;

test.describe("Messages' own views", () => {
  test("New message opens the conversation there already is, a new one, or a note to yourself", async ({ page }) => {
    await goTo(page, CHANNELS.general);
    const to = page.getByRole("combobox", { name: "To" });
    const write = async (...names: string[]) => {
      await sidebar(page).getByRole("button", { name: "New message" }).click();
      await expect(to).toBeFocused();
      for (const name of names) {
        await to.pressSequentially(name);
        await to.press("Enter");
      }
      await to.press("Enter");
    };
    await write("sam", "priya");
    await expect(heading(page, "Priya Natarajan, Sam Reyes")).toBeVisible();
    await expect(log(page).getByText("Works for me.")).toBeVisible();
    await ready(page);
    await write("dana");
    await expect(heading(page, "Dana Okafor (you)")).toBeVisible();
    await ready(page);
    await expect(composer(page)).toBeFocused();
    const note = `ask about the retainer ${Date.now()}`;
    await send(page, note);
    await expect(sidebar(page).getByRole("link", { name: /^Dana Okafor \(you\)/ })).toHaveAttribute("aria-current", "page");
    await rail(page).getByRole("link", { name: /^DMs/ }).click();
    await expect(page.getByRole("listitem").filter({ hasText: note })).toContainText("Dana Okafor (you)");
  });

  test("a list is searched for what was typed before the page was ready", async ({ page }) => {
    let wake = Promise.withResolvers<void>();
    await page.route("**/_next/static/**/*.js", async (route) => {
      await wake.promise;
      await route.continue();
    });
    for (const [path, view, field, words, found] of [
      ["people", "People", "Search people", "priya", "Priya Natarajan"],
      ["dms", "Direct messages", "Find a direct message", "priya", "Priya Natarajan"],
      ["channels", "Channels", "Search channels", "lease", "bellhaven-lease-renewal"],
    ] as const) {
      await page.goto(`/messages/${path}`, { waitUntil: "commit" });
      const list = page.getByRole("region", { name: view }).getByRole("listitem");
      await expect(list.nth(1)).toBeVisible();
      await page.getByLabel(field).fill(words);
      wake.resolve();
      await expect(list.filter({ hasNotText: found })).toHaveCount(0);
      await expect(list.first()).toContainText(found);
      wake = Promise.withResolvers<void>();
    }
  });

  test("someone's name shows who they are and opens a conversation with them", async ({ page }) => {
    await goTo(page, CHANNELS.dispute);
    await log(page).getByRole("button", { name: "Priya Natarajan", exact: true }).first().click();
    const card = page.getByRole("dialog", { name: "Priya Natarajan" });
    await expect(card.getByRole("link", { name: /@/ })).toBeVisible();
    await expect(card.getByRole("button", { name: "Bellhaven lease renewal" })).toBeVisible();
    await expectAccessible(page);
    await card.getByRole("button", { name: "Message", exact: true }).click();
    await expect(heading(page, "Priya Natarajan")).toBeVisible();
  });

  test("Activity counts a mention and a reaction until you look, and each leads to its message", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    await send(page, `hearing moved ${s}`);
    await openChannel(page, CHANNELS.general);
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    const m = said(log(sam), `hearing moved ${s}`);
    await press(m, "React with ✅");
    await composer(sam).pressSequentially("@dana");
    await composer(sam).press("Enter");
    await composer(sam).pressSequentially(`can you go ${s}`);
    await composer(sam).press("Enter");

    await rail(page).getByRole("link", { name: /^Activity\s*, \d+ new$/ }).click();
    await expect(heading(page, "Activity")).toBeVisible();
    const mention = page.getByRole("listitem").filter({ hasText: `can you go ${s}` });
    await expect(mention).toContainText(`New: Sam Reyes mentioned you in #${CHANNELS.client}`);
    await expect(page.getByRole("listitem").filter({ hasText: `hearing moved ${s}` })).toContainText(`New: Sam Reyes reacted ✅ to your message in #${CHANNELS.client}`);
    await expect(rail(page).getByRole("link", { name: "Activity", exact: true })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("tab", { name: "Reactions" }).click();
    await expect(mention).toHaveCount(0);
    await page.getByRole("tab", { name: "Mentions" }).click();
    await mention.getByRole("link").click();
    await expect(heading(page, CHANNELS.client)).toBeVisible();
    await expect(page.locator("[data-highlighted]")).toContainText(`can you go ${s}`);
    // Reading there refreshes what's on screen, and Back still goes on from where the list was.
    await expect(composer(page)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("tab", { name: "Mentions" })).toHaveAttribute("aria-selected", "true");
    await expect(mention).toHaveCount(1);
    await sam.context().close();
  });

  test("a message saved for later is reminded of, completed and let go", async ({ page, request }) => {
    const text = `call the clerk ${Date.now()}`;
    const later = rail(page).getByRole("link", { name: /^Later/ });
    const due = async () => Number(/(\d+) new/.exec(await later.innerText())?.[1] ?? 0);
    await goTo(page, CHANNELS.general);
    const before = await due();
    await send(page, text);
    const m = said(log(page), text);
    const message = await m.getAttribute("data-message-id");
    await press(m, "Save for later");
    await expect(m.getByText("Saved for later")).toBeVisible();
    await later.click();
    const saved = page.getByRole("listitem").filter({ hasText: text });
    await saved.getByRole("button", { name: "Remind me" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^In 20 minutes/ }).click();
    await expect(saved).toContainText(/Reminder (today|tomorrow) at/);
    // Twenty minutes go by.
    expect((await request.post("/api/messages/e2e", { data: { op: "reminder-due", message } })).ok()).toBe(true);
    // The live stream looks for due reminders every ten seconds.
    await expect.poll(due, { timeout: 20_000 }).toBe(before + 1);
    await expect(saved).toContainText("Due");
    await expectAccessible(page);
    await saved.getByRole("button", { name: "Mark complete" }).click();
    await expect(saved).toHaveCount(0);
    await expect.poll(due).toBe(before);
    await page.getByRole("tab", { name: /^Completed/ }).click();
    await saved.getByRole("button", { name: "Remove from Later" }).click();
    await expect(saved).toHaveCount(0);
    await page.reload({ waitUntil: "commit" });
    await expect(heading(page, "Later")).toBeVisible();
    await expect(saved).toHaveCount(0);
  });

  test("a status and being away show to colleagues beside your name", async ({ page, browser }) => {
    await goTo(page, CHANNELS.general);
    const priya = await pageAs(browser, "priya");
    await goTo(priya, CHANNELS.general);
    const onPriya = (state: string) => sidebar(priya).getByRole("link", { name: new RegExp(`^Dana Okafor\\s*, ${state}$`) });
    const you = page.getByRole("button", { name: /^You: / });
    await expect(you).toHaveAccessibleName("You: active");
    await you.click();
    await page.getByRole("menuitem", { name: "Set a status" }).click();
    await page.getByRole("dialog", { name: "Set a status" }).getByRole("button", { name: /^In a meeting/ }).click();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(onPriya("active, In a meeting")).toBeVisible();
    await you.click();
    await page.getByRole("menuitem", { name: "Set yourself as away" }).click();
    await expect(onPriya("away, In a meeting")).toBeVisible();
    await you.click();
    await page.getByRole("menuitem", { name: "Clear status" }).click();
    await you.click();
    await page.getByRole("menuitem", { name: "Set yourself as active" }).click();
    await expect(onPriya("active")).toBeVisible();
    await priya.context().close();
  });

  test("Mark unread puts a conversation off until you come back to it", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await goTo(page, CHANNELS.client);
    await send(sam, `read me again ${s}`);
    await send(sam, `and me ${s}`);
    const m = said(log(page), `read me again ${s}`);
    await expect(said(log(page), `and me ${s}`)).toBeVisible();
    const unread = sidebar(page).getByRole("link", { name: `${CHANNELS.client} channel, unread` });
    await choose(page, m, "Mark unread");
    await expect(log(page).getByRole("separator", { name: "New messages" })).toBeVisible();
    await expect(unread).toBeVisible();
    await openChannel(page, CHANNELS.general);
    await expect(unread).toBeVisible();
    await openChannel(page, CHANNELS.client);
    await expect(page.locator('[role="separator"][aria-label="New messages"] + [role="article"]')).toContainText(`read me again ${s}`);
    await expect(unread).toHaveCount(0);
    await sam.context().close();
  });

  test("the keyboard goes from view to view, and on into each", async ({ page }) => {
    await goTo(page, CHANNELS.general);
    for (const [key, name] of [["t", "Threads"], ["m", "Activity"], ["k", "Direct messages"]] as const) {
      await page.keyboard.press(`ControlOrMeta+Shift+${key}`);
      await expect(heading(page, name)).toBeVisible();
      await expect(page.getByRole("region", { name, exact: true })).toBeFocused();
    }
    // While it loads there's nothing in it to go on to.
    await expect(page.locator("section[aria-busy]")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Direct messages", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("region", { name: "Direct messages" }).getByRole("button", { name: "New message" })).toBeFocused();
    await page.keyboard.press("ControlOrMeta+n");
    await expect(page.getByRole("combobox", { name: "To" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Direct messages" }).getByRole("button", { name: "New message" })).toBeFocused();
  });

  test("every view fits a phone, and has no axe violations on it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, path] of Object.entries(VIEWS)) {
      await page.goto(`/messages/${path}`, { waitUntil: "commit" });
      await expect(heading(page, name)).toBeVisible();
      await expect(page.locator("section[aria-busy]")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(390);
      await expectAccessible(page);
    }
  });
});
