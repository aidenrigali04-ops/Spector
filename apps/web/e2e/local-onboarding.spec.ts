import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * Sign-up and onboarding (S2, S14), on the local-mode server. Start free trial → sign up → three steps → the dashboard,
 * set up, the trial running, with the landing page's question waiting in the composer. Create free profile → sign up →
 * five light steps → the page is live, with its link, then the workspace's trial. Someone whose firm already uses Spector
 * is told how to join and nothing is made. A new person can sign out and back in from "Sign in as". Motion is off where
 * contrast is checked, so nothing is measured mid-fade.
 */

test.describe.configure({ mode: "serial" });

const QUESTION = "Can a landlord in New Jersey keep a deposit for normal wear and tear?";
const email = `jo.${Date.now()}@park.example`;

async function signUp(page: Page, name: string, address: string) {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start your free trial");
  const submit = page.getByRole("button", { name: "Start free trial" });
  await expectHydrated(submit);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Work email").fill(address);
  await submit.click();
  await page.waitForURL(/\/onboarding$/, { timeout: 120_000 });
}

test("a new lawyer signs up, answers three questions and lands in a workspace set up for them", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  // The landing page's closing box keeps the question in this tab, never the URL.
  await page.goto("/");
  await page.evaluate(([key, q]) => sessionStorage.setItem(key!, q!), ["spector:first-question", QUESTION]);
  await signUp(page, "Jo Park", email);
  await expectAccessible(page);

  // Step 1: a missing answer is said where it is, and Continue doesn't move on.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome to Spector, Jo.");
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await next.click();
  await expect(page.getByText("Choose what you do")).toBeVisible();
  await page.getByRole("radio", { name: /^Lawyer/ }).click();
  await next.click();

  // Step 2: the firm.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tell us about your practice");
  await page.getByRole("radio", { name: /^My firm You/ }).click();
  await page.getByLabel("Firm name").fill("Park & Lane LLP");
  await page.getByRole("radio", { name: /2 to 10/ }).click();
  const states = page.getByRole("combobox", { name: "States" });
  await states.click();
  await states.fill("New Jersey");
  await page.getByRole("option", { name: /New Jersey/ }).click();
  await page.getByRole("button", { name: "Real estate" }).click();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Continue" }).click();

  // Step 3: how answers read, then the workspace.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How should Spector answer?");
  await expect(page.getByRole("main").getByText("Research starts in")).toContainText("New Jersey");
  // The picture beside the form answers the way they choose.
  const live = page.locator("[data-live-page]");
  await expect(live.getByText("Two limits matter most")).toBeVisible();
  await page.getByRole("radio", { name: /^Short/ }).click();
  await expect(live.getByText("Two limits matter most")).toHaveCount(0);
  await expect(live.getByText("384 U.S. 436")).toBeVisible();
  await page.getByRole("radio", { name: /^Plain/ }).click();
  await expect(live.getByText("384 U.S. 436")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Open my workspace" }).click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });

  // The firm and the person, the profile step done (no trip back through setup), and the question waiting.
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByText("Free trial: 7 days left")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Message Spector" })).toHaveText(QUESTION);
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-question"))).toBeNull();
  // Home says nothing about setup; Settings, Firm has the guide and how far along it is.
  await expect(page.getByText("Set up Park & Lane LLP")).toHaveCount(0);
  await page.goto("/settings/firm");
  await expect(page.getByRole("link", { name: "Setup guide: 1 of 4 done" })).toBeVisible();
  await context.close();
});

