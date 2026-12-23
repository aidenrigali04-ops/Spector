import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * Sign-up and onboarding (S2), on the local-mode server: Start free → sign up → three onboarding steps → the
 * dashboard, set up, with the landing page's question waiting in the composer. Someone whose firm already uses Spector
 * is told how to join and nothing is made. Motion is off where contrast is checked, so nothing is measured mid-fade. A new person can sign out and back in from "Sign in as".
 */

test.describe.configure({ mode: "serial" });

const QUESTION = "Can a landlord in New Jersey keep a deposit for normal wear and tear?";
const email = `jo.${Date.now()}@park.example`;

async function signUp(page: Page, name: string, address: string) {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create your Spector account");
  const submit = page.getByRole("button", { name: "Create account" });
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
  await expect(page.getByText("Set up Park & Lane LLP")).toBeVisible();
  await expect(page.getByText("1 of 4 done")).toBeVisible();
  await expect(page.getByLabel("Message Spector")).toHaveValue(QUESTION);
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-question"))).toBeNull();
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

test("a lawyer claims a page: the bar step, what's left, and publishing in one press", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/sign-up?intent=claim");
  const create = page.getByRole("button", { name: "Create account" });
  await expectHydrated(create);
  await page.getByLabel("Your name").fill("Ada Quill");
  await page.getByLabel("Work email").fill(`ada.${Date.now()}@quill.example`);
  await create.click();
  await page.waitForURL(/\/onboarding\?intent=claim$/, { timeout: 120_000 });
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Lawyer/ })).toBeChecked();
  const live = page.locator("[data-live-page]");
  await expect(live.getByText("Ada Quill", { exact: true })).toBeVisible();
  await next.click();
  await page.getByRole("radio", { name: /^Just me/ }).click();
  const states = page.getByRole("combobox", { name: "States" });
  await states.click();
  await states.fill("New York");
  await page.getByRole("option", { name: "New York" }).click();
  await page.getByRole("button", { name: "Family law" }).click();
  await expect(live.getByText("Attorney at Ada Quill Law")).toBeVisible();
  await expect(live.getByText("I help people with divorce and custody.")).toBeVisible();
  await next.click();

  // The bar step starts from the state they gave; an empty number is said where it is.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Where are you admitted?");
  await expect(page.getByRole("combobox", { name: "State admitted" })).toContainText("New York");
  await next.click();
  await expect(page.getByText("Add your bar number")).toBeVisible();
  await page.getByLabel("Bar number").fill("5550123");
  await page.getByLabel("Year admitted").fill("2016");
  await expect(live.getByText("New York admission given.")).toBeVisible();
  await expectAccessible(page);
  await next.click();

  // What clients ask first: the headline is theirs to edit, and a paid consultation needs its price.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What do clients ask first?");
  await page.getByLabel("What you do, in one line").fill("I help parents settle custody without a trial.");
  await expect(live.getByText("I help parents settle custody without a trial.")).toBeVisible();
  const finish = page.getByRole("button", { name: "Continue to my profile" });
  await page.getByRole("radio", { name: "Paid" }).click();
  await finish.click();
  await expect(page.getByText("Add a price, or choose Decide later")).toBeVisible();
  await page.getByLabel("Price in dollars").fill("150");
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
  await page.setViewportSize({ width: 1280, height: 800 });
  await finish.click();
  await page.waitForURL(/\/settings\/profile$/, { timeout: 120_000 });

  const guide = page.getByRole("region", { name: "Finish your page" });
  await expect(guide.getByRole("listitem").filter({ hasText: "Add your bar admission" })).toContainText("done");
  await expect(page.getByText("Bar number 5550123")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Headline" })).toHaveValue("I help parents settle custody without a trial.");
  await expect(page.getByLabel("Price in dollars")).toHaveValue("150");
  await expect(page.getByText("Waiting to be checked")).toBeVisible();
  await expectAccessible(page);
  const publish = page.getByRole("button", { name: "Publish profile" });
  await expectHydrated(publish);
  await publish.click();
  await expect(page.getByText("Not in the directory yet")).toBeVisible();
  await expect(guide).toHaveCount(0);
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
  const card = page.getByRole("region", { name: "Claim your free profile" });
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

test("signing in and up show the form beside a picture, and the form alone on a phone", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  for (const [path, picture] of [
    ["/sign-up", "One would have been found by opposing counsel"],
    ["/sign-up?intent=claim", "Example: a lawyer's page"],
    ["/sign-up?intent=intern", "Example: an intern profile"],
    ["/sign-in", "Pick up where you left off"],
  ] as const) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const visual = page.locator("[data-auth-visual]").filter({ hasText: picture });
    await expect(visual).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(visual).toBeHidden();
    await expect(page.getByRole("button", { name: /^(Create account|Sign in)$/ }).first()).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await context.close();
});
