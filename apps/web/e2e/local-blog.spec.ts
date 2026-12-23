import { expect, test } from "@playwright/test";
import { expectAccessible } from "./docs-support";

const TEMPLATE = "/templates/construction-contract";

test("a visitor finds the blog in the footer, narrows it and opens an article", async ({ page }) => {
  await page.goto("/claim");
  await page.getByRole("contentinfo").getByRole("link", { name: "Blog", exact: true }).click();
  await expect(page).toHaveURL("/blog");
  const main = page.getByRole("main").filter({ has: page.getByRole("heading", { level: 1, name: /Written for lawyers/ }) });
  await expectAccessible(page);

  // Cards narrow to what was typed, and every one left has the word in it.
  const cards = main.getByRole("listitem").filter({ has: page.getByRole("heading") });
  const all = await cards.count();
  await main.getByRole("searchbox", { name: "Search the library" }).fill("harvey");
  await expect(main.getByRole("status")).toHaveText(/^\d articles?$/);
  await expect(cards.filter({ hasNotText: /harvey/i })).toHaveCount(0);
  await main.getByRole("searchbox").fill("zebra");
  await expect(main.getByText("Nothing here matches that.")).toBeVisible();
  await main.getByRole("searchbox").fill("");
  await main.getByRole("combobox", { name: "Subject" }).selectOption("Fees and billing");
  await expect.poll(() => cards.count()).toBeLessThan(all);

  await main.getByRole("link", { name: /Law Firm Billing Software/ }).click();
  await expect(page).toHaveURL("/blog/law-firm-billing-software");
  await expect(page.getByRole("heading", { level: 1, name: /Law Firm Billing Software/ })).toBeVisible();
});

for (const path of [TEMPLATE, "/compare/harvey-ai-pricing", "/clauses/severability", "/blog/chatgpt-for-lawyers"])
  test(`${path} is whole for a reader, a search engine and a phone`, async ({ page }) => {
    await page.goto(path);
    await expectAccessible(page);
    for (const href of await page.getByRole("navigation", { name: "In this article" }).getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href")!))) await expect(page.locator(href)).toHaveCount(1);

    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
    const types = data["@graph"].map((n: { "@type": string }) => n["@type"]);
    expect(types).toEqual(expect.arrayContaining([path.startsWith("/blog") ? "BlogPosting" : "Article", "FAQPage", "BreadcrumbList"]));
    const share = await page.locator('meta[property="og:image"]').first().getAttribute("content");
    expect((await page.request.get(new URL(share!).pathname)).status()).toBe(200);
    await expect(page.locator('link[rel="canonical"]').first()).toHaveAttribute("href", new RegExp(`${path}$`));

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });

test("a template downloads for Word and as a PDF, with no sign-up", async ({ page }) => {
  await page.goto(TEMPLATE);
  for (const [name, type] of [["Download for Word", "wordprocessingml"], ["Download PDF", "pdf"]] as const) {
    const href = await page.getByRole("link", { name }).first().getAttribute("href");
    const file = await page.request.get(href!);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toContain(type);
  }
});

test("a clause can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/clauses/severability");
  await page.getByRole("button", { name: "Copy: Balanced" }).click();
  await expect(page.getByRole("button", { name: "Copy: Balanced" })).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^If a court of competent jurisdiction/);
});

test("every hub opens, and an article that doesn't exist is not found", async ({ page }) => {
  for (const [path, heading] of [["/blog/templates", /Legal templates/], ["/clauses", /Contract clauses/], ["/compare", /Legal software/]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  await page.goto("/blog/no-such-article");
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await expect(page.getByRole("navigation", { name: "In this article" })).toHaveCount(0);
});
