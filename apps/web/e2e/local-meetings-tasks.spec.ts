import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Meetings (M7), slice 4, on local mode's seeded firm: Dana opens the dispute's kickoff from its calendar card, selects
 * a line of her notes and makes it a task for Priya, due on a day she picks. The meeting lists it under Action items;
 * the same words again give back the task already made; and the task is on Priya's calendar that day. The dialog and
 * the meeting page pass axe.
 */

const TITLE = "Kickoff: Bellhaven contract dispute";

test("a line of the notes becomes one task, on its owner's calendar", async ({ browser }) => {
  const stamp = Date.now().toString(36);
  const words = `Send Bellhaven the scheduling letter ${stamp}`;
  // A few days ahead, so it's after today on any clock.
  const due = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

  const dana = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await dana.newPage();
  await page.goto("/calendar/search");
  const search = page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }));
  await expectHydrated(search);
  await search.fill(TITLE);
  await page.getByRole("link", { name: new RegExp(TITLE) }).first().click();
  await page.getByRole("dialog").filter({ hasText: TITLE }).getByRole("button", { name: "Meeting notes" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);

  // Select a line of the notes and make it a task.
  // The notepad (redesign R2) is the Docs editor, which renders once the page has hydrated.
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await expect(notes).toBeVisible();
  await notes.fill(words);
  const make = page.getByRole("button", { name: "Make a task" });
  await expect(make).toBeDisabled();
  await notes.press("ControlOrMeta+a");
  await expect(make).toBeEnabled();
  await make.click();
  const dialog = page.getByRole("dialog", { name: "Make a task" });
  await expect(dialog.locator("blockquote")).toHaveText(words);
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue(words);
  await dialog.getByRole("combobox", { name: "Owner" }).click();
  await page.getByRole("option", { name: "Priya Natarajan" }).click();
  await dialog.getByLabel("Due").fill(due);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Make task" }).click();
  await expect(dialog).toBeHidden();

  const items = page.getByRole("region", { name: "Action items" });
  await expect(items.getByText(words, { exact: true })).toBeVisible();
  await expect(items).toContainText("Priya Natarajan, due");
  await expectAccessible(page);

  // The same words again are the task already made.
  await notes.click();
  await notes.press("ControlOrMeta+a");
  await make.click();
  await dialog.getByRole("button", { name: "Make task" }).click();
  await expect(dialog.getByRole("status")).toContainText("These words are already a task.");
  await expect(dialog.getByRole("button", { name: "Make task" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(items.getByText(words, { exact: true })).toHaveCount(1);
  await dana.close();

  // It's on Priya's calendar the day it's due.
  const priya = await browser.newContext({ storageState: AUTH_STATE.priya, viewport: { width: 1280, height: 900 } });
  const hers = await priya.newPage();
  await hers.goto(`/calendar?view=schedule&date=${due}`);
  await expect(hers.getByRole("checkbox", { name: `Complete ${words}` })).toBeVisible();
  await priya.close();
});
