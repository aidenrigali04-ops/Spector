import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * Sign-up and onboarding (S2), on the local-mode server: Start free → sign up → three onboarding steps → the
 * dashboard, set up, with the landing page's question waiting in the composer. Someone whose firm already uses Spector
 * is told how to join and nothing is made. A new person can sign out and back in from "Sign in as".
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
  const context = await browser.newContext();
  const page = await context.newPage();
  // The landing page's closing box keeps the question in this tab, never the URL.
  await page.goto("/welcome");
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
  await expect(page.getByText("Research starts in")).toContainText("New Jersey");
  await page.getByRole("radio", { name: /^Short/ }).click();
  await page.getByRole("button", { name: "Open my workspace" }).click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 120_000 });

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
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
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
  await page.waitForURL((u) => u.pathname === "/", { timeout: 120_000 });
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await context.close();
});
