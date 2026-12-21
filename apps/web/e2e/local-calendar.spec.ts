import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Calendar (M2), on local mode's seeded firm and its seeded month of events. Dana opens the week, searches with `/`
 * (letters typed at once go into the search, not to the calendar's own keys) and opens a result on its own date.
 * Priya, walled off the Ridgeway acquisition, finds none of its events by name.
 */

test("the week opens, passes axe, and / takes what's typed next into the search", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/calendar?view=week");
  const today = page.getByRole("button", { name: "Today" });
  await expectHydrated(today);
  await expect(page.locator("[data-week-grid]")).toBeVisible();
  await expectAccessible(page);

  await page.keyboard.press("/");
  await page.keyboard.type("motion to compel");
  await expect(page).toHaveURL(/\/calendar\/search/);
  const search = page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }));
  await expect(search).toHaveValue("motion to compel");
  const result = page.getByRole("link", { name: /Hearing: motion to compel/ }).first();
  await expect(result).toBeVisible();
  // A result names its date, so a tab left open overnight still opens the right day.
  expect(await result.getAttribute("href")).toMatch(/[?&]date=\d{4}-\d{2}-\d{2}/);
  await expectAccessible(page);
  await context.close();
});

test("Priya finds nothing of the walled matter by its name", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.priya });
  const page = await context.newPage();
  await page.goto("/calendar/search");
  const search = page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }));
  await expectHydrated(search);
  await search.fill("Ridgeway diligence review");
  await expect(page.getByText("No events match")).toBeVisible();
  await expect(page.getByRole("link", { name: /Ridgeway diligence review/ })).toHaveCount(0);
  await context.close();
});

test("settings: Monday, a 24 hour clock and Los Angeles down the gutter, saved and drawn; then put back", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto("/calendar?view=week&date=2026-12-16");
  const settings = page.getByRole("button", { name: "Settings" });
  await expectHydrated(settings);
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await expectAccessible(page);
  const choose = async (field: string, option: string) => {
    await dialog.getByLabel(field).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  await choose("Week starts on", "Monday");
  await choose("Time format", "13:00");
  await choose("Second time zone", "Los Angeles (PST)");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await expect(page.locator("[data-day-head]").first()).toHaveAttribute("data-day-head", "2026-12-14");
  await expect(page.locator("[data-week-hours]").getByText("13:00", { exact: true }).first()).toBeVisible();
  await expect(page.locator("[data-week-hours] [data-second-zone]").nth(8)).toHaveText("06:00");
  await expect(page.locator("[data-week-grid] [data-second-zone]").filter({ hasText: "PST" })).toBeVisible();
  await expectAccessible(page);

  // Put back as the seed had them, for the other specs.
  await settings.click();
  await choose("Week starts on", "Sunday");
  await choose("Time format", "1:00 PM");
  await choose("Second time zone", "None");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("[data-day-head]").first()).toHaveAttribute("data-day-head", "2026-12-13");
  await context.close();
});
