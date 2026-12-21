import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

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
  const send = page.getByRole("button", { name: "Send to the firm" });
  await expectHydrated(send);
  await page.getByLabel("Your name").fill("Marla Quince");
  await page.getByLabel("Email").fill("marla@quince.example");
  await page.getByLabel("What do you need help with?").fill("My builder walked off the job halfway through.");
  await send.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/has your message\.$/);

  const step = page.getByRole("region", { name: "Book a consultation" });
  await expect(step).toContainText("Pick a time for a 45-minute consultation.");
  const times = step.getByRole("group", { name: /^Times on / });
  await times.getByRole("button").first().click();
  const book = step.getByRole("button", { name: /^Book / });
  await expect(book).toHaveAttribute("aria-disabled", "false");
  await expectAccessible(page);
  await book.click();

  const booked = page.getByRole("region", { name: "Your consultation is booked" });
  await expect(booked).toBeVisible();
  expect((await booked.locator("p").first().textContent()) ?? "").toMatch(/^[A-Z][a-z]+day, [A-Z][a-z]+ \d+, /);
  await expectAccessible(page);
  await context.close();
});

test("it's on Dana's calendar, and the lead's inquiry says when", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/clients");
  const lead = page.getByRole("link", { name: "Marla Quince", exact: true });
  await page.goto((await lead.getAttribute("href"))!);
  const panel = page.getByRole("region", { name: "Inquiry from the intake form" });
  const line = panel.locator("[data-booked]");
  await expect(line).toContainText("Consultation booked from the form:");
  await line.getByRole("link").click();
  await expect(page).toHaveURL(/\/calendar\?date=\d{4}-\d{2}-\d{2}$/);
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  await expect(page.locator("[data-calendar-view] [data-event-id]", { hasText: "Consultation: Marla Quince" }).first()).toBeVisible();
  await context.close();
});
