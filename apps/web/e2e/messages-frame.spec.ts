import { expect, test } from "@playwright/test";
import { CHANNELS, composer, expectAccessible, MESSAGES_AUTH, openChannel, ready, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

test.describe("the Messages frame", () => {
  test("Messages opens on #firm-general with the composer focused", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await expect(composer(page)).toBeFocused();
    // The app's rail shows icons only beside Messages' own.
    await expect(page.getByRole("navigation", { name: "Messages" }).getByRole("link", { name: "Home" })).toBeVisible();
  });

  test("the sidebar lists channels A to Z and direct messages by latest, with unread channels bold and mentions counted", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    const section = (title: string) => sidebar(page).locator("section").filter({ has: page.getByRole("button", { name: title }) });
    // Dana is in each channel of a record she leads or is responsible for.
    await expect(section("Channels").getByRole("link")).toHaveText(
      // A link's text is its name and, for screen readers, what it is and its state ("… channel, unread").
      [CHANNELS.dispute, "bellhaven-lease-renewal", CHANNELS.client, CHANNELS.general, CHANNELS.ridgeway, "ridgeway-holdings-llc"].map((name) => new RegExp(`^${name}\\s*channel`)),
    );
    // Dana: two unread in the contract dispute (bold, no mention), one mention from Priya.
    await expect(sidebar(page).getByRole("link", { name: `${CHANNELS.dispute} channel, unread` })).toHaveAttribute("data-unread", "true");
    await expect(sidebar(page).getByRole("link", { name: /^Priya Natarajan\s*, (active|away), 1 mention$/ })).toBeVisible();
    // Direct messages by latest: Priya's (25 minutes ago), Sam's (5 hours ago), then the group (6 days ago).
    await expect(section("Direct messages").getByRole("link")).toHaveText([/^Priya Natarajan\s*, (active|away), 1 mention$/, /^Sam Reyes\s*, (active|away)/, /^Priya Natarajan, Sam Reyes/]);
  });

  test("a matter's Open channel lands on its channel, and the header chip opens the matter in the preview", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await openChannel(page, CHANNELS.dispute);
    await page.getByRole("button", { name: "Open Bellhaven contract dispute in the preview" }).click();
    const preview = page.getByRole("complementary", { name: "Preview" });
    await expect(preview.getByText("Bellhaven contract dispute").first()).toBeVisible();
    // From the matter's record.
    await page.goto("/matters/5eed0000-0000-4000-8000-00000000a771");
    await page.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Open channel" }).click();
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.dispute })).toBeVisible();
  });

  test("Alt+Down and Alt+Shift+Down move between channels and between unread channels", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await ready(page);
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.client })).toBeVisible();
    await ready(page);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await ready(page);
    // The next unread conversation after #firm-general is Priya's direct message (her unread mention).
    await page.keyboard.press("Alt+Shift+ArrowDown");
    await expect(page.getByRole("heading", { level: 1, name: "Priya Natarajan" })).toBeVisible();
  });

  test("the frame has no axe violations", async ({ page }) => {
    await page.goto("/messages", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1, name: CHANNELS.general })).toBeVisible();
    await expectAccessible(page);
  });
});
