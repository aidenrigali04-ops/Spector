import { expect, test, type Locator, type Page } from "@playwright/test";
import { AUTH_STATE, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * Time from one's own day (M5, Slice 6c), on local mode's seeded firm. Dana logs a call on the Bellhaven dispute, and
 * her Time page offers it back as time. She has it open in two tabs: the first records it, and the second is told and
 * loses the suggestion. Deleting the entry brings it back. Priya's day hasn't got Dana's call. The spec deletes the time
 * it records, so the billing specs after it count what they did.
 *
 * Other specs move the firm's billing clock, so the day is found by its date and not taken to be the billing today.
 */

/** A second try finds the first one's call still there, so each has a call and an entry of its own. */
const minutes = () => 24 + test.info().retry;
const words = () => `Day spec ${minutes()}: phone call about the delivery receipts`;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

const sheet = (page: Page) => page.getByRole("dialog", { name: "Time from your day" });
const theCall = (page: Page) => sheet(page).getByRole("listitem").filter({ hasText: `, ${minutes()} min` });
const hours = (of: Locator) => of.getByRole("textbox", { name: /^Hours for / });
const toast = (page: Page, text: string) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();

/** Opens the sheet on the week of `day` and goes to that day, as the arrows do. */
async function openDay(page: Page, day: string): Promise<void> {
  await page.goto(`/invoices/time?week=${day}`);
  const button = page.getByRole("button", { name: "From your day" });
  await expectHydrated(button);
  await button.click();
  const shown = sheet(page).getByRole("heading", { level: 3 });
  await expect(shown).toBeVisible();
  const at = async () => new Date(`${await shown.textContent()} UTC`).toISOString().slice(0, 10);
  for (let i = 0; i < 7 && (await at()) !== day; i++) {
    const was = await shown.textContent();
    await sheet(page).getByRole("button", { name: (await at()) < day ? "The day after" : "The day before" }).click();
    await expect(shown).not.toHaveText(was!);
  }
  expect(await at()).toBe(day);
  await expect(sheet(page).getByText("Reading your day.")).toHaveCount(0);
}

/** Leaves hours on the call alone, whatever else the seeded calendar has on this day. */
async function onlyTheCall(page: Page): Promise<void> {
  for (const field of await hours(sheet(page)).all()) await field.fill("");
  await hours(theCall(page)).fill("0.4");
  await theCall(page).getByRole("textbox", { name: /^What you did for / }).fill(words());
  await expect(sheet(page).getByRole("button", { name: "Record 1 entry, 0.4 h" })).toBeEnabled();
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.describe.configure({ mode: "serial" });

test.describe("as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1440, height: 900 } });

  test("a call she logged is offered as time, recorded once however many tabs have it, and offered again when the entry is deleted", async ({ page, context }) => {
    await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
    const call = page.getByRole("group", { name: "Quick actions" }).getByRole("button", { name: "Call" });
    await expectHydrated(call);
    await call.click();
    const log = page.getByRole("dialog", { name: "Log call" });
    await log.getByRole("combobox", { name: "Person" }).click();
    await page.getByRole("option", { name: "Marcus Hale" }).click();
    await log.getByRole("combobox", { name: "Outcome" }).click();
    await page.getByRole("option", { name: "Connected" }).click();
    await log.getByRole("spinbutton", { name: "Duration in minutes" }).fill(String(minutes()));
    await log.getByRole("textbox", { name: "Notes" }).fill("Day spec: he'll send the receipts.");
    await log.getByRole("button", { name: "Log call" }).click();
    await toast(page, "Call logged");
    const day = today();

    await openDay(page, day);
    await expect(theCall(page)).toHaveCount(1);
    await expect(theCall(page).getByRole("link", { name: /^Marcus Hale/ })).toBeVisible();
    await expect(theCall(page).getByRole("textbox", { name: "What you did for Marcus Hale" })).toHaveValue("Phone call with Marcus Hale");
    // Its own length, unless the seeded calendar has something timed on this matter today, which it may have been.
    await expect(hours(theCall(page))).toHaveValue(/^(0\.4\d?)?$/);
    // The firm's notes on the call aren't in what the client will read.
    await expect(sheet(page).getByText(/he'll send the receipts/)).toHaveCount(0);
    await expectAccessible(page);
    await shot(page, "day-sheet");

    // Hours that can't be read are said at the field, from the keyboard.
    await onlyTheCall(page);
    await hours(theCall(page)).fill("soon");
    await sheet(page).getByRole("button", { name: /^Record/ }).press("Enter");
    await expect(theCall(page).getByRole("alert")).toHaveText(/^Enter the time as 1\.5/);
    await expect(hours(theCall(page))).toBeFocused();
    await expectAccessible(page);
    await onlyTheCall(page);

    const other = await context.newPage();
    await openDay(other, day);
    await onlyTheCall(other);

    await sheet(page).getByRole("button", { name: "Record 1 entry, 0.4 h" }).click();
    await toast(page, "Recorded 1 entry, 0.4 h");
    await expect(sheet(page)).toHaveCount(0);
    const entry = page.getByRole("button", { name: new RegExp(words()) });
    await expect(entry).toContainText(CONTRACT.label);
    await expect(entry).toContainText("Unbilled");

    // The other tab still had it.
    await sheet(other).getByRole("button", { name: "Record 1 entry, 0.4 h" }).click();
    await expect(sheet(other).getByRole("alert")).toHaveText(/^Some of this was logged or changed since you opened it, so nothing was recorded\./);
    await expect(theCall(other)).toHaveCount(0);
    await expectAccessible(other);
    await other.close();
    await page.reload();
    await expect(entry).toHaveCount(1);

    await expectHydrated(entry);
    await entry.click();
    await page.getByRole("dialog", { name: "Time entry" }).getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("dialog", { name: "Delete this entry?" }).getByRole("button", { name: "Delete entry" }).click();
    await toast(page, "Entry deleted");
    await expect(entry).toHaveCount(0);
    await openDay(page, day);
    await expect(theCall(page)).toHaveCount(1);
  });

  test("Spector writes the words of a matter's things, over nothing she typed, and takes them back", async ({ page }) => {
    await openDay(page, today());
    const matter = sheet(page).getByRole("region", { name: CONTRACT.label });
    const said = theCall(page).getByRole("textbox", { name: /^What you did for / });
    await expect(said).toHaveValue("Phone call with Marcus Hale");
    const was = await hours(theCall(page)).inputValue();
    // Another thing on the matter that day, if the seeded calendar has one, has words of her own.
    const others = matter.getByRole("listitem").filter({ hasNotText: `, ${minutes()} min` }).getByRole("textbox", { name: /^What you did for / });
    const mine = (await others.count()) ? others.first() : null;
    await mine?.fill("My own words");

    await matter.getByRole("button", { name: "Write descriptions" }).click();
    await expect(said).toHaveValue("Phone call with Marcus Hale about the delivery receipts");
    await expect(theCall(page).getByText("Written by Spector.")).toBeVisible();
    await expect(matter.getByRole("status")).toHaveText(/^Spector wrote \d+ descriptions?.* before you record\.$/);
    if (mine) await expect(mine).toHaveValue("My own words");
    // The hours stay hers to say.
    await expect(hours(theCall(page))).toHaveValue(was);
    await expectAccessible(page);
    await shot(page, "day-sheet-words");
    await page.setViewportSize({ width: 375, height: 760 });
    await expectAccessible(page);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    expect(await sheet(page).evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right)) - window.innerWidth)).toBeLessThanOrEqual(0);
    await shot(page, "day-sheet-words-phone");

    await matter.getByRole("button", { name: "Undo" }).click();
    await expect(said).toHaveValue("Phone call with Marcus Hale");
    if (mine) await expect(mine).toHaveValue("My own words");
    await expect(matter.getByRole("button", { name: "Write descriptions" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
  });

  test("the sheet fits a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await openDay(page, today());
    await expect(theCall(page)).toBeVisible();
    // Which waits until the sheet has slid in, so it's measured where it stays.
    await expectAccessible(page);
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    expect(await sheet(page).evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right)) - window.innerWidth)).toBeLessThanOrEqual(0);
    await expect(sheet(page).getByRole("button", { name: /^Record/ })).toBeInViewport();
    await shot(page, "day-sheet-phone");
    // Closed from the keyboard, it goes back to where it was opened.
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "From your day" })).toBeFocused();
  });
});

test.describe("as Priya", () => {
  test.use({ storageState: AUTH_STATE.priya });

  test("her day is her own: Dana's call isn't in it", async ({ page }) => {
    await openDay(page, today());
    await expect(theCall(page)).toHaveCount(0);
  });
});
