import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Calendar (M2), Slice 6: the plan's done-when list, on local mode's seeded firm. Each event is made in April 2027,
 * clear of the seeded month and the other specs. Dana creates, moves, resizes, edits and deletes an event by mouse,
 * then again by keyboard; Priya, walled off the Ridgeway acquisition, sees Sam's call on it as Busy; and every view
 * passes axe.
 */

const HOUR = 48;

async function openWeek(page: Page, date: string) {
  await page.goto(`/calendar?view=week&date=${date}`);
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  await expect(page.locator("[data-week-grid]")).toBeVisible();
  // Morning in view, so the slots the mouse goes to are on screen.
  await page.locator("[data-week-grid] [data-view-body]").evaluate((el, top) => (el.scrollTop = top), 8 * HOUR);
}

const blockNamed = (page: Page, title: string) => page.locator("[data-week-grid] [data-event-key]", { hasText: title });

test("by mouse: create from a slot, move, resize, edit, delete and undo", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await openWeek(page, "2027-04-07");
  const column = page.locator("[data-week-grid] [data-day='2027-04-07']");
  const slot = async (hour: number) => {
    const box = (await column.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + hour * HOUR };
  };

  // A click on 10 AM makes an hour's draft there.
  const ten = await slot(10.1);
  await page.mouse.click(ten.x, ten.y);
  const quick = page.getByRole("dialog", { name: "New event" });
  await quick.getByLabel("Title").fill("Mouse-made meeting");
  await expectAccessible(page);
  await quick.getByRole("button", { name: "Save" }).click();
  const block = blockNamed(page, "Mouse-made meeting");
  await expect(block).toContainText("10 – 11 AM");

  // Dragged down an hour.
  const box = (await block.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 12 + HOUR, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText("Event moved")).toBeVisible();
  await expect(block).toContainText("11 AM – 12 PM");

  // Its bottom edge dragged down an hour.
  const edge = (await block.locator("[data-resize]").boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 + HOUR, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText("End time changed")).toBeVisible();
  await expect(block).toContainText("11 AM – 1 PM");

  // A double-click opens the editor.
  await block.dblclick();
  await expect(page).toHaveURL(/\/calendar\/event\//);
  const title = page.getByLabel("Title");
  await expectHydrated(title);
  await title.fill("Mouse-made meeting, edited");
  await page.getByRole("button", { name: "Save" }).click();
  const edited = blockNamed(page, "Mouse-made meeting, edited");
  await expect(edited).toBeVisible();

  // Deleted from its card, and back with Undo.
  await edited.click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete event" }).click();
  // The deletion's own Undo: "End time changed" can still offer one when the editor came and went within its 5 seconds.
  const deleted = page.getByRole("status", { name: "Notifications" }).locator("> div", { hasText: "Event deleted" });
  await expect(deleted).toBeVisible();
  await expect(edited).toHaveCount(0);
  await deleted.getByRole("button", { name: "Undo" }).click();
  await expect(edited).toBeVisible();
  await context.close();
});

test("by keyboard: c to create, then move, resize, edit and delete from the card", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await openWeek(page, "2027-04-14");

  await page.keyboard.press("c");
  await expect(page).toHaveURL(/\/calendar\/event\/new/);
  const title = page.getByLabel("Title");
  await expectHydrated(title);
  await title.fill("Typed meeting");
  await page.getByLabel("Start date").fill("2027-04-14");
  await page.getByLabel("Start time").fill("14:00");
  await page.getByLabel("End time").fill("15:00");
  await page.getByRole("button", { name: "Save" }).click();

  await openWeek(page, "2027-04-14");
  const block = blockNamed(page, "Typed meeting");
  await expect(block).toContainText("2 – 3 PM");

  // Moved and resized in the editor, from the card's e.
  await block.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("e");
  await expect(page).toHaveURL(/\/calendar\/event\//);
  await expectHydrated(page.getByLabel("Start time"));
  await page.getByLabel("Start time").fill("15:00");
  await page.getByLabel("End time").fill("16:30");
  await page.getByLabel("Title").fill("Typed meeting, moved");
  await page.getByRole("button", { name: "Save" }).click();

  await openWeek(page, "2027-04-14");
  const moved = blockNamed(page, "Typed meeting, moved");
  await expect(moved).toContainText("3 – 4:30 PM");

  // Deleted with the Delete key on its card, and back with z.
  await moved.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(page.getByText("Event deleted")).toBeVisible();
  await expect(moved).toHaveCount(0);
  await page.keyboard.press("z");
  await expect(moved).toBeVisible();
  await context.close();
});

test("a walled colleague's event is Busy to Priya, with nothing of what it is", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.priya, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto("/calendar?view=week");
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  const sam = page.getByRole("checkbox", { name: "Sam Reyes" });
  if (!(await sam.isChecked())) await sam.click();
  // Sam's call with Ridgeway's CFO, this Monday at 11.
  await expect(page.locator("[data-week-grid]").getByRole("button", { name: /^Busy: Sam Reyes, 11 – 11:45 AM/ }).first()).toBeVisible();
  await expect(page.locator("[data-week-grid]")).not.toContainText("Ridgeway");
  await context.close();
});

test("every view, search, Trash, the editor and paper pass axe", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  for (const view of ["day", "4days", "month", "year", "schedule"]) {
    await page.goto(`/calendar?view=${view}`);
    await expectHydrated(page.getByRole("button", { name: "Today" }));
    await expect(page.locator("[data-calendar-view]")).toBeVisible();
    await expectAccessible(page);
  }
  for (const [path, ready] of [
    ["/calendar/search", page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }))],
    ["/calendar/trash", page.getByRole("heading", { name: "Trash" }).or(page.getByText("The trash is empty")).first()],
    ["/calendar/event/new", page.getByLabel("Title")],
    ["/calendar/print?view=week", page.getByRole("heading", { level: 1 })],
  ] as const) {
    await page.goto(path);
    await expect(ready).toBeVisible();
    await expectAccessible(page);
  }
  await context.close();
});