test("someone whose firm already uses Spector is told how to join, and nothing is made", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signUp(page, "Sam Joiner", `sam.${Date.now()}@joiner.example`);
  await page.getByRole("radio", { name: /^Paralegal/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /My firm already uses Spector/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ask your firm to add you");
  await expect(page.getByText(/Settings → Team/)).toBeVisible();
  // Still onboarding, still no firm: the app sends them back here.
  await page.goto("/dashboard");
  await page.waitForURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome to Spector, Sam.");
  await context.close();
});

test("a new person comes back later from Sign in as", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/sign-in");
  const row = page.getByRole("region", { name: "Signed up on this computer" });
  await expect(row.getByText(email)).toBeVisible();
  const button = row.getByRole("button", { name: "Sign in as Jo" }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await context.close();
});

test("a lawyer creates a page in five steps, publishes it, gets its link, then starts the trial", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/sign-up?intent=claim");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your free profile");
  const create = page.getByRole("button", { name: "Create account" });
  await expectHydrated(create);
  await page.getByLabel("Your name").fill("Ada Quill");
  await page.getByLabel("Work email").fill(`ada.${Date.now()}@quill.example`);
  await create.click();
  await page.waitForURL(/\/onboarding\?intent=claim$/, { timeout: 120_000 });
  const heading = page.getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  const live = page.locator("[data-live-page]");

  // Enter continues, and stops at the answer that's missing.
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  const name = page.getByRole("textbox", { name: "Your name" });
  await expect(name).toHaveValue("Ada Quill");
  await name.press("Enter");
  const firm = page.getByRole("textbox", { name: "Your firm" });
  await expect(firm).toBeFocused();
  await expect(heading).toHaveText("Welcome to Spector, Ada.");
  await expectAccessible(page);
  await firm.fill("Quill & Rowe LLP");
  await expect(live.getByText("Attorney at Quill & Rowe LLP")).toBeVisible();
  await firm.press("Enter");

  await expect(heading).toHaveText("What do you practice?");
  await next.click();
  const states = page.getByRole("combobox", { name: "States" });
  await expect(states).toBeFocused();
  await states.fill("New York");
  await page.getByRole("option", { name: "New York" }).click();
  await page.getByRole("button", { name: "Family law" }).click();
  await expect(live.getByText("I help people with divorce and custody.")).toBeVisible();
  await expectAccessible(page);
  await next.click();

  // The bar step starts from the state they gave; an empty number is said where it is.
  await expect(heading).toHaveText("Where are you admitted?");
  await expect(page.getByRole("combobox", { name: "State admitted" })).toContainText("New York");
  await next.click();
  await expect(page.getByText("Add your bar number")).toBeVisible();
  await page.getByLabel("Bar number").fill("5550123");
  await page.getByLabel("Year admitted").fill("2016");
  await expect(live.getByText("New York admission given.")).toBeVisible();
  await expectAccessible(page);
  await next.click();

  // Their work: a line that's theirs to edit, and experience only once they ask for it.
  await expect(heading).toHaveText("What should people know about you?");
  await page.getByRole("textbox", { name: /^One line about you/ }).fill("I help parents settle custody without a trial.");
  await expect(live.getByText("I help parents settle custody without a trial.")).toBeVisible();
  const role = page.getByRole("textbox", { name: "Role or matter" });
  await expect(role).toHaveCount(0);
  await page.getByRole("button", { name: "Add experience" }).click();
  await expect(role).toBeFocused();
  await page.getByRole("textbox", { name: /^Where/ }).fill("Quill & Rowe LLP");
  await next.click();
  await expect(role).toBeFocused();
  await role.fill("Partner, family law");
  await expect(live.getByText("Partner, family law")).toBeVisible();
  await expectAccessible(page);
  await next.click();

  // What clients ask first: a paid consultation needs its price, and Enter never publishes.
  await expect(heading).toHaveText("What do clients ask first?");
  const publish = page.getByRole("button", { name: "Publish my page" });
  await page.getByRole("radio", { name: "Paid" }).click();
  await publish.click();
  await expect(page.getByText("Add a price, or choose Decide later")).toBeVisible();
  const price = page.getByLabel("Price in dollars");
  await expect(price).toBeFocused();
  await price.fill("150");
  await price.press("Enter");
  await expect(heading).toHaveText("What do clients ask first?");
  await page.getByRole("button", { name: "Video" }).click();
  await expect(live.getByText("$150, 30 minutes")).toBeVisible();
  await expectAccessible(page);

  // On a phone the page is behind a bar at the bottom.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(live).toBeHidden();
  const drawer = page.getByRole("complementary", { name: "Your page so far" });
  await expect(drawer.getByText("$150, 30 minutes")).toBeHidden();
  await drawer.getByRole("button").click();
  await expect(drawer.getByText("$150, 30 minutes")).toBeVisible();
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await drawer.getByRole("button").click();
  await publish.click();
  await page.waitForURL(/\/onboarding\/done$/, { timeout: 120_000 });

  // The link first, on a phone and a computer.
  await expect(heading).toHaveText("Your page is live, Ada.");
  // All of it: the last question ends in the same sentence, and its page can still be in the document, hidden.
  await expect(page.getByText("Share it today. It joins the directory once we’ve checked your bar admission.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAccessible(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectAccessible(page);
  const view = page.getByRole("link", { name: "View my page" });
  const path = (await view.getAttribute("href"))!;
  expect(path).toMatch(/^\/lawyers\/ada-quill/);

  // Anyone can open it, and it says what isn't checked yet.
  const visitor = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await visitor.goto(path);
  await expect(visitor.getByRole("heading", { level: 1, name: "Ada Quill" })).toBeVisible();
  await expect(visitor.getByText("Partner, family law")).toBeVisible();
  await expect(visitor.getByText(/^Past results do not guarantee, warrant or predict future results\./)).toBeVisible();
  await expect(visitor.getByText(/Bar admission not verified yet/)).toBeVisible();
  await visitor.context().close();

  // The account is only a page until they start the trial, from here or from home.
  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "Use Spector for your cases" });
  await expect(card).toBeVisible();
  await expect(page.getByText(/Free trial: /)).toHaveCount(0);
  await expectAccessible(page);
  const trial = card.getByRole("button", { name: "Start free trial" });
  await expectHydrated(trial);
  await trial.click();
  await expect(page.getByText("Free trial: 7 days left")).toBeVisible();
  await expect(card).toHaveCount(0);
  await context.close();
});

