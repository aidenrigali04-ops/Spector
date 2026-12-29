import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";
import { sidewaysScroll } from "./portal-support";

/*
 * The prep brief (Calendar's AI, part 4), on local mode's seeded firm. Dana opens a hearing that's ahead, asks for its
 * prep brief from the card, and reads what's at stake, what's open and what to bring, each linked to its record. It's
 * asked for once, and a question goes on in the chat with the matter in it. A hearing that's over offers none, and says
 * what its notes are for. On a phone it fits. The answers are recordings (packages/evals/fixtures/features/calendar-prep.json),
 * so this is the card, the sheet and its links, not what a model would say. What Spector is given, and who may ask, is
 * proven in src/server/calendar/prep-route.test.ts.
 */

const HEARING = "Hearing: summary judgment";
const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
const card = (page: Page, title: string) => page.getByRole("dialog", { name: title });
const brief = (page: Page) => page.getByRole("dialog", { name: "Prep brief" });

/** Opens an event's card from the schedule, which lists what's ahead of the day it's opened on. */
async function openCard(page: Page, title: string, from: string): Promise<void> {
  await page.goto(`/calendar?view=schedule&date=${from}`);
  const row = page.getByRole("button", { name: new RegExp(title) }).filter({ visible: true }).first();
  await expectHydrated(row);
  await row.click();
  await expect(card(page, title)).toBeVisible();
}

// The dev server compiles each page on first open.
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });

test("a hearing's prep brief is written from its card, with each line linked, and goes on in the chat", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/calendar/prep") && asked.push(r.url())));
  await openCard(page, HEARING, day(0));
  expect(asked).toEqual([]);
  await expectAccessible(page);
  await shot(page, "prep-1-card");

  await card(page, HEARING).getByRole("button", { name: "Prep brief" }).click();
  await expect(brief(page).getByRole("region", { name: "What's at stake" })).toContainText("Bellhaven asks for the second and third shipments, or a refund of its deposit.");
  await expect(brief(page).getByRole("region", { name: "Still open" })).toContainText("Dana Okafor is responsible for the expert disclosure");
  await expect(brief(page).getByRole("region", { name: "Have with you" }).getByRole("link", { name: /^Open Research memo: notice and cure, / })).toHaveAttribute("href", /^\/docs\//);
  await expect(brief(page).getByRole("region", { name: "Last contact with the client" })).toBeVisible();
  await expect(brief(page)).toContainText("Only you can see this, and it isn't saved.");
  await expect(card(page, HEARING)).toBeHidden();
  expect(asked).toHaveLength(1);
  await expectAccessible(page);
  await shot(page, "prep-2-brief");

  // Closed and opened again, it's as it was.
  await page.keyboard.press("Escape");
  await expect(brief(page)).toBeHidden();
  await page.getByRole("button", { name: new RegExp(HEARING) }).filter({ visible: true }).first().click();
  await card(page, HEARING).getByRole("button", { name: "Prep brief" }).click();
  await expect(brief(page)).toContainText("The research memo on notice and cure.");
  expect(asked).toHaveLength(1);

  await brief(page).getByRole("button", { name: "Ask in chat" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("Bellhaven contract dispute").filter({ visible: true }).first()).toBeVisible();
});

test("a hearing that's over has no prep brief, and says what its notes are for", async ({ page }) => {
  await openCard(page, "Preliminary conference", day(-14));
  const over = card(page, "Preliminary conference");
  await expect(over).toContainText("A recap, and what it left to do, can be drafted from its notes.");
  await expect(over.getByRole("button", { name: "Meeting notes" })).toBeVisible();
  await expect(over.getByRole("button", { name: "Prep brief" })).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "prep-3-over");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true });

  test("the card and the brief fit", async ({ page }) => {
    await openCard(page, HEARING, day(0));
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await expect(card(page, HEARING).getByRole("button", { name: "Prep brief" })).toBeInViewport();
    await shot(page, "prep-4-phone-card");
    await card(page, HEARING).getByRole("button", { name: "Prep brief" }).click();
    await expect(brief(page)).toContainText("What's at stake");
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await shot(page, "prep-5-phone-brief");
  });
});
