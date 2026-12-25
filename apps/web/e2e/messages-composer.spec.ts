import { expect, test, type Page } from "@playwright/test";
import { CHANNELS, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

const stored = (page: Page, text: string) => log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text }).last();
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

  test("a file uploads, shows in the message and in Files, and goes with a deleted message", async ({ page }) => {
    const s = Date.now();
    await page.getByLabel("Files to attach").setInputFiles([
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
    await expect(page.getByText(text)).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: `Delete draft to #${CHANNELS.dispute}` }).click();
    await expect(page.getByText(text)).toHaveCount(0);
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
    await expect(page.getByText(text)).toBeVisible();
    await page.getByRole("button", { name: `Cancel message to #${CHANNELS.dispute}` }).click();
    await expect(page.getByText(text)).toHaveCount(0);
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
    await expect(log(priya)).toHaveCount(0);
    await expect(priya.getByText(secret)).toHaveCount(0);
    await priya.context().close();
  });

  test("a link to a matter unfolds for those who may open it, and stays a plain link for those who may not", async ({ page, browser }) => {
    const base = new URL(page.url()).origin;
    const s = Date.now();
    const ridgeway = await page.evaluate(async () => {
      const a = [...document.querySelectorAll("aside a")].find((x) => x.textContent?.startsWith("ridgeway-acquisition-review"));
      return a?.getAttribute("href") ?? "";
    });
    await page.goto(ridgeway, { waitUntil: "commit" });
    const chip = page.getByRole("button", { name: /^Open .* in the preview$/ }).first();
    const title = (await chip.getAttribute("aria-label"))!;
    await chip.click();
    const matter = await page.getByRole("complementary", { name: "Preview" }).locator('a[href*="/matters/"]').first().getAttribute("href");
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.dispute);
    await send(page, `${s} ${base}${matter!.split("?")[0]}`);
    await expect(stored(page, `${s}`).getByRole("button", { name: title })).toBeVisible();
    const priya = await pageAs(browser, "priya");
    await priya.goto("/messages", { waitUntil: "commit" });
    await openChannel(priya, CHANNELS.dispute);
    await expect(stored(priya, `${s}`)).toBeVisible();
    await expect(stored(priya, `${s}`).getByRole("button", { name: title })).toHaveCount(0);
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
