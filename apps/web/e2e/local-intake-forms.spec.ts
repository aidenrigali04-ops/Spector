import { expect, test, type Browser } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The firm's own intake forms (Phase 3), on local mode's seeded firm. Dana makes one from a ready-made form and publishes
 * it. Someone new picks what they need at the firm's one link and is asked that form's questions; what they said is on
 * their lead. Then Dana turns the form off, and the link asks what it did before.
 */

test.describe.configure({ mode: "serial" });

const NAME = "Priya Osei";
let address = "";

const dana = (browser: Browser) => browser.newContext({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });

test("Dana publishes a ready-made form", async ({ browser }) => {
  const context = await dana(browser);
  const page = await context.newPage();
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
  await page.getByRole("navigation", { name: "Clients" }).getByRole("link", { name: "Forms" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Forms" })).toBeVisible();
  const copy = page.getByRole("button", { name: "Copy link" });
  await expectHydrated(copy);
  await copy.click();
  await expect(page.getByText("Form link copied")).toBeVisible();
  address = await page.evaluate(() => navigator.clipboard.readText());
  await expectAccessible(page);

  await page.getByRole("link", { name: "New form" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New form" })).toBeVisible();
  const family = page.getByRole("radio", { name: "Family law" });
  await expectHydrated(family);
  await family.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("region", { name: "Family law form" })).toContainText("Do you have children together under 18?");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Use this template" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Family law" })).toBeVisible();
  await expect(page.getByText("Only your firm sees this until you publish it.")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Form published")).toBeVisible();
  await expect(page.getByText(/^Published /)).toBeVisible();
  await context.close();
});

test("someone new picks what they need and answers that form", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const title = page.getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: "Continue" });
  await page.goto(address);
  await expect(title).toHaveText("What do you need help with?");
  await expectHydrated(next);
  await next.click();
  await expect(page.getByText("Pick the closest one", { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByText("Family law", { exact: true }).click();
  await next.click();

  await expect(title).toHaveText("Tell us what's going on");
  await page.getByText("Only in some ways, or at some times").click();
  await page.getByLabel("How and when should we reach you?").fill("Text only, after 6");
  await page.getByText("Custody or visits").click();
  await page.getByText("Child support").click();
  await expectAccessible(page);
  await page.getByLabel("What is going on?").fill("We need to agree a school-week plan.");
  await next.click();

  await expect(title).toHaveText("Who else is involved?");
  await page.getByLabel("Person or business").fill("Kwame Osei");
  await page.getByLabel(/^Who they are/).fill("My husband");
  await expectAccessible(page);
  await next.click();
  await page.getByLabel("Your name").fill(NAME);
  await page.getByLabel("Email").fill("priya@example.com");
  await page.getByRole("button", { name: "Send to the firm" }).click();
  await expect(title).toHaveText(/^Thank you, Priya/);
  await context.close();
});

test("what they said is on their lead, and the form can be sent to the next client", async ({ browser }) => {
  const context = await dana(browser);
  const page = await context.newPage();
  await page.goto("/clients/forms");
  await expect(page.getByRole("row", { name: /^Family law Live/ })).toContainText("1");
  await page.goto("/clients");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  await page.locator("[data-notice]", { hasText: NAME }).click();
  const inquiry = page.getByRole("region", { name: "Inquiry from the intake form" });
  await expect(inquiry).toContainText("Family law form");
  await expect(inquiry).toContainText("Custody or visits, Child support");
  await expect(inquiry).toContainText("Text only, after 6");
  await expect(inquiry).toContainText("named by the inquirer as “My husband”");
  await expect(page.getByText("Practice areaFamily law", { exact: true })).toBeVisible();
  await expectAccessible(page);

  await page.goto("/clients");
  const create = page.getByRole("button", { name: "Create client" });
  await expectHydrated(create);
  await create.click();
  const sheet = page.getByRole("dialog", { name: "Create client" });
  await sheet.getByRole("radio", { name: "Person" }).click();
  await sheet.getByLabel("Name").fill("Tomas Lindqvist");
  await expect(sheet.getByText("No matches in clients, former clients or parties")).toBeVisible();
  await sheet.getByLabel("Email").fill("tomas@lindqvist.example");
  await sheet.getByRole("checkbox", { name: "Send the intake form to tomas@lindqvist.example" }).click();
  await sheet.getByLabel("Practice area").fill("Family law");
  await expect(sheet.getByRole("combobox", { name: "Form to send" })).toContainText("Family law");
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Create client" }).click();
  await expect(page.getByRole("region", { name: "Waiting for Tomas's answers" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());

  const theirs = await browser.newContext();
  const form = await theirs.newPage();
  await form.goto(link);
  await expect(form.getByRole("heading", { level: 1 })).toHaveText("Hello, Tomas");
  await expect(form.getByText("Do you have children together under 18?")).toBeVisible();
  await theirs.close();
  await context.close();
});

// Whatever happened above, the firm's link asks what it did before: other tests fill it in.
test.afterAll(async ({ browser }) => {
  const context = await dana(browser);
  const page = await context.newPage();
  await page.goto("/clients/forms");
  await expect(page.getByRole("heading", { level: 1, name: "Forms" })).toBeVisible();
  const more = page.getByRole("button", { name: "More for Family law" });
  if (await more.isVisible()) {
    await expectHydrated(more);
    await more.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete form" }).click();
    await expect(page.getByText("Form deleted")).toBeVisible();
  }
  await context.close();
});
