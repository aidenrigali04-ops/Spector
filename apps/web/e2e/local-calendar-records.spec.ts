import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Calendar (M2), Slice 5d's records part, on local mode's seeded firm: a matter's record lists its next events under
 * Upcoming and every one on its Events tab, and a client's lists its own and its matters'. Each opens its card on the
 * calendar. Sam's private event on the matter stays out of Dana's list, and both records pass axe.
 */

const MATTER = "5eed0000-0000-4000-8000-00000000a771"; // the Bellhaven contract dispute
const CLIENT = "5eed0000-0000-4000-8000-0000000c11e1"; // Bellhaven Marine Supply

test("a matter's events: the next under Upcoming, all on the Events tab, each opening its card", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`/matters/${MATTER}`);
  const tabs = page.getByRole("tablist", { name: "Matter record" });
  await expectHydrated(tabs.getByRole("tab", { name: "Events" }));

  // Under Upcoming, beside the open tasks: the next few, soonest first.
  const upcoming = page.locator("[data-upcoming-events]");
  await expect(upcoming.getByText("On the calendar")).toBeVisible();
  // The seeded dispute has more than five still to come, so the rest are on the Events tab.
  await expect(upcoming.locator("a[data-result]")).toHaveCount(5);
  await expect(upcoming.getByRole("button", { name: "All events" })).toBeVisible();

  // The Events tab: what's coming up, then what's past; nobody's private event but your own.
  await tabs.getByRole("tab", { name: "Events" }).click();
  const list = page.locator("[data-record-events]");
  await expect(list.getByRole("region", { name: "Coming up" })).toContainText("Hearing: summary judgment");
  await expect(list.getByRole("region", { name: "Past" })).toContainText("Kickoff: Bellhaven contract dispute");
  await expect(list).not.toContainText("Bellhaven: settlement authority");
  await expect(list.getByRole("link", { name: "Add event" })).toHaveAttribute("href", `/calendar/event/new?matter=${MATTER}`);
  await expectAccessible(page);

  // A row opens the event's card on the calendar, on its day.
  await list.getByRole("link", { name: /Hearing: summary judgment/ }).click();
  await expect(page).toHaveURL(/\/calendar\?.*event=/);
  await expect(page.getByRole("dialog")).toContainText("Hearing: summary judgment");
  await context.close();
});

test("a client's events: its own and each of its matters'", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`/clients/${CLIENT}`);
  const tabs = page.getByRole("tablist", { name: "Client record" });
  await expectHydrated(tabs.getByRole("tab", { name: "Events" }));
  await tabs.getByRole("tab", { name: "Events" }).click();
  const list = page.locator("[data-record-events]");
  // The client's own lunch, the dispute's kickoff and the lease's first draft.
  await expect(list).toContainText("Lunch with Bellhaven's general counsel");
  await expect(list).toContainText("Kickoff: Bellhaven contract dispute");
  await expect(list).toContainText("Harbor Point: first draft of the lease amendment");
  await expect(list).not.toContainText("Ridgeway");
  // A client's events are added on a matter or on the calendar, so the tab has no Add event.
  await expect(list.getByRole("link", { name: "Add event" })).toHaveCount(0);
  await expectAccessible(page);
  await context.close();
});
