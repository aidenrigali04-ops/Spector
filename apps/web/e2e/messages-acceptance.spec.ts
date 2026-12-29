import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { expectHydrated } from "./docs-support";
import { CHANNELS, choose, composer, expectAccessible, expectMenuAccessible, firstUnread, log, MESSAGES_AUTH, openChannel, openDirect, pageAs, press, ready, said, send, sidebar, toChannel } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

/*
 * Messages' acceptance list (docs/phases/m3-messages.md), item by item, as people in windows of their own. Two of its
 * items are elsewhere: the 10,000-message channel is messages-speed.spec.ts, and @Spector waits for the slice with AI.
 */

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const row = (page: Page, channel: string) => sidebar(page).getByRole("link", { name: new RegExp(`^${channel} channel`) });
const person = (page: Page, name: string) => sidebar(page).getByRole("link", { name: new RegExp(`^${name}\\s*, (active|away)`) });
const rail = (page: Page) => page.getByRole("navigation", { name: "Messages" });
const details = (page: Page) => page.getByRole("complementary", { name: "Details" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Thread" });
const conversation = (page: Page) => page.getByRole("log", { name: /^Messages in #/ });
const replyBox = (page: Page) => panel(page).getByRole("textbox", { name: /^Reply to the thread in / });
const item = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name });
const settled = (page: Page) => expect(page.locator("section[aria-busy]")).toHaveCount(0);

const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
const view = async (page: Page, name: string, path: string) => {
  await page.goto(`/messages/${path}`, { waitUntil: "commit" });
  await expect(heading(page, name)).toBeVisible();
  await settled(page);
};
/** Makes a channel from the sidebar, with these people in it. */
async function make(page: Page, name: string, people: string[], secret = false) {
  await sidebar(page).getByRole("button", { name: "Add channels" }).click();
  await item(page, "Create a channel").click();
  const dialog = page.getByRole("dialog", { name: "Create a channel" });
  await expect(dialog.getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.keyboard.type(name);
  if (secret) await dialog.getByRole("radio", { name: /^Private/ }).click();
  for (const who of people) {
    await dialog.getByRole("combobox", { name: "Add people" }).fill(who);
    await dialog.getByRole("combobox", { name: "Add people" }).press("Enter");
  }
  await dialog.getByRole("button", { name: "Create channel" }).click();
  await expect(heading(page, name)).toBeVisible();
  await ready(page);
}

test.describe("Messages, as it was asked for", () => {
  // Several people at once, each with windows of their own.
  test.describe.configure({ timeout: 180_000 });

  test("two people talk in a channel, and each sees the other here, typing, and what's unread, as it happens", async ({ page, browser }) => {
    const s = Date.now();
    const name = `vendor-nda-${s}`;
    const priya = await pageAs(browser, "priya");
    await goTo(page, CHANNELS.general);
    await goTo(priya, CHANNELS.general);
    await expect(person(page, "Priya Natarajan")).toHaveAccessibleName(/, active/);
    await expect(person(priya, "Dana Okafor")).toHaveAccessibleName(/, active/);

    // It comes to Priya's window by itself.
    await make(page, name, ["priya"]);
    await toChannel(priya, name);

    // A conversation left a moment ago can stay on the page, hidden, so only the one on screen counts.
    const typing = (p: Page, who: string) => p.getByText(`${who} is typing…`).filter({ visible: true });
    await composer(page).pressSequentially("Is the mutual version ready?");
    await expect(typing(priya, "Dana")).toBeVisible();
    await composer(page).press("Enter");
    await expect(said(log(priya), "Is the mutual version ready?")).toBeVisible();
    await expect(typing(priya, "Dana")).toHaveCount(0);
    await composer(priya).pressSequentially("One clause left");
    await expect(typing(page, "Priya")).toBeVisible();
    await composer(priya).press("Enter");
    await expect(said(log(page), "One clause left")).toBeVisible();
    await expect(row(page, name)).toHaveAccessibleName(`${name} channel`);

    // Dana has a second window. Elsewhere in both, a message bolds the channel, a mention counts, and reading it in one clears the other.
    const second = await page.context().newPage();
    await goTo(second, CHANNELS.client);
    await toChannel(page, CHANNELS.general);
    await send(priya, `it's the term ${s}`);
    for (const p of [page, second]) await expect(row(p, name)).toHaveAccessibleName(`${name} channel, unread`);
    await composer(priya).pressSequentially("@dana");
    await composer(priya).press("Enter");
    await composer(priya).pressSequentially(`two years or three? ${s}`);
    await composer(priya).press("Enter");
    for (const p of [page, second]) await expect(row(p, name)).toHaveAccessibleName(new RegExp(`^${name} channel, 1 (mention|unread)`));
    await toChannel(page, name);
    await expect(firstUnread(page)).toContainText(`it's the term ${s}`);
    for (const p of [page, second]) await expect(row(p, name)).toHaveAccessibleName(`${name} channel`);

    // Under the same name as the one above it, so its time is there when you point at it, with the full date on that.
    const under = said(log(page), `two years or three? ${s}`);
    await expect(under.locator("time")).toBeHidden();
    await under.hover();
    await expect(under.locator("time")).toBeVisible();
    await expect(under.locator("time")).toHaveAttribute("title", /^[A-Z][a-z]+day, [A-Z][a-z]+ \d+(st|nd|rd|th) at \d+:\d\d:\d\d [AP]M$/);
    await priya.context().close();
  });

  test("opening a matter makes its channel with the matter's attorneys in it, and closing the matter archives it", async ({ page, browser }) => {
    const s = Date.now();
    const matter = `Pier 9 crane claim ${s}`;
    const name = `pier-9-crane-claim-${s}`;
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);

    await page.goto("/matters", { waitUntil: "commit" });
    const create = page.getByRole("button", { name: "Create matter" });
    await expect(create).toBeVisible();
    await expectHydrated(create);
    await create.click();
    const sheet = page.getByRole("dialog", { name: "Create matter" });
    await sheet.getByRole("combobox", { name: "Client" }).fill("Bellhaven");
    await sheet.getByRole("option", { name: /^Bellhaven Marine Supply/ }).click();
    await sheet.getByRole("textbox", { name: "Name" }).fill(matter);
    await sheet.getByRole("textbox", { name: "Number" }).fill(`T-${s}`);
    await sheet.getByRole("combobox", { name: "Lead" }).click();
    await page.getByRole("option", { name: /^Dana Okafor/ }).click();
    await sheet.getByRole("button", { name: "Create matter" }).click();
    await expect(heading(page, matter)).toBeVisible();
    const record = new URL(page.url()).pathname;

    // Dana leads it, so its channel is already there with Dana in it. Sam isn't on the matter, and has nothing of it.
    await expectHydrated(page.getByRole("button", { name: "Actions", exact: true }));
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await item(page, "Open channel").click();
    await expect(heading(page, name)).toBeVisible();
    await expect(row(page, name)).toBeVisible();
    await expect(page.getByRole("button", { name: "1 member" })).toBeVisible();
    await expect(row(sam, name)).toHaveCount(0);

    // Whoever joins the matter's team is in its channel, without being added to it.
    await page.goto(`${record}/file`, { waitUntil: "commit" });
    const add = page.getByRole("button", { name: "Add", exact: true });
    await expect(add).toBeVisible();
    await expectHydrated(add);
    await page.getByRole("combobox", { name: "Add someone" }).selectOption({ label: "Sam Reyes" });
    await add.click();
    await toChannel(sam, name);
    await sam.getByRole("button", { name: "2 members" }).click();
    await expect(details(sam).getByRole("listitem").filter({ hasText: "Sam Reyes" })).toHaveCount(1);
    await sam.keyboard.press("Escape");
    await send(sam, `inspection report is in ${s}`);
    await page.goto(record, { waitUntil: "commit" });

    const closed = page.getByRole("toolbar", { name: "Intake stages" }).getByRole("button", { name: "Closed", exact: true });
    await expect(closed).toBeVisible();
    await expectHydrated(closed);
    await closed.click();
    await expect(sam.getByText("This channel is archived.")).toBeVisible();
    await expect(composer(sam)).toHaveCount(0);
    await expect(said(log(sam), `inspection report is in ${s}`)).toBeVisible();
    await expect(row(sam, name)).toHaveCount(0);

    // Opened again, so is its channel.
    await page.getByRole("toolbar", { name: "Intake stages" }).getByRole("button", { name: "New lead", exact: true }).click();
    await expect(row(sam, name)).toBeVisible();
    await expect(composer(sam)).toBeVisible();
    await sam.context().close();
  });

  test("a reply also sent to the channel is in both, and Threads and Activity tell those it concerns and nobody else", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    const priya = await pageAs(browser, "priya");
    await goTo(page, CHANNELS.general);
    await send(page, `who has the exhibit list ${s}`);
    await goTo(sam, CHANNELS.general);
    await press(said(conversation(sam), `who has the exhibit list ${s}`), "Reply in thread");
    await panel(sam).getByRole("checkbox", { name: `Also send to #${CHANNELS.general}` }).check();
    await replyBox(sam).fill(`I do, it's final ${s}`);
    await replyBox(sam).press("Enter");
    await expect(said(panel(sam).getByRole("log"), `I do, it's final ${s}`)).toBeVisible();

    // In the channel, where it says which thread it's from, and in the thread.
    const there = said(conversation(page), `I do, it's final ${s}`);
    await expect(there).toBeVisible();
    await expect(there).toContainText(`who has the exhibit list ${s}`);
    await conversation(page).getByRole("article").filter({ hasText: `who has the exhibit list ${s}` }).first().getByRole("button", { name: /^1 reply/ }).click();
    await expect(said(panel(page).getByRole("log"), `I do, it's final ${s}`)).toBeVisible();

    // Dana began the thread. Priya is in the channel, and isn't in the thread.
    const inThreads = (p: Page) => p.getByRole("main").getByRole("listitem").filter({ hasText: `who has the exhibit list ${s}` });
    const inActivity = (p: Page) => p.getByRole("main").getByRole("listitem").filter({ hasText: `${s}` });
    await view(page, "Threads", "threads");
    await expect(inThreads(page)).toContainText(`I do, it's final ${s}`);
    await view(page, "Activity", "activity");
    await expect(inActivity(page)).toContainText(`Sam Reyes replied to a thread in #${CHANNELS.general}`);
    await view(priya, "Threads", "threads");
    await expect(inThreads(priya)).toHaveCount(0);
    await view(priya, "Activity", "activity");
    await expect(inActivity(priya)).toHaveCount(0);

    // Named in it, Priya is told, and has the thread from then on.
    await replyBox(sam).pressSequentially("@priya");
    await replyBox(sam).press("Enter");
    await replyBox(sam).pressSequentially(`has the tabs ${s}`);
    await replyBox(sam).press("Enter");
    await expect(inActivity(priya)).toContainText(`Sam Reyes mentioned you in #${CHANNELS.general}`);
    await view(priya, "Threads", "threads");
    await expect(inThreads(priya)).toContainText(`has the tabs ${s}`);
    await sam.context().close();
    await priya.context().close();
  });

  test("a private channel, a direct message and a walled matter's channel are nowhere for someone who isn't in them", async ({ page, browser }) => {
    const s = Date.now();
    const secret = `settlement-room-${s}`;
    const MATTER = "Ridgeway acquisition review";
    const sam = await pageAs(browser, "sam");
    const context: BrowserContext = await browser.newContext({ storageState: MESSAGES_AUTH.priya });
    // What the server sends Priya while Messages is open, word for word.
    await context.addInitScript(() => {
      const heard: string[] = [];
      Object.assign(window, { heard });
      const listen = EventSource.prototype.addEventListener;
      EventSource.prototype.addEventListener = function (this: EventSource, kind: string, fn: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) {
        listen.call(this, kind, (e: Event) => heard.push(`${kind} ${(e as MessageEvent).data ?? ""}`));
        listen.call(this, kind, fn, options);
      } as typeof listen;
    });
    const priya = await context.newPage();
    await goTo(priya, CHANNELS.general);

    // Three conversations Priya isn't in, each with something said while Priya looks on, naming Priya in one.
    const kept: { id: string; words: string }[] = [];
    const say = async (words: string, to?: string) => {
      if (to) {
        await composer(page).pressSequentially(`@${to}`);
        await composer(page).press("Enter");
        await composer(page).pressSequentially(words);
        await composer(page).press("Enter");
      } else await send(page, words);
      kept.push({ id: new URL(page.url()).pathname.split("/").pop()!, words });
      kept.push({ id: (await said(log(page), words).getAttribute("data-message-id"))!, words });
    };
    await goTo(page, CHANNELS.general);
    await make(page, secret, ["sam"], true);
    await say(`offer of forty ${s}`);
    await say(`Priya Natarajan mustn't hear ${s}`);
    await openDirect(page, "Sam Reyes");
    await say(`between the two of us ${s}`);
    await openChannel(page, CHANNELS.ridgeway);
    // Named there, which is what Activity would tell her of.
    await say(`the target's books ${s}`, "priya");
    await goTo(sam, secret);
    await expect(said(log(sam), `offer of forty ${s}`)).toBeVisible();
    await composer(sam).pressSequentially("typing where Priya can't see");
    await openChannel(page, CHANNELS.general);
    await composer(page).pressSequentially("Ask me about @ridgeway acq");
    await expect(page.getByRole("option", { name: MATTER })).toBeVisible();
    await composer(page).press("Enter");
    await composer(page).pressSequentially(`before noon ${s}`);
    await composer(page).press("Enter");
    await expect(said(log(page), `before noon ${s}`)).toContainText(MATTER);
    await expect(said(log(priya), `before noon ${s}`)).toContainText("Ask me about Matter not available before noon");
    await send(page, `good morning ${s}`);
    await expect(said(log(priya), `good morning ${s}`)).toBeVisible();

    const nothing = async (what: string, text: string) => {
      for (const { id, words } of kept) {
        expect(text.includes(id), `${what} has the id of “${words}”`).toBe(false);
        expect(text.includes(words), `${what} has “${words}”`).toBe(false);
      }
      expect(text.includes(secret), `${what} names #${secret}`).toBe(false);
      expect(text.includes(CHANNELS.ridgeway), `${what} names #${CHANNELS.ridgeway}`).toBe(false);
      expect(text.includes(MATTER), `${what} names ${MATTER}`).toBe(false);
    };
    // Live: the good morning came, so the rest would have.
    const heard = await priya.evaluate(() => (window as unknown as { heard: string[] }).heard.join("\n"));
    expect(heard).toContain(`good morning ${s}`);
    expect(heard.split("\n").filter((line) => line.startsWith("typing ") && line.includes("Sam"))).toEqual([]);
    await nothing("The live connection", heard);
    // On every page, and in what the server sent for it.
    for (const path of ["", "home", "threads", "activity", "later", "drafts", "dms", "unreads", "channels", "channels?show=matters", "files", "people"]) {
      await nothing(`/messages/${path}`, await (await context.request.get(`/messages/${path}`)).text());
    }
    // In ⌘K, and in search: by what was said, and by name.
    await priya.keyboard.press("ControlOrMeta+k");
    const palette = priya.getByRole("dialog").getByRole("combobox");
    for (const words of ["settlement-room", "ridgeway-acq"]) {
      // Those that are archived are asked for last.
      const answered = priya.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes(words) && r.request().postData()!.includes("archived"));
      await palette.fill(words);
      await nothing("⌘K", await (await answered).text());
      await expect(priya.getByText(/^Nothing matches/)).toBeVisible();
    }
    await priya.keyboard.press("Escape");
    for (const words of ["offer of forty", "between the two of us", "the target's books", "mustn't hear"]) {
      await priya.goto(`/messages/search?q=${encodeURIComponent(`${words} ${s}`)}`, { waitUntil: "commit" });
      await expect(priya.getByText(/^No messages match/)).toBeVisible();
    }
    // By its address, each says no more than one that was never there.
    for (const { id } of kept.filter((_, n) => n % 2 === 0)) {
      const answer = await context.request.get(`/messages/${id}`);
      const text = await answer.text();
      expect(text).not.toContain(secret);
      expect(text).not.toContain(`${s}`);
      await priya.goto(`/messages/${id}`, { waitUntil: "commit" });
      await expect(priya.getByRole("heading", { name: "This conversation isn't available" })).toBeVisible();
    }
    await sam.context().close();
    await context.close();
  });

  test("every shortcut on the sheet does what it says", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const s = Date.now();
    const key = (keys: string) => page.keyboard.press(keys.replace("Mod", "ControlOrMeta"));
    const box = composer(page);
    const tried: string[] = [];
    const shortcut = (does: string, it: () => Promise<unknown>) =>
      test.step(does, async () => {
        await it();
        tried.push(does);
      });
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.client);
    await goTo(page, CHANNELS.general);

    await shortcut("Go to a conversation or a person", async () => {
      await key("Mod+k");
      await page.getByRole("dialog").getByRole("combobox").fill("ridgeway-acq");
      await expect(page.getByRole("option", { name: /^ridgeway-acquisition-review/ })).toBeVisible();
      await key("Enter");
      await expect(heading(page, CHANNELS.ridgeway)).toBeVisible();
      await ready(page);
    });
    await shortcut("Search Messages", async () => {
      await key("Mod+g");
      await expect(page.getByRole("combobox", { name: /^Search messages/ })).toBeFocused();
      await key("Escape");
    });
    await shortcut("New message", async () => {
      await key("Mod+n");
      await expect(page.getByRole("combobox", { name: "To" })).toBeFocused();
      await key("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
    await shortcut("The conversation above or below", async () => {
      const open = sidebar(page).locator('a[aria-current="page"]');
      const before = await open.getAttribute("href");
      await key("Alt+ArrowUp");
      await expect(open).not.toHaveAttribute("href", before!);
      await ready(page);
      await key("Alt+ArrowDown");
      await expect(open).toHaveAttribute("href", before!);
      await ready(page);
    });
    await shortcut("Mark everything as read", async () => {
      await key("Shift+Escape");
      await expect(sidebar(page).locator("[data-conversation][data-unread]")).toHaveCount(0);
    });
    await shortcut("The unread conversation above or below", async () => {
      await send(sam, `first of two ${s}`);
      await expect(row(page, CHANNELS.client)).toHaveAccessibleName(`${CHANNELS.client} channel, unread`);
      await key("Alt+Shift+ArrowUp");
      await expect(heading(page, CHANNELS.client)).toBeVisible();
      await ready(page);
      await toChannel(sam, CHANNELS.general);
      await send(sam, `second of two ${s}`);
      await expect(row(page, CHANNELS.general)).toHaveAccessibleName(`${CHANNELS.general} channel, unread`);
      await key("Alt+Shift+ArrowDown");
      await expect(heading(page, CHANNELS.general)).toBeVisible();
      await ready(page);
    });
    for (const [does, keys, name] of [
      ["Unreads", "Mod+Shift+a", "Unreads"],
      ["Direct messages", "Mod+Shift+k", "Direct messages"],
      ["Threads", "Mod+Shift+t", "Threads"],
      ["Activity", "Mod+Shift+m", "Activity"],
      ["Channels", "Mod+Shift+l", "Channels"],
    ] as const) {
      await shortcut(does, async () => {
        await key(keys);
        await expect(heading(page, name)).toBeVisible();
      });
    }
    await toChannel(page, CHANNELS.dispute);
    await shortcut("Open or close the conversation’s details", async () => {
      await key("Mod+Shift+i");
      await expect(details(page)).toBeVisible();
      await key("Mod+Shift+i");
      await expect(details(page)).toHaveCount(0);
    });

    // In the field.
    const field = async (does: string, keys: string, start: string, end: string) =>
      shortcut(does, async () => {
        await box.fill(start);
        await box.press("ControlOrMeta+a");
        await key(keys);
        await expect(box).toHaveValue(end);
        await box.fill("");
      });
    await box.focus();
    await field("Bold", "Mod+b", "terms", "*terms*");
    await field("Italic", "Mod+i", "terms", "_terms_");
    await field("Strikethrough", "Mod+Shift+x", "terms", "~terms~");
    await field("Code", "Mod+Shift+c", "terms", "`terms`");
    await field("Code block", "Mod+Alt+Shift+c", "terms", "```\nterms\n```");
    await field("Numbered list", "Mod+Shift+7", "one\ntwo", "1. one\n2. two");
    await field("Bulleted list", "Mod+Shift+8", "one\ntwo", "- one\n- two");
    await field("Quote", "Mod+Shift+9", "one\ntwo", "> one\n> two");
    await shortcut("Link", async () => {
      await box.fill("the order");
      await box.press("ControlOrMeta+a");
      await key("Mod+Shift+u");
      const link = page.getByRole("dialog", { name: "Add link" });
      await expect(link.getByRole("textbox", { name: "Link" })).toBeFocused();
      await page.keyboard.type("https://example.com/order");
      await key("Enter");
      await expect(link).toHaveCount(0);
      await expect(box).toHaveValue(/^\[the order\]\(https:\/\/example\.com\/order\)/);
      await box.fill("");
    });
    await shortcut("Name a person or a record, a channel, or an emoji", async () => {
      for (const [typed, offers] of [["@pri", /^Priya Natarajan/], ["#firm", /firm-general/], [":tad", /tada/]] as const) {
        await box.pressSequentially(typed);
        await expect(page.getByRole("listbox").getByRole("option", { name: offers }).first()).toBeVisible();
        await key("Escape");
        await box.fill("");
      }
    });
    await shortcut("At the start of a message, a command", async () => {
      await box.pressSequentially("/");
      await expect(page.getByRole("option", { name: /^\/remind/ })).toBeVisible();
      await key("Escape");
      await box.fill("");
    });
    await shortcut("Attach files", async () => {
      const chooser = page.waitForEvent("filechooser");
      await key("Mod+u");
      expect((await chooser).isMultiple()).toBe(true);
    });
    await shortcut("Show these shortcuts while you write", async () => {
      await box.focus();
      await key("Mod+/");
      const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
      await expect(sheet).toBeVisible();
      await expectAccessible(page);
      await key("Escape");
      await expect(sheet).toHaveCount(0);
    });
    await shortcut("A new line", async () => {
      await box.pressSequentially(`one line ${s}`);
      await key("Shift+Enter");
      await box.pressSequentially("and another");
      await expect(box).toHaveValue(`one line ${s}\nand another`);
    });
    await shortcut("Send", async () => {
      await key("Enter");
      await expect(said(log(page), `one line ${s}`)).toContainText("and another");
      await expect(box).toHaveValue("");
    });
    await shortcut("From an empty field, edit your last message", async () => {
      await key("ArrowUp");
      const edit = said(log(page), "").getByRole("textbox");
      await expect(edit).toBeFocused();
      await expect(edit).toHaveValue(`one line ${s}\nand another`);
      await key("Escape");
      await expect(edit).toHaveCount(0);
    });

    // From a message.
    await send(page, `before it ${s}`);
    await send(page, `the last ${s}`);
    const last = said(log(page), `the last ${s}`);
    const before = said(log(page), `before it ${s}`);
    await shortcut("From a message, the one before or after it", async () => {
      await box.focus();
      await reach(page, "Shift+Tab", last);
      await key("ArrowUp");
      await expect(before).toBeFocused();
      await key("ArrowDown");
      await expect(last).toBeFocused();
    });
    await shortcut("Close the thread, or open it again", async () => {
      await reach(page, "Tab", last.getByRole("button", { name: "Reply in thread" }));
      await key("Enter");
      await expect(replyBox(page)).toBeFocused();
      await key("Mod+.");
      await expect(panel(page)).toHaveCount(0);
      await key("Mod+.");
      await expect(replyBox(page)).toBeFocused();
    });
    await shortcut("Mark unread from a message", async () => {
      await key("Escape");
      await expect(panel(page)).toHaveCount(0);
      await last.click({ modifiers: ["Alt"], position: { x: 300, y: 6 } });
      await expect(firstUnread(page)).toContainText(`the last ${s}`);
      await expect(row(page, CHANNELS.dispute)).toHaveAccessibleName(`${CHANNELS.dispute} channel, unread`);
    });
    await shortcut("Close the thread, or mark the conversation read", async () => {
      // Closing the thread was the step before this one.
      await key("Escape");
      await expect(row(page, CHANNELS.dispute)).toHaveAccessibleName(`${CHANNELS.dispute} channel`);
    });
    await shortcut("From a conversation in the sidebar, its menu", async () => {
      await row(page, CHANNELS.client).focus();
      await key("Shift+F10");
      await expect(page.getByRole("menu", { name: CHANNELS.client })).toBeVisible();
      await key("Escape");
    });

    // And that's all of them, as the sheet lists them.
    await key("Mod+/");
    const listed = page.locator('[data-shortcut-group="Messages"] [data-shortcut] > span:first-child');
    await expect(listed.first()).toBeVisible();
    expect(tried.toSorted()).toEqual((await listed.allInnerTexts()).toSorted());
    await sam.context().close();
  });

  test("a morning's work without touching the mouse", async ({ page }) => {
    test.setTimeout(180_000);
    const s = Date.now();
    const name = `trial-binder-${s}`;
    const key = (keys: string) => page.keyboard.press(keys.replace("Mod", "ControlOrMeta"));
    const box = composer(page);
    await page.goto("/messages", { waitUntil: "commit" });
    await ready(page);
    await expect(box).toBeFocused();

    // A channel, with someone in it.
    await key("Mod+Shift+l");
    await expect(heading(page, "Channels")).toBeVisible();
    await settled(page);
    await reach(page, "Tab", page.getByRole("region", { name: "Channels" }).getByRole("button", { name: "Create a channel" }));
    await key("Enter");
    const dialog = page.getByRole("dialog", { name: "Create a channel" });
    await expect(dialog.getByRole("textbox", { name: "Name" })).toBeFocused();
    await page.keyboard.type(name);
    await reach(page, "Tab", dialog.getByRole("combobox", { name: "Add people" }));
    await page.keyboard.type("priya");
    await expect(dialog.getByRole("option", { name: /^Priya Natarajan/ })).toBeVisible();
    await key("Enter");
    await reach(page, "Tab", dialog.getByRole("button", { name: "Create channel" }));
    await key("Enter");
    await expect(heading(page, name)).toBeVisible();
    await ready(page);
    await expect(box).toBeFocused();

    // Said, and corrected.
    await page.keyboard.type("tabs one to nine are dun");
    await key("Enter");
    await expect(said(log(page), "tabs one to nine are dun")).toBeVisible();
    await key("ArrowUp");
    await expect(log(page).getByRole("textbox")).toBeFocused();
    await key("Backspace");
    await key("Backspace");
    await page.keyboard.type("one");
    await key("Enter");
    const m = said(log(page), "tabs one to nine are done");
    await expect(m).toContainText("(edited)");
    await expect(box).toBeFocused();

    // Kept for later with a reminder, from its menu.
    const menu = async (of: Locator, letter: string, choice: string) => {
      await reach(page, "Tab", of.getByRole("button", { name: "More actions" }));
      await key("Enter");
      await expect(page.getByRole("menu")).toBeVisible();
      await expect(async () => {
        if (!(await isFocused(item(page, choice)))) await key(letter);
        await expect(item(page, choice)).toBeFocused({ timeout: 300 });
      }).toPass();
    };
    await reach(page, "Shift+Tab", m);
    await menu(m, "r", "Remind me");
    await key("Enter");
    const remind = page.getByRole("dialog", { name: "Remind me about this message" });
    await reach(page, "Tab", remind.getByRole("button", { name: /^In 20 minutes/ }));
    await key("Enter");
    await expect(remind).toHaveCount(0);
    await expect(m).toContainText("Saved for later, reminder");

    // One for tomorrow, and one taken back.
    await reach(page, "Tab", box);
    await page.keyboard.type(`ask the clerk ${s}`);
    await reach(page, "Tab", page.getByRole("button", { name: "Schedule for later" }));
    await key("Enter");
    await expect(page.getByRole("menu")).toBeVisible();
    await key("Enter");
    await expect(box).toHaveValue("");
    await reach(page, "Tab", box);
    await page.keyboard.type("not for here");
    await key("Enter");
    const wrong = said(log(page), "not for here");
    await expect(wrong).toBeVisible();
    await reach(page, "Shift+Tab", wrong);
    await menu(wrong, "d", "Delete message");
    await key("Enter");
    const sure = page.getByRole("dialog", { name: "Delete message?" });
    await reach(page, "Tab", sure.getByRole("button", { name: "Delete" }));
    await key("Enter");
    await expect(sure).toHaveCount(0);
    await expect(log(page).getByText("This message was deleted.")).toBeVisible();

    // A status, from the rail.
    const you = rail(page).getByRole("button", { name: /^You: / });
    await reach(page, "Shift+Tab", you, 80);
    await key("Enter");
    await reach(page, "ArrowDown", item(page, /^(Set a|Change your) status$/));
    await key("Enter");
    const status = page.getByRole("dialog", { name: "Set a status" });
    await expect(status).toBeVisible();
    await expect(status.getByRole("textbox", { name: "Status" })).toBeFocused();
    await key("ControlOrMeta+a");
    await page.keyboard.type("In trial");
    await key("Enter");
    await expect(status).toHaveCount(0);
    await expect(you).toHaveAccessibleName(/In trial/);
    // And off again: the tests after this one share Dana.
    await reach(page, "Shift+Tab", you, 80);
    await key("Enter");
    await reach(page, "ArrowDown", item(page, /^Clear status$/));
    await key("Enter");
    await expect(you).toHaveAccessibleName("You: active");

    // Both are where they wait.
    await reach(page, "Shift+Tab", rail(page).getByRole("link", { name: /^Later/ }), 80);
    await key("Enter");
    await expect(heading(page, "Later")).toBeVisible();
    await settled(page);
    await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "tabs one to nine are done" }).first()).toBeVisible();
    await reach(page, "Tab", sidebar(page).getByRole("link", { name: /^Drafts & sent/ }), 80);
    await key("Enter");
    await expect(heading(page, "Drafts & sent")).toBeVisible();
    await settled(page);
    await reach(page, "Tab", page.getByRole("tab", { selected: true }));
    await key("ArrowRight");
    await expect(page.getByRole("tab", { name: /^Scheduled/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: `ask the clerk ${s}` })).toBeVisible();

    // And out of the channel again.
    await goByKeys(page, name);
    await key("Mod+Shift+i");
    await expect(details(page).getByRole("tab", { name: "About" })).toBeFocused();
    await reach(page, "Tab", details(page).getByRole("button", { name: "Leave channel" }));
    await key("Enter");
    await expect(row(page, name)).toHaveCount(0);
  });

  test("every screen, panel and dialog draws without an error, reads well to a screen reader and passes axe", async ({ page }) => {
    test.setTimeout(300_000);
    // What a browser reports by itself: something thrown, and a part React had to draw again because the server couldn't.
    const wrong: string[] = [];
    let at = "";
    page.on("pageerror", (e) => wrong.push(`${at}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && wrong.push(`${at}: ${m.text()}`));
    const look = (what: string, open: () => Promise<unknown>, close?: () => Promise<unknown>, check = expectAccessible) =>
      test.step(what, async () => {
        at = what;
        await open();
        await check(page);
        await close?.();
      });
    const escape = async () => {
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("menu")).toHaveCount(0);
    };
    const firm = page.getByRole("button", { name: "Marrow & Lisle LLP", exact: true });

    for (const [name, path] of [
      ["Threads", "threads"],
      ["Activity", "activity"],
      ["Later", "later"],
      ["Direct messages", "dms"],
      ["Unreads", "unreads"],
      ["Channels", "channels"],
      ["Files", "files"],
      ["People", "people"],
      ["Drafts & sent", "drafts"],
    ] as const) {
      await look(name, () => view(page, name, path));
    }
    await look("Search", async () => {
      await page.goto("/messages/search?q=notice", { waitUntil: "commit" });
      await expect(page.getByRole("tablist", { name: "What was found" })).toBeVisible();
      await settled(page);
    });
    for (const [name, open] of Object.entries({ general: () => goTo(page, CHANNELS.general), direct: () => openDirect(page, "Sam Reyes"), dispute: () => openChannel(page, CHANNELS.dispute) })) {
      await look(`A conversation (${name})`, open);
      // A screen reader hears who wrote a message, and when, before what it says.
      const names = await log(page).getByRole("article").evaluateAll((all) => all.map((m) => m.getAttribute("aria-label") ?? ""));
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) expect(n).toMatch(/^[^,]+, \d{1,2}:\d{2} [AP]M/);
      await expect(log(page)).not.toHaveAttribute("aria-live", "off");
    }
    for (const tab of ["Files", "Pins", "Messages"]) await look(`${tab} of a conversation`, () => page.getByRole("tablist", { name: "Conversation views" }).getByRole("tab", { name: tab }).click());

    const text = `for the sweep ${Date.now()}`;
    await send(page, text);
    const m = said(log(page), text);
    await look("A message's menu", () => press(m, "More actions"), escape, expectMenuAccessible);
    await look("The emoji picker", () => press(m, "Add reaction"), async () => {
      await page.keyboard.press("Escape");
      await expect(page.getByLabel("Search emoji")).toHaveCount(0);
    });
    await look("Create or link a task", () => choose(page, m, "Create or link a task"), escape);
    await look("Delete message?", () => choose(page, m, "Delete message"), escape);
    await look("A thread", () => press(m, "Reply in thread"), () => page.keyboard.press("Escape"));
    await look("Details, About", () => page.keyboard.press("ControlOrMeta+Shift+i"));
    for (const tab of ["Members", "Settings"]) await look(`Details, ${tab}`, () => details(page).getByRole("tab", { name: tab }).click());
    await page.keyboard.press("ControlOrMeta+Shift+i");
    await look("New message", () => page.keyboard.press("ControlOrMeta+n"), escape);
    await look("The firm's menu", () => firm.click(), escape, expectMenuAccessible);
    await firm.click();
    await item(page, "Preferences").click();
    const prefs = page.getByRole("dialog", { name: "Preferences" });
    for (const tab of await prefs.getByRole("tab").allInnerTexts()) await look(`Preferences, ${tab}`, () => prefs.getByRole("tab", { name: tab }).click());
    await escape();
    await look("Your menu", () => rail(page).getByRole("button", { name: /^You: / }).click(), undefined, expectMenuAccessible);
    await look("Set a status", () => item(page, /^(Set a|Change your) status$/).click(), escape);
    await look("Create a channel", async () => {
      await sidebar(page).getByRole("button", { name: "Add channels" }).click();
      await item(page, "Create a channel").click();
    }, escape);

    // The phone's four tabs.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [name, path] of [["Home", "home"], ["Direct messages", "dms"], ["Activity", "activity"]] as const) {
      await look(`${name} on a phone`, async () => {
        await page.goto(`/messages/${path}`, { waitUntil: "commit" });
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await settled(page);
      });
    }
    expect(wrong).toEqual([]);
  });
});

/** Whether the keyboard is on it now. */
const isFocused = (there: Locator) => there.evaluateAll((all) => all.some((el) => el === document.activeElement));

/** Presses a key until the keyboard gets somewhere, which it has to in a sensible number of presses. */
async function reach(page: Page, key: string, there: Locator, most = 40) {
  for (let n = 0; n < most && !(await isFocused(there)); n++) {
    await page.keyboard.press(key);
    // A menu moves just after the key: looking sooner would press past what it's about to land on.
    await page.evaluate(() => new Promise<void>((moved) => requestAnimationFrame(() => setTimeout(moved))));
  }
  await expect(there, `within ${most} presses of ${key}`).toBeFocused({ timeout: 500 });
}

/** To a conversation by ⌘K. */
async function goByKeys(page: Page, name: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused();
  await page.keyboard.type(name);
  await expect(page.getByRole("option", { name: new RegExp(`^${name}`) }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(heading(page, name)).toBeVisible();
  await ready(page);
}
