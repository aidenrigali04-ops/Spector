import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";
import { sendIntake } from "./intake-steps";

/*
 * The intake form (Phase 3, Slice 1), on local mode's seeded firm. Dana publishes the brand, which opens the form at
 * the firm's portal address. Someone with no account sends an inquiry naming a client of the firm: they're thanked
 * and told nothing else. In Clients it's a new lead, flagged as a possible existing client and never merged; Dana
 * reviews its conflict search.
 */

test.describe.configure({ mode: "serial" });

let formPath = "";

test("publishing the brand opens the intake form", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/settings/brand");
  const review = page.getByRole("button", { name: "Review and publish" });
  await expectHydrated(review);
  const card = page.getByRole("region", { name: "Intake form" });
  // A run against a server whose data is kept may find the brand published already.
  if (!(await card.isVisible())) {
    await review.click();
    await page.getByRole("button", { name: "Publish brand" }).click();
  }
  await expect(card).toBeVisible();
  formPath = (await card.locator("code").textContent()) ?? "";
  expect(formPath).toMatch(/^\/intake\/[a-z0-9-]+$/);
  await context.close();
});

test("an inquirer sends the form and learns nothing about the firm's clients", async ({ browser }) => {
  // No account: a fresh browser.
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(formPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Contact /);
  await expectAccessible(page);
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);

  await next.click();
  await expect(page.getByText("Tell the firm briefly what you need help with")).toBeVisible();

  // The phone's Back is the question before, with what they wrote.
  await page.getByLabel("What do you need help with?").fill("A supplier stopped paying.");
  await next.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who else is involved?");
  await page.goBack();
  await expect(page.getByLabel("What do you need help with?")).toHaveValue("A supplier stopped paying.");

  await sendIntake(
    page,
    { business: true, help: "A supplier stopped paying our invoices.", others: ["Tidewater Freight"], name: "Bellhaven Marine Supply Inc.", email: "office@bellhaven.example" },
    { check: true },
  );
  await expect(page.getByText("Bellhaven", { exact: false })).toHaveCount(0);
  await expectAccessible(page);
  await context.close();
});

test("a bad address opens nothing", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/intake/no-such-firm");
  await expect(page.getByRole("heading", { name: "This form isn't available" })).toBeVisible();
  await context.close();
});

test("staff find a new flagged lead and review its conflict search", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/clients");
  // The list's name opens a preview; the record is at the link's address.
  const lead = page.getByRole("link", { name: "Bellhaven Marine Supply Inc. (web inquiry)" });
  await page.goto((await lead.getAttribute("href"))!);
  const panel = page.getByRole("region", { name: "Inquiry from the intake form" });
  await expect(panel).toContainText("This may be an existing client");
  await expect(panel).toContainText("Tidewater Freight · named by the inquirer");
  await expect(panel).toContainText("Conflict check to review");
  const found = panel.getByRole("button", { name: "Conflict found" });
  await expectHydrated(found);
  await found.click();
  await expect(panel).toContainText("Answered by Dana Okafor");
  await expectAccessible(page);
  await context.close();
});
