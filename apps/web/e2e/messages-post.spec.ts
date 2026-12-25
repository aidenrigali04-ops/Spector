import { expect, test } from "@playwright/test";
import { CHANNELS, composer, log, MESSAGES_AUTH, openChannel, send } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

test.describe("post, edit and delete", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.client);
  });

  test("Enter sends and Shift+Enter starts a new line", async ({ page }) => {
    const stamp = Date.now();
    await composer(page).fill(`first line ${stamp}`);
    await composer(page).press("Shift+Enter");
    await composer(page).pressSequentially(`second line ${stamp}`);
    await composer(page).press("Enter");
    const message = log(page).getByRole("article").filter({ hasText: `first line ${stamp}` });
    await expect(message).toContainText(`second line ${stamp}`);
    await expect(composer(page)).toHaveValue("");
  });

  test("a double Enter creates one message", async ({ page }) => {
    const text = `once ${Date.now()}`;
    await composer(page).fill(text);
    await composer(page).press("Enter");
    await composer(page).press("Enter");
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
    // Stored before the reload: a reload ends a send still on its way.
    await expect(log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ has: page.getByText(text, { exact: true }) })).toHaveCount(1);
    await page.reload({ waitUntil: "commit" });
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
  });

  test("Up edits the last message in place, and Esc cancels", async ({ page }) => {
    const text = `to edit ${Date.now()}`;
    await send(page, text);
    await composer(page).press("ArrowUp");
    const box = page.getByRole("textbox", { name: "Edit message" });
    await expect(box).toBeFocused();
    await box.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
    await composer(page).press("ArrowUp");
    await box.fill(`${text} (fixed)`);
    await box.press("Enter");
    const message = log(page).getByRole("article").filter({ hasText: `${text} (fixed)` });
    await expect(message).toContainText("(edited)");
  });

  test("deleting asks first, then leaves the deleted line", async ({ page }) => {
    const text = `to delete ${Date.now()}`;
    await send(page, text);
    const message = log(page).getByRole("article").filter({ hasText: text });
    await message.hover();
    await message.getByRole("button", { name: "Delete message" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete message?" });
    await expect(dialog).toContainText("A record of it stays with the firm.");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(0);
    await expect(log(page).getByText("This message was deleted.").last()).toBeVisible();
  });

  test("a send that fails offline stays in place with Retry, and Retry sends it once", async ({ page, context }) => {
    const text = `offline ${Date.now()}`;
    await context.setOffline(true);
    await composer(page).fill(text);
    await composer(page).press("Enter");
    const message = log(page).getByRole("article").filter({ hasText: text });
    await expect(message.getByRole("alert")).toContainText("Not sent");
    await context.setOffline(false);
    await message.getByRole("button", { name: "Retry" }).click();
    // Stored, not just shown again: a reload would put an unsent copy back on screen too.
    await expect(log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text })).toHaveCount(1);
    await expect(message.getByRole("alert")).toHaveCount(0);
    await page.reload({ waitUntil: "commit" });
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
  });

  test("an unsent message outlives the page: a reload keeps it, and Retry still sends it once", async ({ page, context }) => {
    const text = `kept ${Date.now()}`;
    await context.setOffline(true);
    await composer(page).fill(text);
    await composer(page).press("Enter");
    const message = log(page).getByRole("article").filter({ hasText: text });
    await expect(message.getByRole("alert")).toContainText("Not sent");
    await context.setOffline(false);
    await page.reload({ waitUntil: "commit" });
    await expect(message.getByRole("alert")).toContainText("Not sent");
    await message.getByRole("button", { name: "Retry" }).click();
    await expect(message.getByRole("alert")).toHaveCount(0);
    await expect(log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text })).toHaveCount(1);
    await page.reload({ waitUntil: "commit" });
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
  });

  test("a send whose answer is lost shows once, as sent, with nothing left to retry", async ({ page }) => {
    const text = `answer lost ${Date.now()}`;
    let lost = 0;
    await page.route("**/messages/**", async (route) => {
      const request = route.request();
      if (request.method() !== "POST" || !request.postData()?.includes(text)) return route.fallback();
      // The server gets the message and stores it; the page only sees the connection drop.
      await route.fetch();
      lost += 1;
      await route.abort("connectionreset");
    });
    await composer(page).fill(text);
    await composer(page).press("Enter");
    // The live stream brings the stored row, which takes the failed one's place.
    await expect(log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text })).toHaveCount(1);
    expect(lost).toBe(1);
    await expect(log(page).getByText(text, { exact: true })).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("spector-unsent:")))).toEqual([]);
  });

  test("a draft survives switching channels", async ({ page }) => {
    await composer(page).fill("half a thought");
    await openChannel(page, CHANNELS.general);
    await openChannel(page, CHANNELS.client);
    await expect(composer(page)).toHaveValue("half a thought");
  });

  test("past 40,000 characters Send is off and the field says why", async ({ page }) => {
    await composer(page).fill("a".repeat(40_001));
    await expect(page.getByText("Messages can be up to 40,000 characters.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  });
});
