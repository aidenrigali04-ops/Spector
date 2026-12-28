import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, choose, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, said, send, sidebar, toChannel } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

const box = (page: Page) => page.getByRole("combobox", { name: "Search messages, files, channels and people" });
const option = (page: Page, name: string | RegExp) => page.getByRole("listbox", { name: "Suggestions" }).getByRole("option", { name });
/** What a tab lists. */
const found = (page: Page, tab = "Messages") => page.getByRole("list", { name: tab, exact: true }).getByRole("listitem");
const tab = (page: Page, name: string) => page.getByRole("tablist", { name: "What was found" }).getByRole("tab", { name: new RegExp(`^${name}`) });
const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
const search = async (page: Page, text: string) => {
  await page.keyboard.press("ControlOrMeta+g");
  await expect(box(page)).toBeFocused();
  await box(page).fill(text);
  await expect(option(page, `Search for ${text}`)).toHaveAttribute("aria-selected", "true");
  await box(page).press("Enter");
  // This search's own address: after an earlier search, any /messages/search?q= is already there, and a tab picked
  // before this one has opened is put on the address of the one before it.
  await expect(page).toHaveURL((url) => url.pathname === "/messages/search" && url.searchParams.get("q") === text);
};

test.describe("search", () => {
  test("⌘G finds what was said, by the words' beginnings and without accents, and opens it where it was said", async ({ page }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    await send(page, `The cap on indemnities is José's to approve ${s}`);
    for (let n = 1; n <= 3; n++) await send(page, `after it ${n} ${s}`);
    await openChannel(page, CHANNELS.general);
    await search(page, `jose indemn ${s}`);
    await expect(tab(page, "Messages")).toHaveAttribute("aria-selected", "true");
    await expect(found(page)).toHaveCount(1);
    await expect(found(page).locator("mark")).toHaveText(["indemnities", "José's", String(s)]);
    await expect(found(page)).toContainText(`in #${CHANNELS.client}`);
    await expectAccessible(page);
    await found(page).getByRole("link").click();
    const there = said(log(page), "The cap on indemnities");
    await expect(there).toBeInViewport();
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.client })).toBeVisible();
    await expect(composer(page)).toBeVisible();
    await page.goBack();
    await expect(found(page)).toHaveCount(1);
  });

  test("the box writes the filters, and each can be taken away", async ({ page, browser }) => {
    const s = Date.now();
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await send(sam, `docket ${s}`);
    await goTo(page, CHANNELS.client);
    await send(page, `docket ${s}`);
    await page.keyboard.press("ControlOrMeta+g");
    await box(page).pressSequentially(`docket ${s} in:#firm`);
    await expect(option(page, CHANNELS.general)).toHaveAttribute("aria-selected", "true");
    await box(page).press("Enter");
    await expect(box(page)).toHaveValue(`docket ${s} in:#${CHANNELS.general} `);
    await box(page).press("Enter");
    await expect(found(page)).toHaveCount(1);
    await expect(found(page)).toContainText("Sam Reyes");
    await page.getByRole("button", { name: "Remove In: #firm-general" }).click();
    await expect(found(page)).toHaveCount(2);
    // A filter asks for one thing and searches for it at once.
    await page.getByRole("button", { name: "From", exact: true }).click();
    await expect(box(page)).toHaveValue(`docket ${s} from:`);
    await box(page).pressSequentially("dan");
    await expect(option(page, "Dana Okafor")).toHaveAttribute("aria-selected", "true");
    await box(page).press("Enter");
    await expect(found(page)).toHaveCount(1);
    await expect(found(page)).toContainText(`in #${CHANNELS.client}`);
    await expect(page.getByRole("button", { name: "Remove From: Dana Okafor" })).toBeVisible();
    await sam.context().close();
  });

  test("it finds only what you can open: nothing of a walled matter, or of messages between two others", async ({ page, browser }) => {
    const priya = await pageAs(browser, "priya");
    await goTo(page, CHANNELS.general);
    await goTo(priya, CHANNELS.general);
    for (const [text, where] of [
      ["diligence room", `in #${CHANNELS.ridgeway}`],
      ["status conference", "in messages with Sam Reyes"],
    ] as const) {
      await search(page, text);
      await expect(found(page).first()).toContainText(where);
      await search(priya, text);
      await expect(priya.getByText("No messages match.")).toBeVisible();
      await expect(tab(priya, "Messages")).toHaveText("Messages0");
    }
    await search(priya, "ridgeway");
    await tab(priya, "Channels").click();
    await expect(priya.getByText("No channels by that name.")).toBeVisible();
    // Naming it doesn't say that it's there, either.
    await search(priya, `in:#${CHANNELS.ridgeway} diligence`);
    await expect(priya.getByText(`No channel or conversation here is named “${CHANNELS.ridgeway}”.`)).toBeVisible();
    await priya.context().close();
  });

  test("a message is found by what it says now, not by what it said or once it's deleted", async ({ page, browser }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    await send(page, `original${s}`);
    await choose(page, said(log(page), `original${s}`), "Edit message");
    await page.getByRole("textbox", { name: "Edit message" }).fill(`corrected${s}`);
    await page.getByRole("textbox", { name: "Edit message" }).press("Enter");
    await expect(said(log(page), `corrected${s}`)).toContainText("(edited)");
    await search(page, `corrected${s}`);
    await expect(found(page)).toHaveCount(1);
    await search(page, `original${s}`);
    await expect(page.getByText("No messages match.")).toBeVisible();
    // The same search again looks again.
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await send(sam, `original${s}`);
    await sam.context().close();
    await search(page, `original${s}`);
    await expect(found(page)).toHaveCount(1);
    await toChannel(page, CHANNELS.client);
    await choose(page, said(log(page), `corrected${s}`), "Delete message");
    await page.getByRole("dialog", { name: "Delete message?" }).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await search(page, `corrected${s}`);
    await expect(page.getByText("No messages match.")).toBeVisible();
  });

  test("files, channels and people have their tabs, and what's on screen is in the address and survives news", async ({ page, browser }) => {
    // Four searches, a reload and a second person: too much for a minute on a busy machine.
    test.slow();
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    await composer(page).locator("xpath=../..").getByLabel("Files to attach").setInputFiles({ name: `lease-${s}.txt`, mimeType: "text/plain", buffer: Buffer.from("Synthetic lease") });
    await composer(page).fill(`signed today ${s}`);
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await composer(page).press("Enter");
    await expect(said(log(page), `signed today ${s}`)).toBeVisible();
    await search(page, `lease-${s}`);
    await tab(page, "Files").click();
    await expect(found(page, "Files")).toHaveCount(1);
    await expect(page).toHaveURL(/[?&]tab=files/);
    // News elsewhere refreshes the page: the tab stays as it was chosen.
    const sam = await pageAs(browser, "sam");
    await goTo(sam, CHANNELS.general);
    await send(sam, `news ${s}`);
    await expect(sidebar(page).getByRole("link", { name: new RegExp(`^${CHANNELS.general} channel, unread`) })).toBeVisible();
    await expect(tab(page, "Files")).toHaveAttribute("aria-selected", "true");
    await page.reload({ waitUntil: "commit" });
    await expect(tab(page, "Files")).toHaveAttribute("aria-selected", "true");
    await found(page, "Files").getByRole("link", { name: "Go to message" }).click();
    await expect(said(log(page), `signed today ${s}`)).toBeInViewport();

    await search(page, "bellhaven");
    await tab(page, "Channels").click();
    await expect(found(page, "Channels").filter({ hasText: CHANNELS.dispute })).toHaveCount(1);
    await search(page, "sam");
    // The tab goes along to the next search.
    await expect(tab(page, "Channels")).toHaveAttribute("aria-selected", "true");
    await tab(page, "People").click();
    await expectAccessible(page);
    await found(page, "People").filter({ hasText: "Sam Reyes" }).getByRole("button").click();
    await expect(page.getByRole("heading", { level: 1, name: "Sam Reyes", exact: true })).toBeVisible();
    await sam.context().close();
  });

  test("by the keyboard alone: search, read the results and open one", async ({ page }) => {
    const s = Date.now();
    await goTo(page, CHANNELS.client);
    await send(page, `keys only ${s}`);
    await page.keyboard.press("ControlOrMeta+g");
    await expect(box(page)).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(composer(page)).toBeFocused();
    await search(page, `keys only ${s}`);
    // The page takes the keyboard, and its first stops are the search, its tabs, filters and order, then what was found.
    await expect(page.getByRole("region", { name: "Search" })).toBeFocused();
    const result = found(page).getByRole("link");
    for (let n = 0; n < 12 && !(await result.evaluate((el) => el === document.activeElement)); n++) await page.keyboard.press("Tab");
    await expect(result).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(said(log(page), `keys only ${s}`)).toBeInViewport();
  });
});
