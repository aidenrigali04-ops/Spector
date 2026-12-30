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

test("import a calendar file, find it on its week, import it again to nothing new, and export it back", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, acceptDownloads: true });
  const page = await context.newPage();
  const file = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:e2e-expert@example.com",
    "DTSTART:20270301T150000Z",
    "DTEND:20270301T160000Z",
    "SUMMARY:Expert call (imported)",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:e2e-standup@example.com",
    "DTSTART;TZID=America/New_York:20270302T090000",
    "DTEND;TZID=America/New_York:20270302T093000",
    "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=3",
    "SUMMARY:Stand-up (imported)",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const importFile = async (text = file) => {
    await page.getByRole("button", { name: "Options for Dana Okafor" }).click();
    await page.getByRole("menuitem", { name: "Import events" }).click();
    const dialog = page.getByRole("dialog", { name: "Import events" });
    await dialog.locator('input[type="file"]').setInputFiles({ name: "work.ics", mimeType: "text/calendar", buffer: Buffer.from(text) });
    await expect(dialog.getByTestId("import-summary")).toHaveText("2 events, 1 of them repeating");
    return dialog;
  };

  await page.goto("/calendar?view=week&date=2027-03-01");
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  const dialog = await importFile();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Import 2 events" }).click();
  await expect(page.getByText("Imported 2 events")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.locator("[data-week-grid]").getByText("Expert call (imported)")).toBeVisible();
  await expect(page.locator("[data-week-grid]").getByText("Stand-up (imported)")).toBeVisible();

  await (await importFile()).getByRole("button", { name: "Import 2 events" }).click();
  await expect(page.getByText("Nothing new: all 2 events were already there.")).toBeVisible();

  // Sent again with the call on another day: both days are shown, and it moves only once it's ticked.
  const moved = file.replaceAll("20270301T", "20270303T");
  await (await importFile(moved)).getByRole("button", { name: "Import 2 events" }).click();
  const dates = page.getByRole("dialog", { name: "The file has another date for one event" });
  await expect(dates).toContainText("Monday, March 1 · 10 – 11 AM");
  await expect(dates).toContainText("Wednesday, March 3 · 10 – 11 AM");
  await expect(dates.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
  await dates.getByRole("checkbox", { name: /Expert call/ }).click();
  await expectAccessible(page);
  await dates.getByRole("button", { name: "Move 1 event" }).click();
  await expect(page.getByText("Moved 1 event")).toBeVisible();
  await expect(dates).toBeHidden();
  await (await importFile(moved)).getByRole("button", { name: "Import 2 events" }).click();
  await expect(page.getByText("Nothing new: all 2 events were already there.").last()).toBeVisible();

  await page.getByRole("button", { name: "Options for Dana Okafor" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export" }).click()]);
  expect(download.suggestedFilename()).toBe("Dana Okafor.ics");
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString("utf8"));
  expect(text).toContain("UID:e2e-standup@example.com");
  expect(text).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=3");
  await context.close();
});
