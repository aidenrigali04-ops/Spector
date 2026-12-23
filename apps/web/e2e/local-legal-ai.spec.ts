import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./docs-support";

const PAGES = [
  ["/features/ai-contract-review", "SoftwareApplication"],
  ["/features/ai-contract-drafting", "SoftwareApplication"],
  ["/features/ai-legal-assistant", "SoftwareApplication"],
  ["/features/ai-legal-document-review", "SoftwareApplication"],
  ["/ai-for-lawyers", "SoftwareApplication"],
  ["/ai-for-law-firms", "SoftwareApplication"],
  ["/tools/billable-hours-calculator", "WebApplication"],
] as const;

for (const [path, type] of PAGES)
  test(`${path} is whole for a reader, a search engine and a phone`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expectAccessible(page);

    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
    expect(data["@graph"].map((n: { "@type": string }) => n["@type"])).toEqual(expect.arrayContaining([type, "FAQPage", "BreadcrumbList"]));
    const share = await page.locator('meta[property="og:image"]').first().getAttribute("content");
    expect((await page.request.get(new URL(share!).pathname)).status()).toBe(200);
    await expect(page.locator('link[rel="canonical"]').first()).toHaveAttribute("href", new RegExp(`${path}$`));

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });

const panel = (page: Page) => page.getByRole("tabpanel").first();

test("a visitor reads another contract, and a changed quote is caught", async ({ page }) => {
  await page.goto("/features/ai-contract-review");
  await page.getByRole("tab", { name: "NDA" }).click();
  await expect(panel(page)).toContainText("It protects only Quayside");

  const quote = page.getByRole("textbox", { name: "What the AI says the lease says" });
  await quote.fill("Landlord may end this lease after giving Tenant five days’ written notice.");
  await expect(page.getByText("Quote matches").last()).toBeVisible();
  await quote.fill("Landlord may end this lease after giving Tenant sixty days’ written notice.");
  await expect(page.getByText("Not from the record", { exact: true })).toBeVisible();
});

test("a letter fills in for whichever client is picked", async ({ page }) => {
  await page.goto("/features/ai-contract-drafting");
  const letter = page.getByRole("region", { name: "The engagement letter" });
  await expect(letter).not.toContainText("Noor Hassan");
  await page.getByText("Noor Hassan", { exact: true }).first().click();
  await expect(letter).toContainText("Noor Hassan");
});

test("a question about the law shows the case it came from", async ({ page }) => {
  await page.goto("/features/ai-legal-assistant");
  await page.getByRole("tab", { name: "About the law" }).click();
  await expect(panel(page)).toContainText("Tellabs");
});

test("the made-up case can be found, and shows as not found", async ({ page }) => {
  await page.goto("/ai-for-lawyers");
  await page.getByRole("button", { name: "This one’s made up: Varghese v. China Southern Airlines Co., Ltd." }).click();
  await expect(page.getByText("You found it. It looks as real as the other two.")).toBeVisible();
  await expect(page.getByText("Not found", { exact: true }).first()).toBeVisible();
});

test("someone outside the wall gets no hint of the matter, and the policy copies with the firm's name", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/ai-for-law-firms");
  await page.getByText("Theo Brandt asks").click();
  await expect(page.getByText("I don’t have anything about an offer from Harbor Point.", { exact: false })).toBeVisible();

  await page.getByRole("textbox", { name: "Your firm" }).fill("Hale Law");
  await expect(page.getByRole("article", { name: "Your AI policy" })).toContainText("Hale Law");
  await page.getByRole("button", { name: "Copy the policy" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Hale Law");
});

test("the calculator works out the day, and its link opens on the same numbers", async ({ page }) => {
  await page.goto("/tools/billable-hours-calculator");
  const home = page.locator(".stage-panel").getByText(/^\d{1,2}:\d\d PM$/);
  await expect(home).toHaveText("6:45 PM");
  const target = page.getByRole("textbox", { name: "Your target for the year" });
  // What's typed before the page is awake is lost, so type until it's heard.
  await expect(async () => {
    await target.fill("2300");
    await expect(home).toHaveText("9:35 PM", { timeout: 500 });
  }).toPass();
  await expect(page).toHaveURL(/target=2300/);
  await page.reload();
  await expect(target).toHaveValue("2,300");
  await expect(home).toHaveText("9:35 PM");
});
