import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * My week (Calendar's AI, part 6), on local mode's seeded firm. Dana opens it from the calendar's header: her own
 * deadlines, the times she's booked twice and her open tasks, there at once. A press asks what needs preparing, and
 * each line goes to its event or its record. An event's name opens its card on the calendar, twice in a row too. On a
 * phone it fits. The answers are recordings (packages/evals/fixtures/features/calendar-week.json), so this is the
 * button, the panel and its links, not what a model would say. What's read, and who may ask, is proven in
 * src/server/calendar/my-week.test.ts.
 */

/** On the firm's clock, as the seeded weeks are. */
const day = (from: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + from * 86_400_000));
/** A day of next week: all of it is still to come, whichever day this runs on. */
const NEXT = day(7);
const panel = (page: Page) => page.getByRole("dialog", { name: "My week" });
const card = (page: Page, title: string) => page.getByRole("dialog", { name: title });

async function openWeek(page: Page, address = `/calendar?view=week&date=${NEXT}`): Promise<void> {
  await page.goto(address);
  const button = page.getByRole("button", { name: "My week" });
  await expectHydrated(button);
  await button.click();
  await expect(panel(page).getByRole("region", { name: "Deadlines" })).toBeVisible();
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("my week has her own deadlines at once, and says what needs preparing when it's asked", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/calendar/week") && r.method() === "POST" && asked.push(r.url())));
  await openWeek(page);
  await expect(panel(page).getByRole("region", { name: "Deadlines" })).toContainText("Expert disclosure due");
  await expect(panel(page).getByRole("region", { name: "Deadlines" })).toContainText("Ridgeway: HSR filing due");
  await expect(panel(page).getByRole("region", { name: "Deadlines" })).toContainText("You're the backup");
  expect(asked).toEqual([]);
  await expectAccessible(page);
  await shot(page, "week-1-panel");

  const preparing = panel(page).getByRole("region", { name: "What needs preparing" });
  await preparing.getByRole("button", { name: "Find what's still open" }).click();
  await expect(preparing).toContainText("The expert disclosure is Dana Okafor's to serve, with Sam Reyes as the backup.");
  await expect(preparing).toContainText("The HSR filing is with Sam Reyes, and Dana Okafor is the backup.");
  await expect(preparing.getByRole("link", { name: /^Open Expert disclosure due, / })).toHaveAttribute("href", /^\/calendar\/event\//);
  await expect(preparing).toContainText("Only you can see this, and it isn't saved.");
  expect(asked).toHaveLength(1);
  await expectAccessible(page);
  await shot(page, "week-2-preparing");

  // Closed and opened again, it's as it was.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "My week" })).toBeFocused();
  await page.getByRole("button", { name: "My week" }).click();
  await expect(preparing).toContainText("The HSR filing is with Sam Reyes");
  expect(asked).toHaveLength(1);
});

test("an event's name opens its card on the calendar, and again when it's pressed again", async ({ page }) => {
  await openWeek(page);
  const deadline = panel(page).getByRole("link", { name: "Expert disclosure due", exact: true });
  await deadline.click();
  await expect(card(page, "Expert disclosure due")).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await shot(page, "week-3-card");
  await page.keyboard.press("Escape");
  await expect(card(page, "Expert disclosure due")).toBeHidden();

  await page.getByRole("button", { name: "My week" }).click();
  await deadline.click();
  await expect(card(page, "Expert disclosure due")).toBeVisible();
  await page.keyboard.press("Escape");

  // From a month, it lands on the week with the card open.
  await openWeek(page, `/calendar?view=month&date=${NEXT}`);
  await panel(page).getByRole("link", { name: "Ridgeway: HSR filing due", exact: true }).click();
  await expect(card(page, "Ridgeway: HSR filing due")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the button, the panel and what it says fit", async ({ page }) => {
    await openWeek(page, `/calendar?date=${NEXT}`);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await panel(page).getByRole("button", { name: "Find what's still open" }).click();
    await expect(panel(page)).toContainText("The HSR filing is with Sam Reyes");
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await shot(page, "week-4-phone");
    await page.keyboard.press("Escape");
    await shot(page, "week-5-phone-header");
  });
});
