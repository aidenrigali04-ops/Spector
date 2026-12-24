import { expect, test } from "@playwright/test";
import { expectAccessible } from "./docs-support";

for (const [path, title, other] of [
  ["/terms", "Terms of service", "Privacy policy"],
  ["/privacy", "Privacy policy", "Terms of service"],
] as const) {
  test(`${path} is reached from the footer, says it isn't in effect yet and reads well on a phone`, async ({ page }) => {
    await page.goto("/claim");
    await page.getByRole("contentinfo").getByRole("link", { name: path === "/terms" ? "Terms" : "Privacy", exact: true }).click();
    await expect(page).toHaveURL(path);
    const main = page.getByRole("main").filter({ has: page.getByRole("heading", { level: 1, name: title }) });
    await expect(main.getByText("Not in effect yet.")).toBeVisible();
    await expect(page.locator('meta[name="robots"]').last()).toHaveAttribute("content", /noindex/);
    await expect(main.getByRole("link", { name: other })).toBeVisible();
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });
}
