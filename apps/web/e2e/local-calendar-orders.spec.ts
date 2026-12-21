import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectHydrated } from "./docs-support";

/*
 * Calendar (M2), Slice 7b: an amended scheduling order. Priya, a paralegal, prepares one on the Bellhaven dispute: it
 * moves Dana's summary judgment hearing and adds a deadline, and nothing moves until Dana, who may change every event
 * in it, approves it. Then the hearing is on its new day.
 */

const DISPUTE = "5eed0000-0000-4000-8000-00000000a771";
const A11Y = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("Priya prepares an amended order, Dana approves it, and the hearing moves", async ({ browser }) => {
  const moved = inDays(60);
  const added = inDays(75);

  const priya = await browser.newContext({ storageState: AUTH_STATE.priya, viewport: { width: 1280, height: 900 } });
  const page = await priya.newPage();
  await page.goto(`/calendar/orders/new?matter=${DISPUTE}`);
  await expectHydrated(page.getByRole("button", { name: "Add a deadline" }));
  await page.getByLabel("Order", { exact: true }).fill("Amended scheduling order");
  await page.getByLabel("Amends").fill("Preliminary conference order");
  await page.getByLabel("New date for Hearing: summary judgment").fill(moved);
  await page.getByRole("button", { name: "Add a deadline" }).click();
  await page.getByLabel("Deadline 1", { exact: true }).fill("Expert rebuttal due");
  await page.getByLabel("Due", { exact: true }).fill(added);
  {
    const { violations } = await new AxeBuilder({ page }).withTags(A11Y).analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 200)}`))).toEqual([]);
  }
  await page.getByRole("button", { name: "Prepare 2 changes" }).click();
  await expect(page.getByText("Order prepared: 2 changes waiting for approval")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/calendar/orders\\?matter=${DISPUTE}$`));
  const waiting = page.locator("article[data-state='pending']");
  await expect(waiting).toContainText("Amended scheduling order");
  await expect(waiting.locator("tbody tr").first()).toContainText("You can't change this");
  await expect(waiting).toContainText("Someone who may change every event in it approves it.");
  await expect(waiting.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await priya.close();

  const dana = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
  const desk = await dana.newPage();
  await desk.goto(`/calendar/orders?matter=${DISPUTE}`);
  const order = desk.locator("article[data-state='pending']");
  await expectHydrated(order.getByRole("button", { name: "Approve 2 changes" }));
  {
    const { violations } = await new AxeBuilder({ page: desk }).withTags(A11Y).analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 200)}`))).toEqual([]);
  }
  await order.getByRole("button", { name: "Approve 2 changes" }).click();
  await expect(desk.getByText("Order approved: 2 changes on the calendar")).toBeVisible();
  await expect(desk.locator("article[data-state='applied']")).toContainText("Approved by Dana Okafor");

  // On the calendar: the hearing on its new day, and the new deadline.
  await desk.goto(`/calendar?view=schedule&date=${moved}`);
  await expectHydrated(desk.getByRole("button", { name: "Today" }));
  await expect(desk.getByText("Hearing: summary judgment").first()).toBeVisible();
  await desk.goto(`/calendar?view=schedule&date=${added}`);
  await expect(desk.getByText("Expert rebuttal due").first()).toBeVisible();
  await dana.close();
});
