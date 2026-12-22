import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Meetings redesign, R2 (the notepad), on local mode's seeded firm. Dana starts a phone call from Quick note. The
 * page shows the title over its chips; the notepad is the Docs editor, and a template's headings go in from the
 * bottom pill and stay after a reload, with the template as a chip. Her private block is hers alone. She says
 * a guest is opposing counsel. Sam shares a note on the same meeting, and Dana's pill offers Team notes, which shows
 * it. Every page passes axe.
 */

test("the notepad: chips, a template's headings, private notes, a role, and Team notes", async ({ browser }) => {
  test.slow(); // two people
  const dana = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await dana.newPage();

  // 1. A phone call from Quick note opens on its notepad, under its chips.
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const meeting = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: "Phone call" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^When: Today · .* · Phone · 30 min\. Edit$/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "Meeting details" }).getByText("Privileged", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Not filed · File it" })).toBeVisible();

  // 2. A template's headings go into the notepad, and the notepad saves them.
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  await expect(notes).toBeVisible();
  const pill = page.getByRole("toolbar", { name: "Notes" });
  await pill.getByRole("button", { name: /Template/ }).click();
  await page.getByRole("menuitem", { name: "Settlement call" }).click();
  await expect(notes.getByRole("heading", { name: "Our authority" })).toBeVisible();
  await notes.getByRole("heading", { name: "Where things stand" }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("Corran offered $180k plus abatement");
  await expect(page.getByRole("region", { name: "Notes", exact: true }).getByRole("status").first()).toHaveText("Saved", { timeout: 10_000 });

  // 3. Private notes are a block of their own.
  const mine = page.getByRole("textbox", { name: "Private notes" });
  await mine.fill("Push for a February close");
  await expect(page.getByRole("region", { name: "Private notes · only you" }).getByRole("status")).toHaveText("Saved", { timeout: 10_000 });

  // After a reload: the headings, the line, the private block and the template chip are all still there.
  await page.reload();
  await expect(notes.getByRole("heading", { name: "Where things stand" })).toBeVisible();
  await expect(notes).toContainText("Corran offered $180k plus abatement");
  await expect(mine).toHaveText("Push for a February close");
  await expect(page.getByRole("group", { name: "Meeting details" }).getByText("Settlement call", { exact: true })).toBeVisible();
  await expectAccessible(page);

  // 4. A guest's role, said by the organizer.
  const add = page.getByRole("form", { name: "Add a person" });
  await add.getByRole("radio", { name: "Guest" }).click();
  await add.getByRole("textbox", { name: "Name" }).fill("Mara Quinlan");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  const role = page.getByRole("combobox", { name: "Mara Quinlan's role" });
  await expect(role).toBeVisible();
  await role.click();
  await page.getByRole("option", { name: "Opposing counsel" }).click();
  await expect(role).toHaveText("Opposing counsel");

  // 5. Sam shares a note on the same meeting; Dana's pill now offers Team notes.
  const samContext = await browser.newContext({ storageState: AUTH_STATE.sam, viewport: { width: 1280, height: 900 } });
  const sam = await samContext.newPage();
  await sam.goto(meeting);
  const his = sam.getByRole("textbox", { name: "Notes", exact: true });
  await expect(his).toBeVisible();
  await expect(sam.getByText("Mara Quinlan")).toBeVisible();
  await expect(sam.getByText("Opposing counsel", { exact: true })).toBeVisible();
  await expect(sam.getByText("Push for a February close")).toHaveCount(0);
  await his.fill("Kessler's HVAC report is still outstanding");
  await expect(sam.getByRole("region", { name: "Notes", exact: true }).getByRole("status").first()).toHaveText("Saved", { timeout: 10_000 });
  await samContext.close();

  await page.reload();
  await pill.getByRole("button", { name: "Team notes · 1" }).click();
  const team = page.getByRole("region", { name: "Team notes" });
  await expect(team).toContainText("Kessler's HVAC report is still outstanding");
  await expectAccessible(page);
  await pill.getByRole("button", { name: "My notes" }).click();
  await expect(notes).toBeVisible();
  await dana.close();
});
