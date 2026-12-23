import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Meetings (M7), slice 2, on local mode's seeded firm: Dana starts a meeting and adds two guests. Being invited isn't
 * attending: only the guest marked as attended counts. A consent given and then withdrawn shows as withdrawn, with its
 * time. The page passes axe.
 */

test("people and consent: invited isn't attended, and a withdrawn consent shows as withdrawn with its time", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto("/meetings/new");
  await expectHydrated(page.getByRole("button", { name: "Create meeting" }));
  await page.getByLabel("Title").fill("Harbor Point lease walkthrough");
  await page.getByRole("button", { name: "Create meeting" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);

  const people = page.getByRole("region", { name: "People" });
  const add = page.getByRole("form", { name: "Add a person" });
  for (const [name, email] of [
    ["Jordan Pike", "jordan.pike@harborpoint.example"],
    ["Lee Marsh", "lee.marsh@harborpoint.example"],
  ]) {
    await add.getByLabel("Name").fill(name);
    await add.getByLabel("Email").fill(email);
    await add.getByRole("button", { name: "Add" }).click();
    await expect(people.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  }
  await expect(people.getByText("2 invited · 0 attended")).toBeVisible();

  // Lee attended; Jordan was invited and didn't come.
  await people.getByRole("radiogroup", { name: "Did Lee Marsh attend?" }).getByRole("radio", { name: "Attended" }).click();
  await people.getByRole("radiogroup", { name: "Did Jordan Pike attend?" }).getByRole("radio", { name: "Didn't attend" }).click();
  await expect(people.getByText("2 invited · 1 attended")).toBeVisible();

  // Jordan agrees to transcription, then withdraws it.
  const jordan = people.getByRole("listitem").filter({ hasText: "Jordan Pike" });
  await jordan.getByRole("button", { name: "Transcription: No consent recorded. Record a decision" }).click();
  const agree = page.getByRole("dialog", { name: "Transcription consent: Jordan Pike" });
  await expect(agree.getByRole("radio", { name: "Agreed" })).toBeChecked();
  await agree.getByRole("button", { name: "Record decision" }).click();
  await expect(agree).toBeHidden();
  const granted = jordan.getByRole("button", { name: /^Transcription: Granted / });
  await expect(granted).toBeVisible();

  await granted.click();
  const withdraw = page.getByRole("dialog", { name: "Transcription consent: Jordan Pike" });
  await expect(withdraw.getByRole("radio", { name: "Withdrew" })).toBeChecked();
  await withdraw.getByRole("button", { name: "Record decision" }).click();
  await expect(withdraw).toBeHidden();
  await expect(jordan.getByRole("button", { name: /^Transcription: Withdrawn [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s?[AP]M\. Record a decision$/ })).toBeVisible();
  // Nobody else's consent changed: Lee still has none.
  const lee = people.getByRole("listitem").filter({ hasText: "Lee Marsh" });
  await expect(lee.getByRole("button", { name: "Transcription: No consent recorded. Record a decision" })).toBeVisible();

  await expectAccessible(page);
  await context.close();
});