test("a lawyer already on Spector is offered a page once, and claiming from sign-in lands on it", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/sign-in?intent=claim");
  const button = page.getByRole("button", { name: "Sign in as Priya" }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL(/\/settings\/profile\?claim=1$/, { timeout: 120_000 });
  await expect(page.getByRole("region", { name: "Finish your page" })).toBeVisible();

  await page.goto("/dashboard");
  const card = page.getByRole("region", { name: "Create your free profile" });
  await expect(card.getByRole("link", { name: "Start" })).toHaveAttribute("href", "/settings/profile?claim=1");
  const close = card.getByRole("button", { name: "Close this card for good" });
  await expectHydrated(close);
  await close.click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Message Spector")).toBeVisible();
  await expect(card).toHaveCount(0);
  await context.close();
});

test("signing in and up show the form beside the contract, always in white, and the form alone on a phone", async ({ browser }) => {
  // Dark on the device, and dark saved in Settings.
  const context = await browser.newContext({ reducedMotion: "reduce", colorScheme: "dark" });
  await context.addInitScript(() => localStorage.setItem("spector:theme", "dark"));
  const page = await context.newPage();
  const picture = page.locator("[data-auth-visual]");
  for (const path of ["/sign-up", "/sign-up?intent=claim", "/sign-up?intent=intern", "/sign-in"]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(picture.getByRole("img", { name: /^A commercial lease being read/ })).toBeVisible();
    for (const company of ["Google", "Microsoft"])
      await expect(page.getByRole("button", { name: `Continue with ${company} Coming soon`, exact: true })).toBeDisabled();
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(picture).toBeHidden();
    await expect(page.getByRole("button", { name: /^(Start free trial|Create account|Sign in)$/ }).first()).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  // Each step can be looked at, and with motion on the picture moves to the next one by itself.
  await page.setViewportSize({ width: 1440, height: 900 });
  const sign = picture.getByRole("button", { name: "Sign", exact: true });
  await expectHydrated(sign);
  await sign.click();
  await expect(picture.getByRole("img", { name: /^The amendment being signed/ })).toBeVisible();
  await expect(picture.getByText("Signed by both")).toBeVisible();
  await expectAccessible(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(picture.getByRole("img", { name: /^A commercial lease being read/ })).toBeVisible();
  await context.close();
});
