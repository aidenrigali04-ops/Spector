import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectHydrated } from "./docs-support";

/*
 * Calendar (M2), Slice 7a: a counted deadline waits for a second attorney. The seeded "Reply papers due" is counted
 * from the opposition's service and was prepared by Sam, so Dana checks it: a different date is a disagreement that
 * keeps it pending, and the same date confirms it.
 */

test("Dana disagrees with a counted deadline, then confirms it, and the week stops marking it", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto("/calendar?view=week");
  await expectHydrated(page.getByRole("button", { name: "Today" }));
  const chip = page.locator("[data-calendar-view] [data-event-id]", { hasText: "Reply papers due" }).first();
  await expect(chip).toHaveAttribute("data-review", "pending");

  // The date it's due, from the editor, so the test counts nothing itself.
  const id = await chip.getAttribute("data-event-id");
  await page.goto(`/calendar/event/${id}`);
  const due = await page.getByLabel("Start date").inputValue();
  expect(due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.goto(`/calendar?view=week&date=${due}`);
  await expectHydrated(page.getByRole("button", { name: "Today" }));

  await chip.click();
  const card = page.getByRole("dialog");
  const panel = card.locator("[data-review]");
  await expect(panel).toHaveAttribute("data-review", "pending");
  await expect(panel).toContainText("Pending verification");
  await expect(panel).toContainText("Court holidays aren't counted in: check them.");
  await panel.getByRole("button", { name: "Confirm date" }).click();
  await expect(panel.getByLabel("Date you counted")).toHaveValue("");
  // The card and its form, on their own: a card floating over the toolbar hides part of its buttons, which axe
  // counts against them (the page without the card passes in local-calendar.spec.ts).
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .include("[role='dialog']")
    .analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 200)}`))).toEqual([]);

  // A day later than the count: the dates disagree, and it stays pending.
  const later = new Date(Date.parse(`${due}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  await panel.getByLabel("Date you counted").fill(later);
  await panel.getByLabel("What it rests on").fill("Served by mail, so a day more.");
  await panel.getByRole("button", { name: "Confirm date" }).click();
  await expect(page.getByText("Dates disagree: the responsible attorneys are told")).toBeVisible();
  await expect(card.locator("[data-review]")).toHaveAttribute("data-review", "disagree");
  await expect(card.locator("[data-review]")).toContainText("Dates disagree: Dana Okafor counted");

  // The same date confirms it, and the week no longer marks it.
  await card.locator("[data-review]").getByRole("button", { name: "Confirm date" }).click();
  await card.getByLabel("Date you counted").fill(due);
  await card.getByLabel("What it rests on").fill("14 days from the opposition's service.");
  await card.locator("[data-review]").getByRole("button", { name: "Confirm date" }).click();
  await expect(page.getByText("Date confirmed")).toBeVisible();
  await expect(card.locator("[data-review]")).toHaveAttribute("data-review", "confirmed");
  await expect(card.locator("[data-review]")).toContainText("Confirmed by Dana Okafor.");
  await page.keyboard.press("Escape");
  await expect(chip).not.toHaveAttribute("data-review", /.+/);
  await context.close();
});
