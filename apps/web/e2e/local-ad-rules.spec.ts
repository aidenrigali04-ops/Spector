import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * What the states' advertising rules ask of a lawyer's page (S7), on the local-mode server with its invented people:
 * notes under the words while they're typed, a look before publishing, what the page then says by itself, and every
 * version kept to print. Daniel Cho's page is live when this starts (seed-directory.ts).
 */

test.describe.configure({ mode: "serial" });

const signInAs = async (page: Page, first: string) => {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: `Sign in as ${first}` }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });
};

const openProfile = async (page: Page) => {
  await page.goto("/settings/profile");
  await expectHydrated(page.getByRole("button", { name: "Save profile" }));
};

const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
};

/** The part of the screen an element is in, and what's stuck to the bottom of it. */
const clearOf = (page: Page, bar: string) =>
  page.evaluate((selector) => {
    const field = document.activeElement!.getBoundingClientRect();
    return field.top >= 0 && field.bottom <= document.querySelector(selector)!.getBoundingClientRect().top;
  }, bar);

test("notes come up while a lawyer writes, and lead to what settles them", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await signInAs(page, "Daniel");
  await openProfile(page);
  const panel = page.locator("#profile-publish");
  // Nothing has changed since it went out, so there's nothing to publish.
  await expect(panel.getByText("Your page shows everything you've saved.")).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Publish/ })).toHaveCount(0);

  const about = page.getByRole("textbox", { name: "About" });
  await about.fill("I'm board certified in immigration law, and we're the best immigration firm in New Jersey.");
  await expect(page.getByText("Name who certified you. Nearly every state asks for it.")).toBeVisible();
  await expect(page.getByText("This compares you with other lawyers. Keep it only if you can prove it.")).toBeVisible();
  await expectAccessible(page);

  // Unnamed, it holds the page back, and the panel leads to where to name them.
  await save(page);
  await expect(panel.getByRole("heading", { name: "2 things to look at first" })).toBeVisible();
  await expect(panel.getByText("Your page can go out once it says who certified you.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Publish changes" })).toBeDisabled();
  await expectAccessible(page);
  await panel.getByRole("button", { name: /^Name them/ }).click();
  await expect(page.getByLabel("Certified in")).toBeFocused();
  await page.getByLabel("Certified in").fill("Immigration and nationality law");
  await page.getByLabel("Certified by").fill("Hudson Board of Trial Lawyers");
  await page.getByRole("textbox", { name: "Street address" }).fill("30 Montgomery Street, Suite 900");
  await page.getByRole("textbox", { name: "Phone" }).fill("(201) 555-0133");
  await save(page);

  // The rest is the lawyer's to keep, once they've read it. "Show me" goes to the words.
  await expect(panel.getByRole("heading", { name: "One thing to look at first" })).toBeVisible();
  const publish = panel.getByRole("button", { name: "Publish changes" });
  await expect(publish).toBeDisabled();
  await panel.getByRole("button", { name: /^Show me/ }).click();
  await expect(about).toBeFocused();
  await expect(about).toBeInViewport();
  await panel.getByRole("checkbox", { name: "I've read this, and what my page says is right." }).click();
  await publish.click();
  await expect(panel.getByText("Published.", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Publish/ })).toHaveCount(0);
  // Read and kept: it isn't asked again until the words change.
  await page.reload();
  await expect(panel.getByText("Your page shows everything you've saved.")).toBeVisible();
  await expect(panel.getByText(/to look at/)).toHaveCount(0);
  await context.close();
});

test("the page says who certified them, who answers for it and how to call", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto("/lawyers/daniel-cho");
  await expect(page.getByRole("heading", { level: 1, name: "Daniel Cho" })).toBeVisible();
  const certified = page.getByRole("region", { name: "Certifications" });
  await expect(certified.getByText("Immigration and nationality law")).toBeVisible();
  await expect(certified.getByText(/the Hudson Board of Trial Lawyers/)).toBeVisible();
  await expect(certified.getByText("As Daniel Cho entered it. Spector doesn’t check certifications.")).toBeVisible();
  await expect(page.getByText(/^Daniel Cho is responsible for what this page says\. Cho Immigration, 30 Montgomery Street, Suite 900, Jersey City, New Jersey, \(201\) 555-0133\.$/)).toBeVisible();
  const call = page.getByRole("link", { name: "Call", exact: true });
  await expect(call).toHaveAttribute("href", "tel:2015550133");
  await expect(call).toBeInViewport();
  await expect(page.getByRole("link", { name: "Request a consultation" })).toBeInViewport();
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // "Save contact" carries the same office.
  const card = await (await page.request.get("/lawyers/daniel-cho/contact")).text();
  expect(card).toContain("TEL;TYPE=WORK,VOICE:(201) 555-0133");
  expect(card).toContain("30 Montgomery Street\\, Suite 900;Jersey City;NJ");
  await context.close();
});

