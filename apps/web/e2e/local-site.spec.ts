import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public site (S1): `/` is the landing page, and someone signed in is sent on to `/dashboard`. "Talk to us"
 * saves a request that Spector's staff page lists. /claim starts sign-up in claim mode. Search engines are kept out
 * until there's a real domain.
 */

test.describe.configure({ mode: "serial" });

test("a visitor at / gets the landing page, closed to search engines", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The AI workspace for lawyers");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https?:\/\/[^/]+\/?$/);
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Start free" })).toHaveAttribute("href", "/sign-up");
  await expect(header.getByRole("link", { name: "Lawyer profiles" })).toHaveAttribute("href", "/claim");
  await expect(header.getByRole("link", { name: "Find a lawyer" })).toHaveAttribute("href", "/lawyers");
  // The menus open below the bar, and Escape closes them again.
  await header.getByRole("button", { name: "Who it’s for" }).click();
  const solo = header.getByRole("link", { name: /^Solo lawyers/ });
  await expect(solo).toHaveAttribute("href", "/for/solo-lawyers");
  await page.keyboard.press("Escape");
  await expect(solo).toBeHidden();
  await expect(header.getByRole("button", { name: "Who it’s for" })).toBeFocused();
  // The demo plays in the hero.
  await expect(page.getByRole("region", { name: "Interactive Spector demo" })).toBeVisible();
  await expectAccessible(page);
  // Product lists the products by their logos, and stays accessible while open.
  await header.getByRole("button", { name: "Product" }).click();
  await expect(header.getByRole("link", { name: /^Verify/ })).toHaveAttribute("href", "/product/verify");
  await expectAccessible(page);
  await context.close();
});

test("the bar says where you are, and people looking for a lawyer get their own", async ({ page }) => {
  await page.goto("/product/verify");
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: "Product" }).click();
  await expect(header.getByRole("link", { name: /^Verify/ })).toHaveAttribute("aria-current", "page");
  // Each place in the bar is linked once.
  const links = await header.getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href")));
  expect(new Set(links).size).toBe(links.length);

  await page.goto("/lawyers");
  await expect(header.getByRole("link", { name: "Find a lawyer" })).toHaveAttribute("aria-current", "page");
  await expect(header.getByRole("button", { name: "Product" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "I’m a lawyer" })).toHaveAttribute("href", "/");
  await page.setViewportSize({ width: 390, height: 844 });
  await header.getByRole("button", { name: "Open menu" }).click();
  await expect(header.getByRole("link", { name: "I’m a lawyer" })).toBeVisible();
  await expectAccessible(page);
});

test("the robots file keeps every crawler out", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Disallow: \/\s*$/m);
  expect(robots).not.toMatch(/Allow:/);
});

test("Talk to us saves a request for Spector's staff", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/#plans");
  const talk = page.getByRole("button", { name: "Talk to us" }).first();
  await expectHydrated(talk);
  await talk.click();
  const dialog = page.getByRole("dialog", { name: "Talk to us about the Firm plan" });
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByText("Enter your name.")).toBeVisible();
  const email = `robin.${Date.now()}@valelaw.example`;
  await dialog.getByLabel("Your name").fill("Robin Vale");
  await dialog.getByLabel("Work email").fill(email);
  await dialog.getByLabel(/^Firm/).fill("Vale Law");
  await dialog.getByLabel("People").selectOption("2-5");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("dialog", { name: "Thanks, we'll be in touch" })).toBeVisible();

  // Outside a production deployment the staff page is open; in production only SPECTOR_STAFF_EMAILS may see it.
  await page.goto("/internal/inquiries");
  const row = page.getByRole("row", { name: new RegExp(email.replace(/\./g, "\\.")) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Firm");
  await expect(row).toContainText("Vale Law");
  await context.close();
});

test("a question typed on the landing page waits for sign-up, outside the URL", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  const box = page.getByRole("textbox", { name: "Your question" });
  await expectHydrated(box);
  await box.fill("Summarize this lease and flag the risks");
  await box.press("Enter");
  // The first visit to /sign-up may compile it on the dev server.
  await expect(page).toHaveURL(/\/sign-up$/, { timeout: 120_000 });
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-question"))).toBe("Summarize this lease and flag the risks");
  await context.close();
});

test("/claim pitches the profile and starts sign-up in claim mode", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/claim");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Claim your free lawyer profile");
  await expect(page.getByRole("main").getByRole("link", { name: "Claim your profile" }).first()).toHaveAttribute("href", "/sign-up?intent=claim");
  await expectAccessible(page);
  await context.close();
});

test("/claim/interns pitches the same page to law students", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/claim/interns");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Claim your free intern profile");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/claim\/interns$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Claim your profile" }).first()).toHaveAttribute("href", "/sign-up?intent=intern");
  await expectAccessible(page);
  // Each page points at the other, for someone on the wrong one.
  await main.getByRole("link", { name: "Claim a lawyer profile" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Claim your free lawyer profile");
  await expect(page.getByRole("main").getByRole("link", { name: "Claim an intern profile" })).toHaveAttribute("href", "/claim/interns");
  await context.close();
});

test("someone signed in who opens / goes to their workspace", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/");
  await page.waitForURL((u) => u.pathname === "/dashboard");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Spector home" })).toHaveAttribute("href", "/dashboard");
  await context.close();
});

test("an old link to a matter's chat opens it in the workspace", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/?matter=00000000-0000-4000-8000-000000000000");
  await page.waitForURL((u) => u.pathname === "/dashboard" && u.searchParams.has("matter"));
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await context.close();
});
