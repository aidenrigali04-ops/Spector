import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Meetings redesign, R3 (the right panel), on local mode's seeded firm. Dana starts a phone call from Quick note and
 * adds a guest. The panel says it isn't filed, and Open in Docs waits for that. She files it under the Bellhaven
 * contract dispute from the panel. She writes notes, then schedules the follow-up: a week later by default, it goes
 * on Calendar, and its meeting has the same matter and people. Back on the call, Open in Docs makes a memo to file
 * with her notes, filed with the matter. Every page passes axe.
 */

const MATTER = "Bellhaven contract dispute";

test("the panel: file it, schedule the follow-up, and open it in Docs as a memo", async ({ browser }) => {
  test.slow(); // three pages, each with its editor
  const stamp = Date.now().toString(36);
  const words = `Corran will answer by Friday ${stamp}`;
  const dana = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await dana.newPage();

  // 1. A phone call, with a guest from outside the firm.
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meeting = new URL(page.url()).pathname;
  const add = page.getByRole("form", { name: "Add a person" });
  await add.getByRole("radio", { name: "Guest" }).click();
  await add.getByRole("textbox", { name: "Name" }).fill("Mara Quinlan");
  await add.getByLabel("Email").fill("mara.quinlan@corran.example");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Mara Quinlan's role" })).toBeVisible();

  // 2. The panel says it isn't filed, and a memo waits for that.
  const panel = page.getByRole("complementary", { name: "File and share" });
  await expect(panel.getByText("Not filed", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Open in Docs/ })).toBeDisabled();
  await expect(panel).toContainText("File the meeting first: a memo is kept with its client.");
  await expectAccessible(page);

  // 3. She files it under the matter from the panel.
  await panel.getByRole("button", { name: "File it" }).click();
  await panel.getByRole("combobox", { name: "Matter" }).fill("Bellhaven contract");
  await panel.getByRole("option", { name: new RegExp(MATTER) }).click();
  await panel.getByRole("button", { name: "File", exact: true }).click();
  await expect(panel.getByRole("link", { name: MATTER })).toBeVisible();
  await expect(panel).toContainText("On the matter's timeline and");
  await expect(page.getByRole("group", { name: "Meeting details" }).getByRole("link", { name: MATTER })).toBeVisible();

  // 4. Her notes.
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await expect(notes).toBeVisible();
  await notes.fill(words);
  await expect(page.getByRole("region", { name: "Notes", exact: true }).getByRole("status").first()).toHaveText("Saved", { timeout: 10_000 });

  // 5. The follow-up: a week later, same matter, and its meeting keeps the guest.
  await panel.getByRole("button", { name: /^Schedule the follow-up/ }).click();
  const dialog = page.getByRole("dialog", { name: "Schedule the follow-up" });
  await expect(dialog.getByRole("textbox", { name: "Title" })).toHaveValue("Follow-up: Phone call");
  const inAWeek = await dialog.getByLabel("Date").inputValue();
  expect(Date.parse(inAWeek) - Date.parse(new Date().toISOString().slice(0, 10))).toBeGreaterThanOrEqual(6 * 86_400_000);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Schedule" }).click();
  await expect(page).not.toHaveURL(new RegExp(`${meeting}$`));
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Follow-up: Phone call" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^When: .* · Phone · 30 min\. Edit$/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "Meeting details" }).getByRole("link", { name: MATTER })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Mara Quinlan's role" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the event" })).toBeVisible();

  // 6. Back on the call, Open in Docs makes a memo to file with her notes.
  await page.goto(meeting);
  const open = page.getByRole("complementary", { name: "File and share" }).getByRole("button", { name: /^Open in Docs/ });
  await expectHydrated(open);
  await open.click();
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}/, { timeout: 20_000 });
  await expect(page.getByText("Privileged and confidential · Attorney work product")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(words)).toBeVisible();
  await expect(page.getByText("Mara Quinlan", { exact: false }).first()).toBeVisible();
  await dana.close();
});

test("the panel on a phone sits under the notes, and passes axe", async ({ browser }) => {
  const sam = await browser.newContext({ storageState: AUTH_STATE.sam, viewport: { width: 390, height: 844 } });
  const page = await sam.newPage();
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "In person" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const panel = page.getByRole("complementary", { name: "File and share" });
  await panel.scrollIntoViewIfNeeded();
  await expect(panel.getByRole("button", { name: "File it" })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Schedule the follow-up/ })).toBeVisible();
  await expectAccessible(page);
  await sam.close();
});
