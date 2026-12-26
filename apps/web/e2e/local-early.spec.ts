import { expect, test, type Page } from "@playwright/test";
import { requestRow } from "./agreements-support";
import { AUTH_STATE, expectHydrated } from "./docs-support";

/*
 * On a slow phone a page can be read, typed in and pressed before its scripts are here. Nothing done in that time is
 * lost: the words are kept, and so is the last press (components/shell/keeps-early.tsx). Each test holds the scripts
 * back, does what a visitor would, lets them come, and then looks at what the page knows, not only at what it shows.
 */

/** Opens a page whose scripts wait until what this returns is called: they come all at once, or `apart` ms after each other, in the order they were asked for. */
async function openAsleep(page: Page, path: string, apart = 0): Promise<() => void> {
  let wake = () => {};
  const held = new Promise<void>((done) => (wake = done));
  let nth = 0;
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    const wait = apart * nth++;
    await held;
    if (wait) await new Promise((done) => setTimeout(done, wait));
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

test("a page that wakes after the layout around it still has every word", async ({ page }) => {
  // On a slow line the scripts come one after another, and a page's own are asked for last: the layout is awake before it.
  const wake = await openAsleep(page, "/contact", 250);
  const letter = page.getByRole("form", { name: "Your letter to Spector" });
  await letter.getByLabel("Your name").fill("Robin Vale");
  await letter.getByLabel("Your message").pressSequentially("The export stops ");
  wake();
  // Typing goes on all the while.
  await letter.getByLabel("Your message").pressSequentially("at 200 clients.", { delay: 200 });
  const send = letter.getByRole("button", { name: "Send letter" });
  await expectHydrated(send);
  // It asks only for what's missing, so it knows the rest.
  await send.click();
  await expect(letter.locator("[aria-invalid=true]")).toHaveCount(1);
  await expect(letter.getByLabel("Your name")).toHaveValue("Robin Vale");
  await expect(letter.getByLabel("Your message")).toHaveValue("The export stops at 200 clients.");
});

test("a page opened from another one starts at its top, the second time too", async ({ page }) => {
  await page.goto("/find-a-lawyer/family/texas");
  const title = page.getByRole("heading", { level: 1 });
  const others = page.getByRole("navigation", { name: "Other kinds of lawyer" });
  for (const [kind, h1] of [["Immigration", "Find an immigration lawyer in Texas"], ["Family", "Find a family lawyer in Texas"], ["Immigration", "Find an immigration lawyer in Texas"]] as const) {
    await others.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500);
    await others.getByRole("link", { name: kind }).click();
    await expect(title).toHaveText(h1);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  }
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

test("what a client types or presses early on the firm's pages is kept", async ({ browser }) => {
  // The links, as the firm has them. Nothing below is sent, signed or paid.
  const firm = await browser.newContext({ storageState: AUTH_STATE.dana, permissions: ["clipboard-read", "clipboard-write"] });
  const dana = await firm.newPage();
  await dana.goto("/settings/brand");
  const review = dana.getByRole("button", { name: "Review and publish" });
  await expectHydrated(review);
  const intake = dana.getByRole("region", { name: "Intake form" });
  // The portal's tests may have published it already.
  if (!(await intake.isVisible())) {
    await review.click();
    await dana.getByRole("button", { name: "Publish brand" }).click();
  }
  const form = (await intake.locator("code").textContent()) ?? "";
  // The seeded waiver's link has been passed on already, so it's under All.
  await dana.goto("/agreements/outbox?show=all");
  const copy = requestRow(dana, "Conflict waiver · Bellhaven Marine Supply Inc.", "Marcus Hale").getByRole("button", { name: "Copy link" });
  await expectHydrated(copy);
  await copy.click();
  await expect(dana.getByText("Link copied. Paste it in your message to Marcus Hale.")).toBeVisible();
  const sign = new URL(await dana.evaluate(() => navigator.clipboard.readText())).pathname;
  await dana.goto("/invoices?q=ML-2026-0143");
  await dana.getByRole("link", { name: "ML-2026-0143", exact: true }).click();
  const popup = dana.waitForEvent("popup");
  await dana.getByRole("button", { name: "Open payment page" }).click();
  const opened = await popup;
  await opened.waitForURL(/\/pay\/[A-Za-z0-9_-]{43}$/);
  const pay = new URL(opened.url()).pathname;
  await firm.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await phone.newPage();
  const seen = loads(page);

  let wake = await openAsleep(page, form);
  // Back and forth: the last one counts.
  for (const who of ["A business", "Me", "A business"]) await page.getByText(who, { exact: true }).click();
  await page.getByLabel("Your name").fill("Bellhaven Marine Supply Inc.");
  await page.getByLabel("What do you need help with?").fill("A supplier stopped paying our invoices.");
  await page.getByRole("button", { name: "Send to the firm" }).click();
  wake();
  // The send was made once the page was awake, and it asks only for what's missing.
  await expect(page.getByText("Add an email or a phone number so the firm can reach you")).toBeVisible();
  await expect(page.getByLabel("Business name")).toHaveValue("Bellhaven Marine Supply Inc.");
  await expect(page.getByLabel("What do you need help with?")).toHaveValue("A supplier stopped paying our invoices.");
  await expect(page.locator("form [aria-invalid=true]")).toHaveCount(1);

  await page.unrouteAll();
  wake = await openAsleep(page, "/lawyers/daniel-cho");
  await page.getByLabel("Your name").fill("Owen Field");
  await page.getByLabel("What's it about?").fill("Renewing a work visa");
  wake();
  const ask = page.getByRole("button", { name: "Send request" });
  await expectHydrated(ask);
  await ask.click();
  await expect(page.getByText("Add an email address they can reply to")).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Owen Field");
  await expect(page.getByLabel("What's it about?")).toHaveValue("Renewing a work visa");

  await page.unrouteAll();
  wake = await openAsleep(page, sign);
  await page.getByRole("button", { name: "Start signing" }).click();
  wake();
  await expect(page.getByRole("dialog", { name: "Before you sign" })).toBeVisible();

  await page.unrouteAll();
  wake = await openAsleep(page, pay);
  await page.getByLabel("Card number").fill("4242 4242 4242 4242");
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  wake();
  await expect(page.getByRole("alert").filter({ hasText: "Enter the expiry as MM / YY." })).toBeVisible();
  await expect(page.getByLabel("Card number")).toHaveValue("4242 4242 4242 4242");
  expect(seen).toEqual([form, "/lawyers/daniel-cho", sign, pay]);
  await phone.close();
});
