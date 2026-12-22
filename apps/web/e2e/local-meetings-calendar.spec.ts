import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Meetings (M7), slice 3, on local mode's seeded firm: one calendar occurrence is one meeting, opened from three
 * places. Dana opens the dispute's preliminary conference from its card on the calendar, then from the matter's
 * timeline, then from Meetings' Home (redesign R1), and gets the same meeting each time; from the meeting, the event opens again on the
 * calendar. The meeting page passes axe.
 */

const MATTER = "5eed0000-0000-4000-8000-00000000a771"; // the Bellhaven contract dispute
const TITLE = "Preliminary conference";

test("one occurrence, one meeting: from the calendar, the matter's timeline and Meetings", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // 1. The calendar: find the hearing, open its card, then its meeting notes.
  await page.goto("/calendar/search");
  const search = page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }));
  await expectHydrated(search);
  await search.fill(TITLE);
  await page.getByRole("link", { name: new RegExp(TITLE) }).first().click();
  const card = page.getByRole("dialog").filter({ hasText: TITLE });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Meeting notes" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meeting = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
  await expectAccessible(page);

  // 2. The matter's timeline lists it under Meetings, and opens the same one.
  await page.goto(`/matters/${MATTER}`);
  const activities = page.getByRole("tab", { name: "Activities" });
  await expectHydrated(activities);
  await activities.click();
  const panel = page.getByRole("tabpanel", { name: "Activities" });
  const held = panel.locator("article", { hasText: TITLE }).filter({ has: page.getByRole("link", { name: "Open meeting notes" }) });
  await expect(held).toHaveCount(1);
  await held.getByRole("link", { name: "Open meeting notes" }).click();
  await expect(page).toHaveURL(new RegExp(`${meeting}$`));

  // 3. Meetings' Home lists it with the meetings that have happened, marked Needs review, and opens the same one again.
  await page.goto("/meetings");
  const line = page.locator(`a[href="${meeting}"]`).first();
  await expect(line).toContainText("Needs review");
  await line.click();
  await expect(page).toHaveURL(new RegExp(`${meeting}$`));

  // And back to the calendar, its card open.
  await page.getByRole("link", { name: "Open the event" }).click();
  await expect(page).toHaveURL(/\/calendar\?.*event=/);
  await expect(page.getByRole("dialog").filter({ hasText: TITLE })).toBeVisible();
  await context.close();
});
