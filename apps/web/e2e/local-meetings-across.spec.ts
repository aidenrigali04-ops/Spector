import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";
import { CHANNELS, composer, log, openChannel } from "./messages-support";

/*
 * Meetings redesign, R5 (across products), on local mode's seeded firm. Dana writes a private note on the dispute's
 * preliminary conference and finds the meeting with ⌘K by a word only that note has. She posts the meeting's address in
 * the matter's channel, and its card opens the meeting beside the conversation: her note, and the matter it's filed
 * under. The client's record lists the meeting too. Sam opens the same card, and finds the meeting by its name, but
 * neither shows him the note. The preview passes axe.
 */

const CLIENT = "5eed0000-0000-4000-8000-0000000c11e1"; // Bellhaven Marine Supply, Inc.
const TITLE = "Preliminary conference";

/** What ⌘K offers for what's typed, and what the server answered: a row can be drawn a moment after its answer is here. */
async function find(page: Page, typed: string) {
  const dialog = page.getByRole("dialog");
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press("ControlOrMeta+k");
    await expect(dialog.getByRole("combobox")).toBeVisible({ timeout: 1_000 });
  }).toPass();
  // The answer to what's typed now, not to a letter before it.
  const answered = page.waitForResponse((r) => r.url().endsWith("/api/meetings/search") && r.request().postDataJSON()?.q === typed);
  await dialog.getByRole("combobox").fill(typed);
  const { meetings } = (await (await answered).json()) as { meetings: { title: string }[] };
  return { rows: dialog.getByRole("option", { name: new RegExp(`^${TITLE}`) }), meetings };
}

test("a meeting is found with ⌘K, opens beside a conversation from its link, and is on the client's record", async ({ browser, baseURL }) => {
  test.slow(); // two people
  const word = `quillon${Date.now()}`;
  const dana = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const page = await dana.newPage();

  // 1. The hearing's meeting, from the calendar, and Dana's private note on it.
  await page.goto("/calendar/search");
  const search = page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }));
  await expectHydrated(search);
  await search.fill(TITLE);
  await page.getByRole("link", { name: new RegExp(TITLE) }).first().click();
  await page.getByRole("dialog").filter({ hasText: TITLE }).getByRole("button", { name: "Meeting notes" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meeting = new URL(page.url()).pathname;
  await page.getByRole("textbox", { name: "Private notes" }).fill(`Ask about the ${word} invoice`);
  await expect(page.getByRole("region", { name: "Private notes · only you" }).getByRole("status")).toHaveText("Saved", { timeout: 10_000 });

  // 2. ⌘K finds it by the word in the note, from another page, and opens it.
  await page.goto("/calendar");
  const { rows: found } = await find(page, word);
  await expect(found).toHaveCount(1);
  await expect(found).toContainText("in the notes");
  await found.click();
  await expect(page).toHaveURL(new RegExp(`${meeting}$`));

  // 3. Its address in the matter's channel becomes a card, which opens the meeting beside the conversation.
  await page.goto("/messages");
  await openChannel(page, CHANNELS.dispute);
  await composer(page).fill(`Notes for ${word}: ${baseURL}${meeting}`);
  await composer(page).press("Enter");
  const card = log(page).locator('[role="article"]').filter({ hasText: `Notes for ${word}` }).last().getByRole("link", { name: new RegExp(`^${TITLE}`) });
  await card.click();
  const preview = page.getByRole("complementary", { name: "Preview" });
  await expect(preview.getByRole("heading", { level: 2, name: TITLE })).toBeVisible();
  await expect(preview).toContainText(`Ask about the ${word} invoice`);
  await expect(preview.getByRole("button", { name: /Bellhaven/ })).toBeVisible();
  await expectAccessible(page);
  await preview.getByRole("link", { name: "Open meeting" }).click();
  await expect(page).toHaveURL(new RegExp(`${meeting}$`));

  // 4. The client's record lists the meeting, as the matter's does.
  await page.goto(`/clients/${CLIENT}`);
  const activities = page.getByRole("tab", { name: "Activities" });
  await expectHydrated(activities);
  await activities.click();
  await expect(page.getByRole("tabpanel", { name: "Activities" }).locator(`a[href="${meeting}"]`).first()).toBeVisible();
  await dana.close();

  // 5. Sam can open the matter: the card and the meeting's name are his too, Dana's private note isn't.
  const sams = await browser.newContext({ storageState: AUTH_STATE.sam, viewport: { width: 1440, height: 900 } });
  const sam = await sams.newPage();
  await sam.goto("/messages");
  await openChannel(sam, CHANNELS.dispute);
  await log(sam).locator('[role="article"]').filter({ hasText: `Notes for ${word}` }).last().getByRole("link", { name: new RegExp(`^${TITLE}`) }).click();
  const his = sam.getByRole("complementary", { name: "Preview" });
  await expect(his.getByRole("heading", { level: 2, name: TITLE })).toBeVisible();
  await expect(his).not.toContainText("Ask about the");
  const named = await find(sam, "preliminary conf");
  await expect(named.rows).not.toHaveCount(0);
  const noted = await find(sam, word);
  expect(noted.meetings).toEqual([]);
  await expect(noted.rows).toHaveCount(0);
  await sams.close();
});
