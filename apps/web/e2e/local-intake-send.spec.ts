import { expect, test } from "@playwright/test";
import { openAsleep } from "./asleep";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * Sending the intake form from Create client (Phase 3), on local mode's seeded firm. Dana adds a client with an email and
 * ticks to send the form: an email with the link opens in her mail app, and the client's page waits for the answer. The client opens it with no account and is asked only what
 * the firm doesn't know. Their answer is on the same client, and Dana hears.
 */

test.describe.configure({ mode: "serial" });

const NAME = "Leah Brandt";
let link = "";

test("Dana creates a client and sends the form", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  // The form opens with the brand.
  await page.goto("/settings/brand");
  const review = page.getByRole("button", { name: "Review and publish" });
  await expectHydrated(review);
  const card = page.getByRole("region", { name: "Intake form" });
  if (!(await card.isVisible())) {
    await review.click();
    await page.getByRole("button", { name: "Publish brand" }).click();
  }
  await expect(card).toBeVisible();

  await page.goto("/clients");
  const create = page.getByRole("button", { name: "Create client" });
  await expectHydrated(create);
  await create.click();
  const sheet = page.getByRole("dialog", { name: "Create client" });
  await sheet.getByRole("radio", { name: "Person" }).click();
  await sheet.getByLabel("Name").fill(NAME);
  await expect(sheet.getByText("No matches in clients, former clients or parties")).toBeVisible();
  await expect(sheet.getByText(/intake form/)).toHaveCount(0);
  await sheet.getByLabel("Email").fill("leah@brandt.example");
  await sheet.getByRole("checkbox", { name: "Send the intake form to leah@brandt.example" }).click();
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Create client" }).click();
  await expect(sheet).toBeHidden();

  const waiting = page.getByRole("region", { name: "Waiting for Leah's answers" });
  await expect(waiting).toContainText("An email to Leah with the form link is in your mail app. Press send there.");
  await expect(waiting.getByRole("link", { name: "Open in my mail app" })).toHaveAttribute("href", /^mailto:leah@brandt\.example\?subject=.*intake/);
  link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).pathname).toMatch(/^\/intake\/[a-z0-9-]+\/[0-9a-f]{64}$/);
  await expectAccessible(page);

  // On their own page too, where the link is no longer this tab's to show.
  await page.getByRole("link", { name: "Open record" }).click();
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Waiting for Leah's answers" })).toContainText("Dana Okafor made a link to the intake form");
  await context.close();
});

test("what Leah types before the page works is kept", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const wake = await openAsleep(page, link);
  const need = page.getByLabel("What do you need help with?");
  await need.fill("The heat has been off.");
  await page.getByRole("button", { name: "Continue" }).click();
  wake();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Who else is involved?");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(need).toHaveValue("The heat has been off.");
  await context.close();
});

test("Leah answers it with no account", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const title = page.getByRole("heading", { level: 1 });
  await page.goto(link);
  await expect(title).toHaveText("Hello, Leah");
  await expect(page.getByText("Who is this for?")).toHaveCount(0);
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await expectAccessible(page);
  await page.getByLabel("What do you need help with?").fill("The heat has been off since the start of December.");
  await next.click();
  await expect(title).toHaveText("Who else is involved?");
  await page.getByLabel("Person or business").fill("Brightwater Apartments LLC");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Send to the firm" }).click();
  await expect(title).toHaveText(/^Thank you, Leah/);

  // The link has done its work.
  await page.goto(link);
  await expect(title).toHaveText("You've answered these questions");
  await expect(page.getByText("The heat has been off")).toHaveCount(0);
  await expectAccessible(page);
  await page.goto(`${link.slice(0, -4)}0000`);
  await expect(title).toHaveText("This link doesn't open any more");
  await expectAccessible(page);
  await context.close();
});

test("Dana hears, and the answer is on the client she made", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const page = await context.newPage();
  await page.goto("/clients");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  const notice = page.locator("[data-notice]", { hasText: `${NAME} answered your intake form` });
  await expect(notice).toContainText("The heat has been off since the start of December.");
  await notice.click();
  await expect(page.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  const answers = page.getByRole("region", { name: "Answers to the intake form" });
  await expect(answers).toContainText("The heat has been off since the start of December.");
  await expect(answers).toContainText("Brightwater Apartments LLC");
  await expect(page.getByRole("region", { name: "Waiting for Leah's answers" })).toHaveCount(0);
  await context.close();
});
