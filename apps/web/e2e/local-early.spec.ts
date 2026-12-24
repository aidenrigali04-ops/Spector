import { expect, test, type Page } from "@playwright/test";
import { expectHydrated } from "./docs-support";

/*
 * On a slow phone a page can be read, typed in and pressed before its scripts are here. Nothing done in that time is
 * lost: the words are kept, and so is the last press (components/shell/keeps-early.tsx). Each test holds the scripts
 * back, does what a visitor would, lets them come, and then looks at what the page knows, not only at what it shows.
 */

/** Opens a page whose scripts wait until what this returns is called. */
async function openAsleep(page: Page, path: string): Promise<() => void> {
  let wake = () => {};
  const held = new Promise<void>((done) => (wake = done));
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return wake;
}

/** The addresses the browser loads as pages of their own: one, unless something was sent the old way. */
function loads(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (r) => void (r.resourceType() === "document" && seen.push(new URL(r.url()).pathname + new URL(r.url()).search)));
  return seen;
}

test("a letter begun early arrives whole", async ({ page }) => {
  const wake = await openAsleep(page, "/contact");
  const letter = page.getByRole("form", { name: "Your letter to Spector" });
  const email = `robin.${Date.now()}@vale.example`;
  await letter.getByLabel("Your name").fill("Robin Vale");
  await letter.getByLabel("Your firm (optional)").fill("Vale Law");
  await letter.getByLabel("What it’s about").selectOption("problem");
  await letter.getByLabel("Your message").fill("The export stops at 200 clients.");
  await letter.getByLabel("Your email").fill(email);
  wake();
  const send = letter.getByRole("button", { name: "Send letter" });
  await expectHydrated(send);
  await send.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("It’s on its way.");
  await expect(page.getByText(`We’ll reply to ${email}`)).toBeVisible();
  await expect(page.getByText("About something that isn’t working")).toBeVisible();
});

test("numbers and choices made early are worked out", async ({ page }) => {
  let wake = await openAsleep(page, "/tools/billable-hours-calculator");
  await page.getByRole("textbox", { name: "Your target for the year" }).fill("2300");
  wake();
  await expect(page.locator(".stage-panel").getByText(/^\d{1,2}:\d\d PM$/)).toHaveText("9:35 PM");

  await page.unrouteAll();
  wake = await openAsleep(page, "/check-a-lawyer");
  const look = page.getByRole("search", { name: "Look a lawyer up in their state’s record" });
  await look.getByLabel("State").selectOption("AL");
  wake();
  await expect(look.getByRole("link", { name: /in Alabama, in a new tab$/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: "AL Alabama" })).toBeChecked();

  await page.unrouteAll();
  wake = await openAsleep(page, "/legal-templates/mutual-nda");
  await page.getByRole("form", { name: /^Fill in the mutual/ }).getByLabel("First side", { exact: true }).fill("Vale Press LLC");
  wake();
  await expect(page.getByRole("article", { name: "Mutual nondisclosure agreement" })).toContainText("It is between Vale Press LLC,");
});

test("a question sent early is answered, and the page isn't loaded again", async ({ page }) => {
  const seen = loads(page);
  let wake = await openAsleep(page, "/");
  const question = page.getByRole("textbox", { name: "Your question" });
  await question.fill("Summarize this lease and flag the risks");
  await page.getByRole("button", { name: "Start a free trial with this question" }).click();
  wake();
  // The first visit to /sign-up may compile it on the dev server.
  await expect(page).toHaveURL(/\/sign-up$/, { timeout: 120_000 });
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-question"))).toBe("Summarize this lease and flag the risks");
  expect(seen).toEqual(["/"]);

  await page.unrouteAll();
  wake = await openAsleep(page, "/help");
  const ask = page.getByRole("searchbox", { name: "What you’re trying to do" });
  await ask.fill("my client needs to sign");
  await ask.press("Enter");
  wake();
  await expect(page).toHaveURL(/\/help\/get-an-agreement-signed$/, { timeout: 60_000 });
  expect(seen).toEqual(["/", "/help"]);

  await page.unrouteAll();
  await page.route("**/api/citations/us/347", (route) => route.fulfill({ json: { complete: true, cases: [{ first: 483, last: 496, name: "Brown v. Board of Education", full: "", year: 1954, court: "U.S.", also: [] }] } }));
  wake = await openAsleep(page, "/citation-checker");
  const cite = page.getByLabel("A case citation");
  await cite.fill("Brown v. Board of Education, 347 U.S. 483 (1954)");
  await cite.press("Enter");
  wake();
  await expect(page.locator("#cite-answer")).toContainText("It’s there: Brown v. Board of Education (1954).");
  expect(seen).toEqual(["/", "/help", "/citation-checker"]);
});

test("the menu opens on a phone, though it was pressed early", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const wake = await openAsleep(page, "/pricing");
  await page.getByRole("button", { name: "Open menu" }).click();
  wake();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeVisible();
  await expect(page.locator("#site-sheet").getByRole("link", { name: "Pricing" })).toBeVisible();
  await context.close();
});
