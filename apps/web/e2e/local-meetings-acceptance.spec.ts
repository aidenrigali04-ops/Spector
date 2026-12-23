import { expect, type Browser, type Page, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, type Person } from "./docs-support";

/*
 * Meetings (M7), slice 5: the done-when lists that the slice specs don't already walk, as Dana, Sam and Priya, with
 * axe on every page, and the phone layout. (Slice 2's is local-meetings-people, slice 3's three screens are
 * local-meetings-calendar, slice 4's is local-meetings-tasks.) Local mode's seeded firm: Dana owns it, Sam is an
 * attorney, and Priya, a paralegal, is walled off the Ridgeway acquisition, so she sees its events as Busy.
 */

const PHONE = { width: 390, height: 844 };

async function as(browser: Browser, who: Person, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ storageState: AUTH_STATE[who], viewport });
  return { context, page: await context.newPage() };
}

/** Opens an event's meeting from its card on the calendar, the way slice 3 offers it. */
async function openMeeting(page: Page, title: string): Promise<string> {
  await page.goto("/calendar/search");
  const search = page.getByRole("searchbox", { name: "Search the calendar" }).or(page.getByRole("textbox", { name: "Search the calendar" }));
  await expectHydrated(search);
  await search.fill(title);
  await page.getByRole("link", { name: new RegExp(title) }).first().click();
  await page.getByRole("dialog").filter({ hasText: title }).getByRole("button", { name: "Meeting notes" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return new URL(page.url()).pathname;
}

test("slice 1: a note saved and reopened is one record, and a private note is Sam's alone", async ({ browser }) => {
  const words = `Sam's read: settle under the reserve (${Date.now().toString(36)})`;
  const sam = await as(browser, "sam");
  const meeting = await openMeeting(sam.page, "Preliminary conference");
  // The private block (redesign R2): the Docs editor renders once the page has hydrated.
  const notes = sam.page.getByRole("textbox", { name: "Private notes" });
  await expect(notes).toBeVisible();
  const saved = sam.page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === meeting);
  await notes.fill(words);
  await saved;
  await expect(sam.page.getByRole("region", { name: "Private notes · only you" }).getByRole("status")).toHaveText("Saved");
  await sam.page.reload();
  await expect(sam.page.getByRole("textbox", { name: "Private notes" })).toHaveText(words);
  await expectAccessible(sam.page);
  await sam.context.close();

  for (const who of ["dana", "priya"] as const) {
    const other = await as(browser, who);
    await other.page.goto(meeting);
    await expect(other.page.getByRole("heading", { level: 1, name: "Preliminary conference" })).toBeVisible();
    await expect(other.page.getByText(words)).toHaveCount(0);
    await expect(other.page.getByRole("textbox", { name: "Notes", exact: true })).toBeVisible();
    await expect(other.page.getByRole("textbox", { name: "Private notes" })).not.toContainText(words);
    await expectAccessible(other.page);
    await other.context.close();
  }
});

test("slice 3: a colleague who sees only Busy can't open the meeting, from the calendar or by its link", async ({ browser }) => {
  const dana = await as(browser, "dana");
  const meeting = await openMeeting(dana.page, "Ridgeway diligence review");
  await dana.context.close();

  const priya = await as(browser, "priya");
  await priya.page.goto(meeting);
  await expect(priya.page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(priya.page.getByText("Ridgeway diligence review")).toHaveCount(0);
  await expectAccessible(priya.page);
  await priya.context.close();
});

test("slice 3: moving the event keeps its meeting", async ({ browser }) => {
  test.slow(); // five page loads and a save
  const title = "Bellhaven document collection";
  // Priya organized it, so she moves it.
  const priya = await as(browser, "priya");
  const { page } = priya;
  const meeting = await openMeeting(page, title);

  // To the event's card from the meeting's own link, then its editor, and an hour on (or back, if a run before moved it).
  await page.getByRole("link", { name: "Open the event" }).click();
  await expect(page.getByRole("dialog").filter({ hasText: title })).toBeVisible();
  const event = new URL(page.url()).searchParams.get("event");
  expect(event).toBeTruthy();
  await page.goto(`/calendar/event/${event}`);
  const start = page.getByLabel("Start time");
  await expectHydrated(start);
  await expect(start).toBeEnabled();
  const [startWas, endWas] = [await start.inputValue(), await page.getByLabel("End time").inputValue()];
  const shift = Number(startWas.split(":")[0]) >= 16 ? -1 : 1;
  const moved = (t: string) => `${String(Number(t.split(":")[0]) + shift).padStart(2, "0")}:${t.split(":")[1]}`;
  await start.fill(moved(startWas));
  await page.getByLabel("End time").fill(moved(endWas));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).not.toHaveURL(/\/calendar\/event\//);

  // The same meeting, for her and for Dana.
  expect(await openMeeting(page, title)).toBe(meeting);
  await priya.context.close();
  const dana = await as(browser, "dana");
  expect(await openMeeting(dana.page, title)).toBe(meeting);
  await dana.context.close();
});

test("the phone layout: a meeting reads and works at 390 wide, for Sam and Priya", async ({ browser }) => {
  test.slow(); // two people, each on a desk and a phone
  for (const who of ["sam", "priya"] as const) {
    const desk = await as(browser, who);
    const meeting = await openMeeting(desk.page, "Kickoff: Bellhaven contract dispute");
    await desk.context.close();

    const phone = await as(browser, who, PHONE);
    const { page } = phone;
    await page.goto(meeting);
    await expect(page.getByRole("heading", { level: 1, name: "Kickoff: Bellhaven contract dispute" })).toBeVisible();
    const notes = page.getByRole("textbox", { name: "Notes", exact: true });
    await expect(notes).toBeVisible();
    await expect(page.getByRole("button", { name: "Make a task" })).toBeVisible();
    // Nothing runs off the side.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);

    // The task dialog fits too.
    await notes.fill(`Phone line for ${who}`);
    await notes.press("ControlOrMeta+a");
    await page.getByRole("button", { name: "Make a task" }).click();
    const dialog = page.getByRole("dialog", { name: "Make a task" });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await phone.context.close();
  }
});
