import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * An event in words (Calendar's AI, part 1), on local mode's seeded firm and the recorded replies. Dana types a line as
 * the title, reads how Spector takes it, applies it, takes it back, applies it again and saves. Nothing is on the
 * calendar before Save. Then by keyboard in the full editor, and on a phone.
 */

const HOUR = 48;
const PREP = "Prep Sam for the Bellhaven dispute hearing Thu 10-11 in Room 2, bring the exhibits";
const TITLE = "Prep Sam for the Bellhaven dispute hearing";

/** Quick create, from a click on an hour of a week long after the seeded events. */
async function quickCreate(page: Page) {
  await page.goto("/calendar?view=week&date=2027-04-07");
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  await page.locator("[data-week-grid] [data-view-body]").evaluate((el, top) => (el.scrollTop = top), 8 * HOUR);
  const box = (await page.locator("[data-week-grid] [data-day='2027-04-07']").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 10.1 * HOUR);
  const quick = page.getByRole("dialog", { name: "New event" });
  await expect(quick).toBeVisible();
  return quick;
}

const found = async (page: Page) => {
  await page.goto("/calendar/search");
  const search = page.getByLabel("Search the calendar");
  await expectHydrated(search);
  await search.fill(TITLE);
  return page.getByRole("link", { name: new RegExp(TITLE) });
};

test("a line in quick create becomes an event: read, applied, taken back, applied and saved", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const quick = await quickCreate(page);
  const title = quick.getByLabel("Title");
  await title.fill(PREP);
  await quick.getByRole("button", { name: "Fill in with Spector" }).click();

  const read = quick.getByRole("region", { name: "Spector reads it as" });
  await expect(read).toContainText(TITLE);
  await expect(read).toContainText("10 – 11 AM");
  await expect(read).toContainText("Bellhaven contract dispute");
  await expect(read).toContainText("Sam Reyes");
  await expect(read).toContainText("Room 2");
  await expect(read).toContainText("bring the exhibits");
  await expect(title).toHaveValue(PREP);
  await expectAccessible(page);

  await read.getByRole("button", { name: "Apply" }).click();
  await expect(title).toHaveValue(TITLE);
  await expect(quick).toContainText("Filled in by Spector.");
  await expect(quick).toContainText("Sam Reyes");
  await expectAccessible(page);

  // Back to the words as they were typed, and nothing else in the form.
  await quick.getByRole("button", { name: "Undo" }).click();
  await expect(title).toHaveValue(PREP);
  await expect(quick).not.toContainText("Sam Reyes");

  await quick.getByRole("button", { name: "Fill in with Spector" }).click();
  await read.getByRole("button", { name: "Apply" }).click();
  await expect(title).toHaveValue(TITLE);

  // Nothing is saved until Save, as another tab shows.
  const other = await context.newPage();
  await found(other);
  await expect(other.getByText("No events match")).toBeVisible();
  await other.close();
  await quick.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Event saved for Thu/)).toBeVisible();

  // It's there on its own day, with what the line said. Then gone again, for the other specs.
  const link = await found(page);
  await expect(link).toHaveCount(1);
  await link.click();
  const card = page.getByRole("dialog");
  await expect(card).toContainText(TITLE);
  await expect(card).toContainText("10 – 11 AM");
  await expect(card).toContainText("Room 2");
  await card.getByRole("button", { name: "Delete event" }).click();
  await expect(page.getByText("Event deleted")).toBeVisible();
  await context.close();
});

test("a deadline by keyboard in the full editor, and a line with no event in it", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto("/calendar/event/new");
  const title = page.getByLabel("Title");
  await expectHydrated(title);
  const fill = page.getByRole("button", { name: "Fill in with Spector" });
  await title.fill("What do I have on Thursday?");
  await fill.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Spector found nothing to put on the calendar in this.")).toBeVisible();

  await title.fill("Reply brief due January 15 on the contract dispute");
  await fill.focus();
  await page.keyboard.press("Enter");
  const read = page.getByRole("region", { name: "Spector reads it as" });
  await expect(read).toContainText("Deadline");
  await expect(read).toContainText("Bellhaven contract dispute");
  // The keyboard is on Apply: the button that asked is gone.
  const apply = read.getByRole("button", { name: "Apply" });
  await expect(apply).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press("Enter");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Reply brief due");
  await expect(page.getByLabel("Start date")).toHaveValue(/^\d{4}-01-15$/);
  await expectAccessible(page);
  await context.close();
});

test("fits a phone", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto("/calendar/event/new");
  const title = page.getByLabel("Title");
  await expectHydrated(title);
  await title.fill(PREP);
  await page.getByRole("button", { name: "Fill in with Spector" }).click();
  const read = page.getByRole("region", { name: "Spector reads it as" });
  await expect(read).toContainText("Room 2");
  const box = (await read.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await read.getByRole("button", { name: "Apply" }).click();
  await expect(title).toHaveValue(TITLE);
  await expect(page.getByText("Filled in by Spector.")).toBeVisible();
  await context.close();
});
