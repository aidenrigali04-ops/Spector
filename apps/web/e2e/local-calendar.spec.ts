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