test("every version that was up is kept, to read and print, for its lawyer only", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await signInAs(page, "Daniel");
  await openProfile(page);
  await page.getByRole("link", { name: "See every version you've published" }).click();
  await expect(page.getByRole("heading", { name: "Versions you've published" })).toBeVisible();
  await expect(page.getByText(/New Jersey’s RPC 7\.2 asks lawyers to keep a copy for 3 years/)).toBeVisible();
  const versions = page.getByRole("link", { name: /^Open the version from/ });
  await expect(versions).toHaveCount(2);
  await expectAccessible(page);
  // The way back lands on Publishing, far down on a phone, though the editor arrives after the page.
  await page.getByRole("link", { name: "Back to your profile" }).click();
  await page.waitForURL(/#profile-publish$/);
  await expect(page.getByRole("heading", { name: "Publishing" })).toBeInViewport({ timeout: 30_000 });
  await page.getByRole("link", { name: "See every version you've published" }).click();
  await versions.first().click();
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
  await expect(page.getByText("Still up")).toBeVisible();
  // By role: the settings page they came from is still in the document, hidden, with its own preview.
  await expect(page.getByRole("article").getByText("Immigration and nationality law")).toBeVisible();
  await expectAccessible(page);
  // The app's frame stays in the document, hidden, and mustn't hold this page still.
  await page.mouse.move(200, 500);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const kept = new URL(page.url()).pathname;
  await context.close();

  const other = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await signInAs(other, "Elena");
  await other.goto(kept);
  await expect(other.getByText("Immigration and nationality law")).toHaveCount(0);
  await expect(other.getByRole("button", { name: "Print or save as PDF" })).toHaveCount(0);
  await other.context().close();
});

test("someone making a page is asked who certified them, and what's missing is said at the end", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto("/sign-up?intent=claim");
  const create = page.getByRole("button", { name: "Create account" });
  await expectHydrated(create);
  await page.getByLabel("Your name").fill("Nora Field");
  await page.getByLabel("Work email").fill(`nora.${Date.now()}@field.example`);
  await create.click();
  await page.waitForURL(/\/onboarding\?intent=claim$/, { timeout: 120_000 });
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await page.getByRole("textbox", { name: "Your firm" }).fill("Field & Marsh LLP");
  await next.click();
  await page.getByRole("combobox", { name: "States" }).fill("Texas");
  await page.getByRole("option", { name: "Texas" }).click();
  await page.getByRole("button", { name: "Personal injury" }).click();
  await next.click();
  await page.getByLabel("Bar number").fill("5550188");
  await next.click();

  // The rules read are those of the state they just gave.
  await page.getByRole("textbox", { name: /^One line about you/ }).fill("I'm a board certified specialist and I've never lost a trial");
  await expect(page.getByText("This reads as a promise about the result, which states treat as misleading.")).toBeVisible();
  await page.getByRole("button", { name: "Add experience" }).click();
  await page.getByRole("textbox", { name: "Role or matter" }).fill("Trial lawyer, truck collisions");
  await page.getByRole("textbox", { name: /^What you did/ }).fill("Won a $2.4 million verdict for a family hit by a delivery truck.");
  await expect(page.getByText(/Texas’s Rule 7\.01 wants what the client got in the end/)).toBeVisible();

  // Continue stops until somebody is named, with the cursor in a field the bar at the bottom doesn't cover.
  await next.click();
  await expect(page.getByLabel("Certified in")).toBeFocused();
  await expect(page.getByText("Say who certified you, or take that word out of your page")).toBeVisible();
  expect(await clearOf(page, "[data-bottom-bar]")).toBe(true);
  // From the end of the page, where the bar covers nothing: axe takes a button half behind it for one that's too small.
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expectAccessible(page);
  await page.getByLabel("Certified in").fill("Personal injury trial law");
  await page.getByLabel("Certified by").fill("Texas Board of Legal Specialization");
  await next.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What do clients ask first?");
  await page.getByRole("button", { name: "Publish my page" }).click();
  await page.waitForURL(/\/onboarding\/done$/, { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your page is live, Nora.");
  await expect(page.getByText(/Add the town your office is in\. Texas’s Rule 7\.02 asks for it\./)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "Add it now" }).click();
  await page.waitForURL(/\/settings\/profile#profile-office$/);
  const street = page.getByRole("textbox", { name: "Street address" });
  await expect(street).toBeFocused({ timeout: 30_000 });
  await expect(street).toBeInViewport();
  await context.close();
});
