import { expect, test } from "@playwright/test";
import { expectAccessible } from "./docs-support";

const POST = "/blog/check-ai-citations-before-filing";

test("a visitor finds the blog in the footer and opens the newest post", async ({ page }) => {
  await page.goto("/claim");
  await page.getByRole("contentinfo").getByRole("link", { name: "Blog", exact: true }).click();
  await expect(page).toHaveURL("/blog");
  const main = page.getByRole("main").filter({ has: page.getByRole("heading", { level: 1, name: /Written for lawyers/ }) });
  await expectAccessible(page);
  await main.getByRole("link", { name: "Read the article" }).click();
  await expect(page).toHaveURL(POST);
  await expect(page.getByRole("heading", { level: 1, name: "The case that wasn’t there" })).toBeVisible();
});

test("a post shows its sources, opens its volumes and fits a phone", async ({ page }) => {
  await page.goto(POST);
  await expectAccessible(page);
  await page.getByRole("button", { name: "516 F.3d" }).click();
  await expect(page.getByText("Miccosukee Tribe v. United States")).toBeVisible();
  await expect(page.getByRole("button", { name: "516 F.3d" })).toHaveAttribute("aria-pressed", "true");

  // Every number in the text leads to a source, and every source is used.
  const refs = await page.locator('a[href^="#source-"]').evaluateAll((all) => all.map((a) => a.getAttribute("href")!.slice(1)));
  const sources = await page.locator('[id^="source-"]').evaluateAll((all) => all.map((s) => s.id));
  expect(refs).toEqual(sources);
  // So does every entry in the list of parts.
  for (const href of await page.getByRole("navigation", { name: "In this article" }).getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))) await expect(page.locator(href)).toHaveCount(1);

  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
  expect(data["@graph"][0]["@type"]).toBe("BlogPosting");
  const share = await page.locator('meta[property="og:image"]').first().getAttribute("content");
  expect((await page.request.get(new URL(share!).pathname)).status()).toBe(200);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await expectAccessible(page);
});

test("a post that doesn't exist is not found", async ({ page }) => {
  await page.goto("/blog/no-such-post");
  await expect(page.getByRole("heading", { level: 1, name: "The case that wasn’t there" })).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
});
