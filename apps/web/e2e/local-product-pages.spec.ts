import { expect, test } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public product pages (S9): each opens for a visitor with its own title, address, share picture and structured
 * data, passes the accessibility check on a computer and a phone, and its hands-on parts work without an account.
 */
const PAGES = [
  { path: "/product/verify", h1: "Cite checking that reads the opinion" },
  { path: "/product/docs", h1: "The document editor built for law" },
  { path: "/product/agreements", h1: "Engagement letters, signed" },
  { path: "/product/clients", h1: "Client intake that checks conflicts first" },
];

for (const { path, h1 } of PAGES) {
  test(`${path} can be found, shared and read by everyone`, async ({ browser, request }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const image = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect((await request.get(new URL(image!).pathname)).ok()).toBe(true);
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!) as { "@graph": { "@type": string; mainEntity?: { name: string }[] }[] };
    const faq = data["@graph"].find((x) => x["@type"] === "FAQPage")!.mainEntity!;
    // What search engines are told is what the page says.
    for (const q of faq) await expect(page.locator("#faq summary").filter({ hasText: q.name })).toHaveCount(1);
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await context.close();
  });
}

test("Verify: the visitor corrects the quotation and reads each check", async ({ page }) => {
  await page.goto("/product/verify");
  const main = page.getByRole("main");
  const fix = main.getByRole("button", { name: "Use the opinion’s word" });
  await expectHydrated(fix);
  await fix.click();
  await expect(main.getByText("The quotation matches.")).toBeVisible();
  await main.getByRole("button", { name: "Pin cite" }).click();
  await expect(main.getByText("The passage is on page 52.")).toBeVisible();
});

test("Docs: edits settle, and moving a clause renumbers the rest", async ({ page }) => {
  await page.goto("/product/docs");
  const main = page.getByRole("main");
  const accept = main.getByRole("button", { name: "Accept Priya Shah’s edit" });
  await expectHydrated(accept);
  await accept.click();
  await expect(main.getByText("1 suggested edit", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Move Renewal up" }).click();
  await expect(main.getByText("Renewal is now section 3.")).toBeVisible();
  await main.getByRole("button", { name: "Delete Term" }).click();
  await expect(main.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Rent", exact: true }) })).toContainText("1.1");
  const version = main.getByRole("slider", { name: "Version" });
  await version.press("Home");
  await expect(version).toHaveAttribute("aria-valuetext", /First draft/);
});

test("Agreements: a changed fee no longer matches what was signed", async ({ page }) => {
  await page.goto("/product/agreements");
  const main = page.getByRole("main");
  const name = main.getByLabel("Your name");
  await expectHydrated(name);
  await name.fill("Robin Vale");
  await main.getByRole("button", { name: "Finish signing" }).click();
  await expect(main.getByText(/^Robin Vale, signed /)).toBeVisible();
  await expect(main.getByText("This is exactly what was signed.")).toBeVisible();
  await main.getByRole("button", { name: "Change the fee to $45,000" }).click();
  await expect(main.getByText("This isn’t what was signed.")).toBeVisible();
});

test("Clients: the conflict check finds a name without its accents, and the matter waits for both", async ({ page }) => {
  await page.goto("/product/clients");
  const main = page.getByRole("main");
  const field = main.getByLabel("A name to check");
  await expectHydrated(field);
  await field.fill("jose pena");
  await expect(main.getByText("José Peña")).toBeVisible();
  await field.fill("Someone Else");
  await expect(main.getByText(/^Nothing found/)).toBeVisible();
  const open = main.getByRole("button", { name: "Open the matter" });
  await main.getByRole("switch", { name: /Conflicts cleared/ }).click();
  await open.click();
  await expect(main.getByText("The engagement letter isn’t signed.")).toBeVisible();
  await main.getByRole("switch", { name: /Engagement letter signed/ }).click();
  await open.click();
  await expect(main.getByText(/^It’s open/)).toBeVisible();
});
