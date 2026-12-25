import { expect, test } from "@playwright/test";
import { CHANNELS, log, MESSAGES_AUTH, openChannel, pageAs, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

test.describe("the message list", () => {
  test("the New line sits above the first unread message, and reading clears the channel's bold", async ({ page, browser }) => {
    // Sam writes two messages in the client channel while Dana is elsewhere.
    const sam = await pageAs(browser, "sam");
    await sam.goto("/messages", { waitUntil: "commit" });
    await openChannel(sam, CHANNELS.client);
    const stamp = Date.now();
    await send(sam, `unread one ${stamp}`);
    await send(sam, `unread two ${stamp}`);
    await sam.context().close();

    await page.goto("/messages", { waitUntil: "commit" });
    await expect(sidebar(page).getByRole("link", { name: `${CHANNELS.client} channel, unread` })).toBeVisible();
    await openChannel(page, CHANNELS.client);
    const newLine = log(page).getByRole("separator", { name: "New messages" });
    await expect(newLine).toBeVisible();
    const first = page.locator('[role="separator"][aria-label="New messages"] + [role="article"]');
    await expect(first).toContainText(`unread one ${stamp}`);
    // Settled at the bottom, the channel is read; the New line stays until you leave.
    await expect(sidebar(page).getByRole("link", { name: `${CHANNELS.client} channel` })).not.toHaveAttribute("data-unread", "true");
    await page.keyboard.press("Escape");
    await expect(newLine).toBeVisible();
  });

  test("Jump to unread and a copied link go to their message, however far up it is", async ({ page, browser, request }) => {
    await page.setViewportSize({ width: 1280, height: 480 });
    const sam = await pageAs(browser, "sam");
    await sam.goto("/messages", { waitUntil: "commit" });
    await openChannel(sam, CHANNELS.client);
    const stamp = Date.now();
    for (let i = 1; i <= 12; i++) await send(sam, `while you were out ${i} ${stamp}`);
    await sam.context().close();
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.client);
    const newLine = log(page).getByRole("separator", { name: "New messages" });
    await expect(newLine).toBeAttached();
    await expect(newLine).not.toBeInViewport();
    await page.getByRole("button", { name: "Jump to unread" }).click();
    await expect(newLine).toBeInViewport();
    await expect(log(page).getByText(`while you were out 1 ${stamp}`, { exact: true })).toBeInViewport();

    const { result } = (await (await request.post("/api/messages/e2e", { data: { op: "long-channel" } })).json()) as { result: { channel: string } };
    await page.goto(`/messages/${result.channel}`);
    const old = log(page).getByRole("article").filter({ hasText: "Docket note 9951" });
    await expect(old).not.toBeInViewport();
    await page.goto(`/messages/${result.channel}?m=${await old.getAttribute("data-message-id")}`);
    await expect(page.locator("[data-highlighted]")).toContainText("Docket note 9951");
    await expect(page.locator("[data-highlighted]")).toBeInViewport({ ratio: 1 });
  });

  test("history has its date dividers, groups, the deleted line and (edited)", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await expect(log(page).getByText("This message was deleted.")).toBeVisible();
    await expect(log(page).getByText("(edited)")).toBeVisible();
    await expect(log(page).getByRole("separator").filter({ hasText: "Yesterday" })).toBeVisible();
    // A link with parentheses stays whole, and opens in a new tab.
    const link = log(page).getByRole("link", { name: "https://example.com/cle/courses_(ny-nj)" });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  test("the labels of two days don't pile up at the top of the list", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 440 });
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.dispute);
    const labels = log(page).getByRole("separator").filter({ hasNotText: "New" });
    await expect(labels.nth(1)).toBeVisible();
    const [before, today] = await labels.evaluateAll((all) => all.slice(-2).map((l) => l.getBoundingClientRect().toJSON() as DOMRect));
    expect(before!.bottom).toBeLessThanOrEqual(today!.top);
  });

  test("a message containing a script tag shows the tag as text", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.client);
    const text = `<script>window.__xss = 1</script> <img src=x onerror="window.__xss=2"> ${Date.now()}`;
    // Stored before the reload: a reload ends a send still on its way.
    await send(page, text);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await page.reload({ waitUntil: "commit" });
    await expect(log(page).getByText(text, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });

  test("Priya, off the Ridgeway wall, sees neither its channel nor Dana's direct message with Sam", async ({ browser }) => {
    const context = await browser.newContext({ storageState: MESSAGES_AUTH.priya });
    const page = await context.newPage();
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(sidebar(page).getByRole("link", { name: `${CHANNELS.general} channel` })).toBeVisible();
    await expect(sidebar(page).getByRole("link", { name: new RegExp(CHANNELS.ridgeway) })).toHaveCount(0);
    await expect(sidebar(page).getByRole("link", { name: "Sam Reyes", exact: true })).toHaveCount(0);
    await context.close();
  });
});
