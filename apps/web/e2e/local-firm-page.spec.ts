import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * A firm's public page (S11), on the local-mode server with its invented people: a visitor sees who does what and goes
 * on to ask one of them; the firm's owner changes it, takes it down and publishes it again, and reads the notes on
 * their states' advertising rules (S7).
 */
test.describe.configure({ mode: "serial" });

const signInAs = async (page: Page, first: string) => {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: `Sign in as ${first}` }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });
};

test("a visitor finds who does what at a firm, and asks them", async ({ page }) => {
  await page.goto("/firms/lee-moran-llp");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Lee & Moran LLP" })).toBeVisible({ timeout: 60_000 });
  await expect(main.getByRole("link", { name: "(973) 555-0142" })).toHaveAttribute("href", "tel:9735550142");
  await expect(main.getByRole("heading", { level: 3 })).toHaveCount(3);
  const family = main.getByRole("button", { name: "Family law" });
  await expectHydrated(family);
  await family.click();
  await expect(main.getByRole("heading", { level: 3 })).toHaveText(["Grace Okafor"]);
  await expectAccessible(page);
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
  expect(data).toMatchObject({ "@type": "LegalService", name: "Lee & Moran LLP", foundingDate: "2009" });
  expect(data.employee).toHaveLength(3);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await expectAccessible(page);
  await main.getByRole("link", { name: "Request a consultation with Grace Okafor" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Grace Okafor" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Everyone at Lee & Moran LLP" })).toHaveAttribute("href", "/firms/lee-moran-llp");
});

test("the owner changes the page, takes it down and puts it back", async ({ page, browser }) => {
  const visitor = await (await browser.newContext()).newPage();
  await signInAs(page, "Hana");
  await page.goto("/settings/firm/page");
  const headline = page.getByLabel("In one line, what the firm does");
  await expectHydrated(headline);
  await expect(page.getByRole("heading", { name: "Your page is public" })).toBeVisible();
  await page.getByLabel("Website").fill("not a site");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Enter a web address, such as hale-ortiz.com")).toBeVisible();
  await expect(page.getByLabel("Website")).toBeFocused();
  await page.getByLabel("Website").fill("lee-moran.example");
  await headline.fill("Wills, shops and families in Newark");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Page saved")).toBeVisible();
  await expectAccessible(page);
  await visitor.goto("/firms/lee-moran-llp");
  await expect(visitor.getByText("Wills, shops and families in Newark")).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: "Take down" }).click();
  await expect(page.getByRole("heading", { name: "Not public yet" })).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByRole("heading", { level: 1, name: "Lee & Moran LLP" })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("heading", { name: "Your page is public" })).toBeVisible();
  await visitor.goto("/firms/lee-moran-llp");
  await expect(visitor.getByRole("heading", { level: 1, name: "Lee & Moran LLP" })).toBeVisible();
  await visitor.context().close();
});

test("notes on the advertising rules come up under the firm's words, lead to them, and hold nothing back", async ({ page, browser }) => {
  await signInAs(page, "Hana");
  await page.goto("/settings/firm/page");
  const [headline, about] = [page.getByLabel("In one line, what the firm does"), page.getByLabel("About the firm")];
  await expectHydrated(headline);
  const note = page.getByText("This compares you with other lawyers. Keep it only if you can prove it.");
  const above = page.getByText(/above about your state’s advertising rules/);
  await expect(above).toHaveCount(0);
  await headline.fill("The best family lawyers in Newark");
  await expect(note).toBeVisible();
  await expect(above).toHaveText(/^There’s a note above/);
  const before = await about.inputValue();
  await about.fill(`${before} No fee unless we win. In 2024 we won a $310,000 verdict.`);
  await expect(page.getByText("Say who pays the costs if the case is lost, beside this.")).toBeVisible();
  await expect(above).toHaveText(/^There are 2 notes above/);
  await expectAccessible(page);
  await above.getByRole("button", { name: "Show me" }).click();
  await expect(headline).toBeFocused();
  // Words that settle it take the note away; the other one is the firm's to keep.
  await headline.fill("Family law in Newark since 2009");
  await expect(note).toHaveCount(0);
  await above.getByRole("button", { name: "Show me" }).click();
  await expect(about).toBeFocused();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Page saved")).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/firms/lee-moran-llp");
  await expect(visitor.getByText("Family law in Newark since 2009")).toBeVisible({ timeout: 60_000 });
  await expect(visitor.getByText("Lee & Moran LLP wrote this page and is responsible for what it says.")).toBeVisible();
  await expect(visitor.getByText(/^Past results do not guarantee/)).toBeVisible();
  await expectAccessible(visitor);
  await visitor.context().close();

  await about.fill(before);
  await expect(above).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Page saved").first()).toBeVisible();
});

test("someone who isn't an owner or admin can read it and not change it", async ({ page }) => {
  await signInAs(page, "Grace");
  await page.goto("/settings/firm/page");
  await expect(page.getByRole("heading", { name: "The firm has published its page" })).toBeVisible();
  await expect(page.getByLabel("In one line, what the firm does")).toHaveCount(0);
});
