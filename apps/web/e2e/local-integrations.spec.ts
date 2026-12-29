import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible } from "./docs-support";

/*
 * The Integrations screen (docs/phases/integrations.md) on local mode's seeded firm, with no tool turned on, as on the
 * live site: HubSpot's page says it's coming, can't be connected and asks WorkOS nothing. On a phone too.
 */

const button = (page: Page) => page.getByRole("button", { name: /^Integrations:/ });
const screen = (page: Page) => page.getByRole("dialog");

/** HubSpot's page as it is while the tool is off. */
async function expectComingSoon(page: Page) {
  const dialog = screen(page);
  await expect(dialog.getByRole("heading", { level: 2, name: "HubSpot" })).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText("Connecting HubSpot is coming soon. Nothing is shared until you connect it yourself.");
  await expect(dialog.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
}

for (const [size, viewport] of [
  ["a computer", { width: 1280, height: 860 }],
  ["a phone", { width: 390, height: 844 }],
] as const) {
  test(`HubSpot says it's coming, on ${size}`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: AUTH_STATE.dana, reducedMotion: "reduce", viewport });
    const page = await context.newPage();
    await page.goto("/dashboard");
    await expect(page.locator("[data-composer-dock] .ProseMirror")).toBeVisible({ timeout: 45_000 });

    // The screen asks the server which tools are on as it opens; what it says must still hold after the answer.
    const answered = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/dashboard");
    await button(page).click();
    await screen(page).locator('[data-tool="hubspot"]').click();
    expect((await answered).ok()).toBe(true);
    await expectComingSoon(page);
    await expectAccessible(page);
    expect(await screen(page).evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Back returns to its card, by the keyboard too.
    await screen(page).getByRole("button", { name: "All integrations" }).press("Enter");
    await expect(screen(page).locator('[data-tool="hubspot"]')).toBeFocused();
    await context.close();
  });
}

test("a return from a tool that's off saves nothing, and the address is cleaned", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, reducedMotion: "reduce", viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  // Nobody started this one: it goes Home and opens the list of tools, with none connected.
  await page.goto("/api/integrations/callback?connect_code=made-up&state=made-up");
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 45_000 });
  await expect(screen(page).getByRole("heading", { level: 2, name: "Integrations" })).toBeVisible();
  await expect(screen(page)).toContainText("nothing was connected");
  await page.goto("/dashboard?integration=hubspot&result=connected");
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 45_000 });
  await expectComingSoon(page);
  await context.close();
});
