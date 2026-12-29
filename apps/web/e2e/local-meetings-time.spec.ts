import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";

/*
 * One's own time on a meeting, on local mode's seeded firm. Dana starts a phone call from Quick note and files it under
 * the Bellhaven contract dispute: until then there's no matter for the time. The dialog starts from the call's length
 * and how it happened. What she logs is on her Time page under that day, and the dialog says so the next time.
 */

const MATTER = "Bellhaven contract dispute";

test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 900 } });
test.setTimeout(180_000);

test("a meeting's time goes on its matter, and shows on the Time page", async ({ page }) => {
  const did = `Phone call with opposing counsel ${Date.now().toString(36)}`;
  await page.goto("/meetings");
  const more = page.getByRole("button", { name: "More ways to start" });
  await expectHydrated(more);
  await more.click();
  await page.getByRole("menuitem", { name: "Phone call" }).click();
  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/);
  const panel = page.getByRole("complementary", { name: "File and share" });
  const log = panel.getByRole("button", { name: /^Log your time/ });
  await expect(log).toBeDisabled();
  await panel.getByRole("button", { name: "File it" }).click();
  await panel.getByRole("combobox", { name: "Matter" }).fill("Bellhaven contract");
  await panel.getByRole("option", { name: new RegExp(MATTER) }).click();
  await panel.getByRole("button", { name: "File", exact: true }).click();

  await log.click();
  const dialog = page.getByRole("dialog", { name: "Log your time" });
  await expect(dialog).toContainText(MATTER);
  await expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("0.5");
  await expect(dialog.getByRole("textbox", { name: "What you did" })).toHaveValue("Phone call");
  await dialog.getByRole("textbox", { name: "Hours" }).fill("45m");
  await dialog.getByRole("textbox", { name: "What you did" }).fill(did);
  await expectAccessible(page);
  await shot(page, "meetings-log-time");
  await dialog.getByRole("button", { name: "Log time" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^Logged 0\.75 h on .*Bellhaven contract dispute/)).toBeVisible();

  // The next time, on a phone: it says there's time there, and that opens the week it's in.
  await page.setViewportSize({ width: 390, height: 844 });
  await log.click();
  await expect(dialog).toContainText(/You have [\d.]+ h on this matter that day already\./);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectAccessible(page);
  await shot(page, "meetings-log-time-again-phone");
  await dialog.getByRole("link", { name: "See your time" }).click();
  await expect(page).toHaveURL(/\/invoices\/time\?week=/, { timeout: 60_000 });
  const entry = page.getByRole("button", { name: new RegExp(did) });
  await expect(entry).toBeVisible({ timeout: 60_000 });
  await expect(entry).toContainText("0.75");
  await expect(entry).toContainText(MATTER);
});
