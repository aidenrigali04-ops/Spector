import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

const stored = (page: Page, text: string) => log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text }).last();
/** The open conversation's file field. Next keeps the ones you left on the page, hidden, with fields of their own. */
const files = (page: Page) => composer(page).locator("xpath=../..").getByLabel("Files to attach");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.describe("the composer and the message", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.dispute);
  });

  test("markdown and the toolbar format a message, and markup it can't read stays text", async ({ page }) => {
    const s = Date.now();
    await composer(page).fill(`*bold${s}* _slanted_ ~gone~ \`x < 1\`\n> quoted\n- one\n- two\n<script>alert(1)</script> 2*3*4`);
    await composer(page).press("Enter");
    const m = stored(page, `bold${s}`);
    await expect(m.locator("strong")).toHaveText(`bold${s}`);
    await expect(m.locator("em")).toHaveText("slanted");
    await expect(m.locator("s")).toHaveText("gone");
    await expect(m.locator("code")).toHaveText("x < 1");
    await expect(m.locator("blockquote")).toHaveText("quoted");
    await expect(m.locator("ul li").first()).toHaveText("one");
    await expect(m).toContainText("<script>alert(1)</script> 2*3*4");
    await composer(page).fill("word");
    await composer(page).selectText();
    await page.getByRole("button", { name: "Bold" }).click();
    await expect(composer(page)).toHaveValue("*word*");
    await composer(page).fill("");
  });

  test("@ # and : complete from the keyboard, and the mention reaches the person", async ({ page, browser }) => {
    const s = Date.now();
    await composer(page).pressSequentially("@pri");
    await expect(page.getByRole("option", { name: "Priya Natarajan" })).toBeVisible();
    await composer(page).press("Enter");
    await composer(page).pressSequentially("see #firm-g");
    await composer(page).press("Tab");
    await composer(page).pressSequentially(":tada");
    await composer(page).press("Enter");
    await composer(page).pressSequentially(`${s}`);
    await expect(composer(page)).toHaveValue(`@Priya Natarajan see #firm-general 🎉 ${s}`);
    await composer(page).press("Enter");
    const m = stored(page, `${s}`);
    await expect(m.getByRole("link", { name: "#firm-general" })).toBeVisible();
    const priya = await pageAs(browser, "priya");
    await priya.goto("/messages", { waitUntil: "commit" });
    await expect(sidebar(priya).getByRole("link", { name: new RegExp(`^${CHANNELS.dispute} channel, \\d+ mentions?$`) })).toBeVisible();
    await priya.context().close();
  });

  test("an emoji from the picker goes where the caret was, and typing goes on", async ({ page }) => {
    await composer(page).fill("all signed");
    await composer(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0));
    await page.getByRole("button", { name: "Emoji", exact: true }).click();
    await page.getByRole("textbox", { name: "Search emoji" }).fill("tada");
    await page.getByRole("button", { name: "tada" }).click();
    await expect(composer(page)).toBeFocused();
    await page.keyboard.type(" We are ");
    await expect(composer(page)).toHaveValue("🎉 We are all signed");
    await composer(page).fill("");
  });

  test("a reaction shows for both people, once each, and +:emoji: reacts to the last message", async ({ page, browser }) => {
    const text = `react to me ${Date.now()}`;
    await send(page, text);
    const priya = await pageAs(browser, "priya");
    await priya.goto("/messages", { waitUntil: "commit" });
    await openChannel(priya, CHANNELS.dispute);
    await composer(priya).fill("+:eyes:");
    await composer(priya).press("Enter");
    const chip = stored(page, text).getByRole("button", { name: "👀 1, Priya Natarajan" });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(stored(priya, text).getByRole("button", { name: /^👀 2, You, Dana Okafor$|^👀 2, You, / })).toBeVisible();
    await stored(page, text).getByRole("button", { name: /^👀 2/ }).click();
    await expect(chip).toBeVisible();
    await priya.context().close();
  });

  test("a message is reached, reacted to and pinned from the keyboard alone", async ({ page }) => {
    const text = `by the keys ${Date.now()}`;
    await send(page, `before it ${text}`);
    await send(page, text);
    const m = stored(page, text);
    const focused = page.locator(":focus");
    // Back from the composer through its buttons, to the newest message.
    await composer(page).focus();
    await expect(async () => {
      await page.keyboard.press("Shift+Tab");
      await expect(m).toBeFocused({ timeout: 100 });
    }).toPass({ intervals: [0] });
    const tools = m.getByRole("toolbar", { name: "Message actions" });
    await expect(tools).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(focused).toHaveAttribute("aria-label", /^React with /);
    await page.keyboard.press("Enter");
    await expect(m.getByRole("list", { name: "Reactions" }).getByRole("button", { name: / 1, You$/ })).toBeVisible();
    await expect(async () => {
      await page.keyboard.press("Tab");
      await expect(tools.getByRole("button", { name: "More actions" })).toBeFocused({ timeout: 100 });
    }).toPass({ intervals: [0] });
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(m.getByText("Pinned")).toBeVisible();
    // The keyboard is back at the message. The arrows go from one to the next, and the tools go with them.
    await expect(m).toBeFocused();
    await page.keyboard.press("ArrowUp");
    const above = stored(page, `before it ${text}`);
    await expect(above).toBeFocused();
    await expect(above.getByRole("toolbar", { name: "Message actions" })).toBeVisible();
    await expect(tools).toBeHidden();
  });

  test("a file uploads, shows in the message and in Files, and goes with a deleted message", async ({ page }) => {
    const s = Date.now();
    await files(page).setInputFiles([
      { name: `scan-${s}.png`, mimeType: "image/png", buffer: PNG },
      { name: `notes-${s}.txt`, mimeType: "text/plain", buffer: Buffer.from("Synthetic notes") },
    ]);
    await composer(page).fill(`with files ${s}`);
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await composer(page).press("Enter");
    const m = stored(page, `with files ${s}`);
    await expect(m.getByRole("button", { name: `Open scan-${s}.png` })).toBeVisible();
    const link = m.getByRole("link", { name: new RegExp(`notes-${s}`) });
    const href = (await link.getAttribute("href"))!;
    expect(await (await page.request.get(href)).text()).toBe("Synthetic notes");
    await page.getByRole("tab", { name: "Files" }).click();
    await expect(page.getByRole("link", { name: new RegExp(`notes-${s}`) }).last()).toBeVisible();
    await page.getByRole("tab", { name: "Messages" }).click();
    await m.hover();
    await m.getByRole("button", { name: "Delete message" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(link).toHaveCount(0);
    expect((await page.request.get(href)).status()).toBe(404);
  });

  test("a draft survives a reload and shows in Drafts & sent", async ({ page }) => {
    const text = `half a thought ${Date.now()}`;
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && Boolean(r.request().postData()?.includes(text)));
    await composer(page).fill(text);
    await saved;
    await page.reload({ waitUntil: "commit" });
    await expect(composer(page)).toHaveValue(text);
    await sidebar(page).getByRole("link", { name: "Drafts & sent" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Drafts & sent" })).toBeVisible();
    const kept = page.getByRole("listitem").filter({ hasText: text });
    await expect(kept).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: `Delete draft to #${CHANNELS.dispute}` }).click();
    await expect(kept).toHaveCount(0);
    // Gone from the conversation too, whichever way you come back to it.
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.dispute })).toBeVisible();
    await expect(composer(page)).toHaveValue("");
    await openChannel(page, CHANNELS.general);
    await openChannel(page, CHANNELS.dispute);
    await expect(composer(page)).toHaveValue("");
  });

  test("a scheduled message waits in Drafts & sent and can be canceled", async ({ page }) => {
    const text = `tomorrow ${Date.now()}`;
    await composer(page).fill(text);
    await page.getByRole("button", { name: "Schedule for later" }).click();
    await page.getByRole("menuitem", { name: "Tomorrow at 9:00 AM" }).click();
    await expect(page.getByText("Scheduled. Find it in Drafts & sent.")).toBeVisible();
    await expect(log(page).getByText(text)).toHaveCount(0);
    await sidebar(page).getByRole("link", { name: "Drafts & sent" }).click();
    await page.getByRole("tab", { name: /^Scheduled/ }).click();
    const waiting = page.getByRole("listitem").filter({ hasText: text });
    await expect(waiting).toBeVisible();
    await page.getByRole("button", { name: `Cancel message to #${CHANNELS.dispute}` }).click();
    await expect(waiting).toHaveCount(0);
  });

  test("a pin shows in Pins and opens at its message; the link opens nothing for someone walled off", async ({ page, browser }) => {
    const text = `pin me ${Date.now()}`;
    await send(page, text);
    const m = stored(page, text);
    await m.hover();
    await m.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Pin to this conversation" }).click();
    await expect(m.getByText("Pinned")).toBeVisible();
    await page.getByRole("tab", { name: "Pins" }).click();
    const go = page.getByRole("listitem").filter({ hasText: text }).getByRole("link", { name: "Go to message" });
    await go.click();
    await expect(page.locator("[data-highlighted]")).toContainText(text);
    // Ridgeway is walled from Priya: a copied link to one of its messages tells her nothing.
    await openChannel(page, CHANNELS.ridgeway);
    const secret = `walled ${Date.now()}`;
    await send(page, secret);
    const url = `${page.url().split("?")[0]}?m=${await stored(page, secret).getAttribute("data-message-id")}`;
    const priya = await pageAs(browser, "priya");
    await priya.goto(url, { waitUntil: "commit" });
    await expect(priya.getByRole("heading", { name: "This conversation isn't available" })).toBeVisible();
    await expect(log(priya)).toHaveCount(0);
    await expect(priya.getByText(secret)).toHaveCount(0);
    await priya.context().close();
  });

  test("a link to a matter unfolds for those who may open it, and stays a plain link for those who may not", async ({ page, browser }) => {
    const base = new URL(page.url()).origin;
    const s = Date.now();
    /** A channel's matter: what its card starts with, and its address. */
    const matterOf = async (channel: string) => {
      await page.goto("/messages", { waitUntil: "commit" });
      await openChannel(page, channel);
      const chip = page.getByRole("button", { name: /^Open .* in the preview$/ }).first();
      const card = new RegExp(`^${await chip.innerText()}.*opens in the preview$`);
      await chip.click();
      const href = await page.getByRole("complementary", { name: "Preview" }).locator('a[href*="/matters/"]').first().getAttribute("href");
      return { card, url: `${base}${href!.split("?")[0]}` };
    };
    const walled = await matterOf(CHANNELS.ridgeway);
    const shared = await matterOf(CHANNELS.dispute);
    await send(page, `${s} ${walled.url} ${shared.url}`);
    await expect(stored(page, `${s}`).getByRole("button", { name: walled.card })).toBeVisible();
    await expect(stored(page, `${s}`).getByRole("button", { name: shared.card })).toBeVisible();
    const priya = await pageAs(browser, "priya");
    await priya.goto("/messages", { waitUntil: "commit" });
    await openChannel(priya, CHANNELS.dispute);
    // Both are asked for together: once hers is here, the other isn't coming.
    await expect(stored(priya, `${s}`).getByRole("button", { name: shared.card })).toBeVisible();
    await expect(stored(priya, `${s}`).getByRole("button", { name: walled.card })).toHaveCount(0);
    await priya.context().close();
  });

  test("the topic is set from the header, with a line in the channel; the screen has no axe violations", async ({ page }) => {
    const topic = `Response due ${Date.now()}`;
    await page.getByRole("button", { name: /topic/ }).click();
    await page.getByRole("textbox", { name: "Topic" }).fill(topic);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: `Edit the topic: ${topic}` })).toBeVisible();
    await expect(log(page).getByText(`set the topic: ${topic}`)).toBeVisible();
    await expectAccessible(page);
  });
});
