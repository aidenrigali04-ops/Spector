import { expect, test } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public site's standalone pages (S14 on): each opens for a visitor with its own title, address, share picture
 * and structured data, passes the accessibility check on a computer and a phone, and its hands-on part works without
 * an account.
 */
const PAGES = [
  { path: "/pricing", h1: "Everything in Spector is $195 a month. The first week is free.", faq: true },
  { path: "/contact", h1: "Write to us. A person writes back.", faq: false },
];

for (const { path, h1, faq } of PAGES) {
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
    expect(data["@graph"].some((x) => x["@type"] === "BreadcrumbList")).toBe(true);
    if (faq) {
      const questions = data["@graph"].find((x) => x["@type"] === "FAQPage")!.mainEntity!;
      // What search engines are told is what the page says.
      for (const q of questions) await expect(page.locator("#faq summary").filter({ hasText: q.name })).toHaveCount(1);
    }
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await context.close();
  });
}

test("Pricing: the visitor's own rate says when the month is paid for", async ({ page }) => {
  await page.goto("/pricing");
  const main = page.getByRole("main");
  const rate = main.getByRole("slider", { name: /Your hourly rate/ });
  await expectHydrated(rate);
  await expect(main.getByRole("heading", { name: "Paid for by 9:34 on the first morning." })).toBeVisible();
  // $195 at $100 an hour is 117 minutes.
  await rate.press("Home");
  await expect(main.getByRole("heading", { name: "Paid for by 10:57 on the first morning." })).toBeVisible();
  await expect(rate).toHaveAttribute("aria-valuetext", "$100 an hour: paid for in an hour and 57 minutes");
  // Everything links to the part's own page, and a firm can ask for its price without leaving.
  await expect(main.getByRole("link", { name: /^Agreements/ })).toHaveAttribute("href", "/product/agreements");
  await main.getByRole("button", { name: "Talk to us" }).first().click();
  await expect(page.getByRole("dialog", { name: "Talk to us about the Firm plan" })).toBeVisible();
});

test("Contact: a letter says what's missing, then reaches Spector's staff", async ({ page }) => {
  await page.goto("/contact?about=problem");
  const main = page.getByRole("main");
  const send = main.getByRole("button", { name: "Send letter" });
  await expectHydrated(send);
  // Whoever linked here chose the subject.
  await expect(main.getByLabel("What it’s about")).toHaveValue("problem");
  await send.click();
  const wrong = main.getByRole("alert");
  await expect(wrong).toHaveText("Fill in your name. Write a line or two, so we know how to help. Fill in your email, so we can write back.");
  await expect(main.getByLabel("Your name")).toBeFocused();
  await expectAccessible(page);
  const email = `lena.${Date.now()}@orchardlaw.example`;
  await main.getByLabel("Your name").fill("Lena Orchard");
  await main.getByLabel("Your message").fill("The export stops at 200 clients.");
  await main.getByLabel("Your email").fill("lena@orchardlaw");
  await expect(wrong).toHaveText("Check your email address.");
  await main.getByLabel("Your email").fill(email);
  await send.click();

  // The words change as soon as it's saved; the envelope follows and stays as the receipt.
  const title = page.getByRole("heading", { level: 1, name: "It’s on its way." });
  await expect(title).toBeFocused();
  await expect(main.getByText(`We’ll reply to ${email}`)).toBeVisible();
  await expect(main.getByText("About something that isn’t working")).toBeVisible();
  await expect(main.getByRole("form", { name: "Your letter to Spector" })).toHaveCount(0);
  await expectAccessible(page);
  await main.getByRole("button", { name: "Write another letter" }).click();
  await expect(main.getByLabel("Your name")).toHaveValue("Lena Orchard");
  await expect(main.getByLabel("Your message")).toHaveValue("");

  await page.goto("/internal/inquiries");
  const row = page.getByRole("row", { name: new RegExp(email.replace(/\./g, "\\.")) });
  await expect(row).toContainText("something that isn’t working");
  await expect(row).toContainText("The export stops at 200 clients.");
});
