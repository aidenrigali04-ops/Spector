import { expect, test } from "@playwright/test";
import { log, MESSAGES_AUTH } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

test("the 10,000-message channel opens at its newest messages quickly, and scrolls back without jumping", async ({ page, request }) => {
  const r = await request.post("/api/messages/e2e", { data: { op: "long-channel" } });
  expect(r.ok()).toBe(true);
  const { channel } = ((await r.json()) as { result: { channel: string } }).result;
  // Once to compile and warm, then measured.
  await page.goto(`/messages/${channel}`);
  await expect(log(page).getByText("Docket note 10000", { exact: true })).toBeVisible({ timeout: 120_000 });
  await page.goto("/messages", { waitUntil: "commit" });
  await expect(page.getByRole("log")).toBeVisible();
  const started = Date.now();
  await page.goto(`/messages/${channel}`);
  await expect(log(page).getByText("Docket note 10000", { exact: true })).toBeVisible();
  const ms = Date.now() - started;
  // The plan's target is 300 ms. A production build on a quiet laptop measured 230 to 630 ms (2026-12-24), so the
  // gate is 900 ms there; the dev server adds about half a second of its own to every page, and a busy machine or CI
  // gets three times either. The database's share is a few milliseconds once its row estimates are fresh.
  const quiet = process.env.SPECTOR_E2E_BUILD === "production" ? 900 : 1_500;
  expect(ms).toBeLessThan(process.env.CI || process.env.SPECTOR_E2E_SLOW ? quiet * 3 : quiet);

  // Scrolling up to the oldest loaded message loads the page before it, and that message stays where it was.
  const oldest = log(page).getByText("Docket note 9951", { exact: true });
  await oldest.scrollIntoViewIfNeeded();
  const before = (await oldest.boundingBox())!.y;
  await expect(log(page).getByText("Docket note 9950", { exact: true })).toBeAttached({ timeout: 10_000 });
  expect(Math.abs((await oldest.boundingBox())!.y - before)).toBeLessThan(4);
});
