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
  await expect(header.getByRole("link", { name: "Start free trial" })).toHaveAttribute("href", "/sign-up");
  await expect(header.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/pricing");
  // The menus open below the bar, and Escape closes them again.
  const useCases = header.getByRole("button", { name: "Use cases" });
  await expectHydrated(useCases);
  await useCases.click();
  const solo = header.getByRole("link", { name: "Solo lawyers" });
  await expect(solo).toHaveAttribute("href", "/for/solo-lawyers");
  await page.keyboard.press("Escape");
  await expect(solo).toBeHidden();
  await expect(useCases).toBeFocused();
  // The demo plays in the hero.
  await expect(page.getByRole("region", { name: "Interactive Spector demo" })).toBeVisible();
  // It plays by itself and each scene fades in, so it's held still while contrast is read.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expectAccessible(page);
  // Solution lists the products by their logos, and stays accessible while open.
  await header.getByRole("button", { name: "Solution" }).click();
  await expect(header.getByRole("link", { name: /^Verify/ })).toHaveAttribute("href", "/product/verify");
  await expect(header.getByRole("link", { name: /^Meetings/ })).toHaveAttribute("href", "/product/meetings");
  await expect(header.getByRole("link", { name: /^Messages/ })).toHaveAttribute("href", "/product/messages");
  await expectAccessible(page);
  await context.close();
});

test("Directory finds people and starts a profile in one click, on a computer and a phone", async ({ page }) => {
  await page.goto("/lawyers");
  const header = page.getByRole("banner");
  const directory = header.getByRole("button", { name: "Directory" });
  await expectHydrated(directory);
  await directory.click();
  const places = [
    ["Find a lawyer", "/lawyers"],
    ["Create free profile", "/sign-up?intent=claim"],
    ["Find an intern", "/interns"],
    ["Create intern profile", "/sign-up?intent=intern"],
  ] as const;
  for (const [name, href] of places) await expect(header.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  // Everything in the panel stays inside it: the sample profile once ran past its card.
  const spill = await header.locator("#site-menu-directory").evaluate((panel) => {
    const edge = panel.firstElementChild!.getBoundingClientRect();
    return [...panel.querySelectorAll("*")].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.right > edge.right + 1 || box.bottom > edge.bottom + 1 || (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === "visible" && el.clientWidth > 0);
    }).length;
  });
  expect(spill).toBe(0);
  await expectAccessible(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await header.getByRole("button", { name: "Open menu" }).click();
  await header.locator("#site-sheet summary", { hasText: "Directory" }).click();
  await expect(header.getByRole("link", { name: "Create free profile" })).toBeVisible();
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
  await dialog.getByLabel(/^Firm/).fill("Vale Law");
  await dialog.getByLabel("People").selectOption("2-5");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByText("Enter your name.")).toBeHidden();
  await expect(dialog.getByText("Enter an email address we can reply to.")).toBeVisible();
  // A mistake costs only the mistake: everything else typed is still there.
  await expect(dialog.getByLabel("Your name")).toHaveValue("Robin Vale");
  await expect(dialog.getByLabel(/^Firm/)).toHaveValue("Vale Law");
  await expect(dialog.getByLabel("People")).toHaveValue("2-5");
  await dialog.getByLabel("Work email").fill(email);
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
  await expect(page.getByRole("main").getByRole("link", { name: "Create free profile" }).first()).toHaveAttribute("href", "/sign-up?intent=claim");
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
  await expect(main.getByRole("link", { name: "Create intern profile" }).first()).toHaveAttribute("href", "/sign-up?intent=intern");
  await expectAccessible(page);
  // Each page points at the other, for someone on the wrong one.
  await main.getByRole("link", { name: "See lawyer profiles" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Claim your free lawyer profile");
  await expect(page.getByRole("main").getByRole("link", { name: "See intern profiles" })).toHaveAttribute("href", "/claim/interns");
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

test("everything on Home can be reached on a small screen", async ({ browser }) => {
  // About what a phone has left with its keyboard up.
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, viewport: { width: 390, height: 480 } });
  const page = await context.newPage();
  await page.goto("/dashboard");
  const home = page.getByRole("main");
  await expect(home.getByRole("combobox", { name: "Message Spector" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  // The frame around it never scrolls, so Home does: what comes last once sat under the window with no way down to it.
  // By the wheel, as a person does it: a script can move a box that a person can't.
  await page.mouse.move(195, 240);
  await page.mouse.wheel(0, 4_000);
  await expect(home.locator("a, button").filter({ visible: true }).last()).toBeInViewport({ ratio: 0.95 });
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
