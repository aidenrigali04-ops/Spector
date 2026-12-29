import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * A meeting posted to its matter's channel, on local mode's seeded firm. Dana starts a phone call from Quick note, writes
 * a note and files the call under the Bellhaven contract dispute: until then there's no channel for it. She posts its
 * link with a few words. Sam finds it in the matter's channel, with her words and no note, and its card opens the
 * meeting beside the conversation. Asked again, on a phone, the dialog says it's there already.
 */

const MATTER = "Bellhaven contract dispute";
const CHANNEL = "bellhaven-contract-dispute";

test.setTimeout(180_000);

test("a meeting's link goes to its matter's channel, where a colleague opens it, and never a note", async ({ browser }) => {
  const stamp = Date.now().toString(36);
  const secret = `They may settle low ${stamp}`;
  const words = `Notes from the call are up ${stamp}`;
  const dana = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await dana.newPage();
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meeting = new URL(page.url()).pathname;
  const panel = page.getByRole("complementary", { name: "File and share" });
  await expect(panel.getByRole("button", { name: /^Post to a channel/ })).toBeDisabled();
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await notes.fill(secret);
  await expect(page.getByRole("region", { name: "Notes", exact: true }).getByRole("status").first()).toHaveText("Saved", { timeout: 10_000 });
  await panel.getByRole("button", { name: "File it" }).click();
  await panel.getByRole("combobox", { name: "Matter" }).fill("Bellhaven contract");
  await panel.getByRole("option", { name: new RegExp(MATTER) }).click();
  await panel.getByRole("button", { name: "File", exact: true }).click();

  // Her words, and its link.
  await panel.getByRole("button", { name: /^Post to the matter's channel/ }).click();
  const dialog = page.getByRole("dialog", { name: `Post to #${CHANNEL}` });
  await dialog.getByRole("textbox", { name: "Message (optional)" }).fill(words);
  await expectAccessible(page);
  await shot(page, "meetings-post-to-channel");
  await dialog.getByRole("button", { name: "Post", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`Posted to #${CHANNEL}`)).toBeVisible();

  // Sam, in the channel.
  const sams = await browser.newContext({ storageState: AUTH_STATE.sam, viewport: { width: 1280, height: 900 } });
  const sam = await sams.newPage();
  await sam.goto("/messages/channels", { waitUntil: "commit" });
  await sam.getByRole("link", { name: new RegExp(`^${CHANNEL} channel`) }).first().click();
  await expect(sam).toHaveURL(/\/messages\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const said = sam.getByRole("log").first().getByRole("article").filter({ hasText: words });
  await expect(said).toBeVisible();
  await expect(said).toContainText("Dana Okafor");
  await expect(sam.getByRole("log").first()).not.toContainText(secret);
  const card = said.getByRole("link", { name: /^Phone call/ });
  await expect(card).toBeVisible();
  await expectAccessible(sam);
  await shot(sam, "meetings-in-the-channel");
  await card.click();
  await expect(sam.getByRole("complementary", { name: /preview/i }).getByRole("link", { name: "Open meeting" })).toHaveAttribute("href", meeting);

  // Again, on a phone: it's there already, and nothing is posted by looking.
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByRole("button", { name: /^Post to the matter's channel/ }).click();
  await expect(dialog).toContainText("Dana Okafor posted it there on");
  await expect(dialog.getByRole("button", { name: "Post again" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "meetings-post-again-phone");
  await dialog.getByRole("link", { name: "See the message" }).click();
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}\?m=/);
  await expect(page.getByRole("log").first().getByText(words)).toBeInViewport();
  await sams.close();
  await dana.close();
});
