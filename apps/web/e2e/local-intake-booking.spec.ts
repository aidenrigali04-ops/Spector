import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";
import { sendIntake } from "./intake-steps";

/*
 * Booking a consultation (Phase 3, Slice 2), on local mode's seeded firm. Dana publishes the brand and sets the
 * consultation length. Someone with no account sends the intake form, picks an open time and books it. It's on
 * Dana's calendar as a consultation, and the new lead's inquiry says when.
 */

test.describe.configure({ mode: "serial" });

let formPath = "";

test("Dana publishes the brand and sets consultations to 45 minutes", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/settings/brand");
  const review = page.getByRole("button", { name: "Review and publish" });
  await expectHydrated(review);
  const card = page.getByRole("region", { name: "Intake form" });
  if (!(await card.isVisible())) {
    await review.click();
    await page.getByRole("button", { name: "Publish brand" }).click();
  }
  await expect(card).toBeVisible();
  formPath = (await card.locator("code").textContent()) ?? "";
  const consult = page.getByRole("region", { name: "Consultations from the form" });
  await expect(consult).toBeVisible();
  await consult.getByRole("radio", { name: "45 min" }).click();
  await consult.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Consultation settings saved")).toBeVisible();
  await context.close();
});

test("an inquirer sends the form, picks an open time and books it", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(formPath);
  await sendIntake(page, { help: "My builder walked off the job halfway through.", name: "Marla Quince", email: "marla@quince.example" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thank you, Marla. Pick a time to talk");
  await expect(page.getByText(/This is a 45-minute consultation/)).toBeVisible();
  const times = page.getByRole("group", { name: /^Times on / });
  await times.getByRole("button").first().click();
  const book = page.getByRole("button", { name: /^Book / });
  await expect(book).toHaveAttribute("aria-disabled", "false");
  await expectAccessible(page);
  await book.click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You're booked");
  await expect(page.locator("[data-booked]").getByRole("heading", { level: 2 })).toHaveText(/^[A-Z][a-z]+day, [A-Z][a-z]+ \d+, /);
  await expectAccessible(page);
  await context.close();
});

test("Dana hears, it's on her calendar, and the lead's inquiry says when", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/clients");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  // One notice for both: the time booked took the first one's place.
  const notice = page.locator("[data-notice]", { hasText: "Marla Quince" });
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText(/booked a consultation for [A-Z][a-z]+, [A-Z][a-z]+ \d+ at \d+(:\d\d)? [AP]M/);
  await expect(notice).toContainText("My builder walked off the job halfway through.");
  await expectAccessible(page);
  await notice.click();
  await expect(page.getByRole("heading", { level: 1, name: "Marla Quince" })).toBeVisible();
  const panel = page.getByRole("region", { name: "Inquiry from the intake form" });
  const line = panel.locator("[data-booked]");
  await expect(line).toContainText("Consultation booked from the form:");
  await line.getByRole("link").click();
  await expect(page).toHaveURL(/\/calendar\?date=\d{4}-\d{2}-\d{2}$/);
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  await expect(page.locator("[data-calendar-view] [data-event-id]", { hasText: "Consultation: Marla Quince" }).first()).toBeVisible();
  await context.close();
});
