import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public directory and student profiles (S4), on the local-mode server with its seeded, invented people. A visitor
 * finds a checked lawyer and asks for a consultation; a lawyer waits for the staff's check; a law student signs up from
 * the claim page, publishes, is found by a firm, invited to interview and picks a time.
 */

test.describe.configure({ mode: "serial" });

const signInAs = async (page: Page, first: string) => {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: `Sign in as ${first}` }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });
};
const local = (daysAhead: number, time: string) => {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${time}`;
};

test("a visitor finds a lawyer, reads their page and asks for a consultation", async ({ page }) => {
  await page.goto("/lawyers?q=lawyer+in+brooklyn+korean&area=family");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find a lawyer for your case.");
  await expect(page.getByRole("heading", { name: "1 family lawyer", exact: true })).toBeVisible();
  await expect(page.getByText("We read that as Korean.")).toBeVisible();
  await expectAccessible(page);
  // In their own words: the area is read from the sentence, and the state means where the lawyer is admitted.
  await page.goto("/lawyers");
  await page.getByLabel("What do you need help with?").fill("My landlord won't return my deposit");
  await page.getByLabel(/^Where.s your case/).selectOption("NY");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 real estate lawyer admitted in New York" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ruth Adeyemi" })).toBeVisible();
  // Nobody fits: the page says which one thing to change.
  await page.goto("/lawyers?area=family&state=NY&free=1&meets=phone");
  await expect(page.getByRole("heading", { name: "Nobody here fits all of that yet" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "Meet any way 1 lawyer" }).click();
  await expect(page.getByRole("heading", { name: "1 family lawyer admitted in New York" })).toBeVisible();
  await page.goto("/lawyers?q=I+need+a+restraining+order");
  await expect(page.getByRole("link", { name: "1-800-799-7233" })).toBeVisible();
  await expectAccessible(page);
  await page.goto("/lawyers?q=haddad");
  await expect(page.getByRole("heading", { name: "Nobody here fits all of that yet" })).toBeVisible();
  await page.getByRole("link", { name: "Start over" }).click();
  await expect(page.getByRole("heading", { name: "8 lawyers", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Elena Park" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Elena Park" })).toBeVisible({ timeout: 60_000 });
  // The list stays mounted, hidden, after the move (Next keeps the last page): read inside the profile itself.
  const profile = page.getByRole("article");
  await expect(profile.getByText("Bar admission verified in New York and New Jersey")).toBeVisible();
  // Her email is hidden, and her bar number is never on the page.
  expect(await page.content()).not.toMatch(/elena\.park@example\.com|0000101/);
  await expect.poll(() => profile.locator('img[src^="/api/directory/photos/"]').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(192);
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
  expect(data.mainEntity).toMatchObject({ name: "Elena Park", knowsLanguage: ["English", "Korean"] });
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

  const send = page.getByRole("button", { name: "Send request" });
  await expectHydrated(send);
  await page.getByLabel("Your name").fill("Maya Chen");
  await send.click();
  await expect(page.getByText("Add an email address they can reply to")).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Maya Chen");
  await expectAccessible(page);
  await page.getByLabel("Email").fill("maya@example.com");
  await page.getByLabel("What's it about?").fill("Changing a custody schedule after a move");
  await page.getByLabel("Who else is involved?").fill("Theo Chen");
  await send.click();
  await expect(page.getByText("Your request is on its way")).toBeVisible();

  const card = await page.request.get("/lawyers/elena-park/contact");
  expect(card.headers()["content-type"]).toContain("text/vcard");
  expect(await card.text()).toContain("FN:Elena Park");
  const image = await page.request.get((await page.locator('meta[property="og:image"]').first().getAttribute("content"))!.replace(/^https?:\/\/[^/]+/, ""));
  expect(image.headers()["content-type"]).toBe("image/png");
});

test("a request sent before the page's scripts have loaded is answered, and goes through", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route("**/_next/static/**", (route) => (route.request().resourceType() === "script" ? route.abort() : route.fallback()));
  await page.goto("/lawyers/daniel-cho");
  const send = page.getByRole("button", { name: "Send request" });
  await send.click();
  await expect(page.getByText("Add an email address they can reply to")).toBeVisible();
  await page.getByLabel("Your name").fill("Owen Field");
  await page.getByLabel("Email").fill("owen@example.com");
  await page.getByLabel("What's it about?").fill("Renewing a work visa");
  await send.click();
  await expect(page.getByText("Your request is on its way")).toBeVisible();
  await expect(page.getByText("then replies to the address you gave.")).toBeVisible();
  await context.close();
});

test("the lawyer hears about the request and makes it a client, conflict check and all", async ({ page }) => {
  await signInAs(page, "Elena");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  await page.getByRole("link", { name: /Maya Chen asked you for a consultation/ }).click();
  await expect(page.getByRole("heading", { name: "Maya Chen" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Also involved: Theo Chen")).toBeVisible();
  await expect(page.getByRole("link", { name: "Requests 1 new" })).toBeVisible();
  await expectAccessible(page);
  const add = page.getByRole("button", { name: "Add to Clients" });
  await expectHydrated(add);
  await add.click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Consultation request from your Spector page" })).toBeVisible();
  await expect(page.getByText("Theo Chen", { exact: true })).toBeVisible();
  await expect(page.getByText("Conflict check to review")).toBeVisible();
  await page.goto("/settings/profile/requests");
  await expect(page.getByRole("link", { name: "Open Maya Chen in Clients" })).toBeVisible();
});

test("a lawyer isn't listed until the staff have checked their bar admission", async ({ page }) => {
  await page.goto("/lawyers/omar-haddad");
  await expect(page.getByText(/Bar admission not verified yet/)).toBeVisible();
  await page.goto("/internal/bar-admissions");
  await expect(page.getByRole("heading", { name: "Omar Haddad" })).toBeVisible();
  await expectAccessible(page);
  const verify = page.getByRole("button", { name: "Verify Omar Haddad" });
  await expectHydrated(verify);
  await verify.click();
  await expect(page.getByRole("heading", { name: "Omar Haddad" })).toHaveCount(0);
  await page.goto("/lawyers?q=haddad");
  await expect(page.getByRole("link", { name: "Omar Haddad" })).toBeVisible();
});

test("a law student creates a page in three steps, and it's live", async ({ page }) => {
  await page.goto("/interns");
  await page.getByRole("main").getByRole("link", { name: "Create intern profile" }).first().click();
  const create = page.getByRole("button", { name: "Create account" });
  await expect(create).toBeVisible({ timeout: 60_000 });
  await expectHydrated(create);
  await page.getByLabel("Your name").fill("Ines Duarte");
  await page.getByLabel("Email").fill(`ines.${Date.now()}@example.com`);
  await create.click();
  await page.waitForURL(/\/onboarding\?intent=intern$/, { timeout: 120_000 });
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await expect(page.getByText("Step 1 of 3")).toBeVisible();
  await next.click();
  await expect(page.getByText("Add your school")).toBeVisible();
  await expect(page.getByLabel("School")).toBeFocused();
  await page.getByLabel("School").fill("Eastmoor School of Law");
  await expectAccessible(page);
  await next.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What are you looking for?");
  const states = page.getByRole("combobox", { name: "States" });
  await states.click();
  await states.fill("New York");
  await page.getByRole("option", { name: "New York" }).click();
  await page.getByRole("button", { name: "Tax" }).click();
  await page.getByRole("combobox", { name: /When could you start/ }).click();
  await page.getByRole("option", { name: /^Summer/ }).first().click();
  await expect(page.locator("[data-live-page]").getByText(/^Available summer/)).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What have you done so far?");
  const skills = page.getByRole("textbox", { name: /^Skills/ });
  await skills.fill("Tax research, Portuguese");
  // Enter never decides between publishing and saving for later.
  await skills.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What have you done so far?");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Publish my page" }).click();
  await page.waitForURL(/\/onboarding\/done$/, { timeout: 120_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your page is live, Ines.");
  // A student is shown the link, not a trial.
  await expect(page.getByRole("button", { name: "Start free trial" })).toHaveCount(0);
  await expectAccessible(page);
  await page.goto("/settings/profile");
  await expect(page.getByLabel("School")).toHaveValue("Eastmoor School of Law");
  await expect(page.getByLabel("Skills")).toHaveValue("Tax research, Portuguese");
  // Students don't browse each other.
  await page.goto("/interns");
  await expect(page.getByRole("heading", { name: "Firms find you by your page" })).toBeVisible();
});

test("the students' list is closed to visitors, and a firm invites one to interview", async ({ browser, page }) => {
  await page.goto("/interns");
  await expect(page.getByRole("heading", { name: "Is your firm hiring?" })).toBeVisible();
  expect(await page.content()).not.toContain("Ines Duarte");

  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const dana = await context.newPage();
  await dana.goto("/interns?q=portuguese");
  await expect(dana.getByText("1 law student, by name")).toBeVisible();
  await expectAccessible(dana);
  await dana.getByRole("link", { name: "Ines Duarte" }).click();
  await expect(dana.getByRole("heading", { level: 1, name: "Ines Duarte" })).toBeVisible({ timeout: 60_000 });
  const send = dana.getByRole("button", { name: "Send invitation" });
  await expectHydrated(send);
  await send.click();
  await expect(dana.getByText("Offer at least one time")).toBeVisible();
  await expectAccessible(dana);
  await dana.getByLabel("Message").fill("Could we talk about our summer internship?");
  await dana.getByLabel("Time 1", { exact: true }).fill(local(9, "10:00"));
  await dana.getByLabel("Time 2, optional").fill(local(10, "14:00"));
  await send.click();
  await expect(dana.getByText("Ines has your invitation")).toBeVisible();
  await context.close();
});

test("the student picks a time and the firm sees it", async ({ browser, page }) => {
  await signInAs(page, "Ines");
  await page.goto("/settings/profile/requests");
  await expect(page.getByRole("heading", { name: "Dana Okafor, Marrow & Lisle LLP" })).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm time" });
  await expectHydrated(confirm);
  await confirm.click();
  await expect(page.getByText("Pick one of the times first.")).toBeVisible();
  await page.getByRole("radio").first().check({ force: true });
  await page.getByLabel("Reply").fill("Looking forward to it.");
  await expectAccessible(page);
  await confirm.click();
  await expect(page.getByText(/^Interview on .*10:00/)).toBeVisible();

  const context = await browser.newContext({ storageState: AUTH_STATE.dana });
  const dana = await context.newPage();
  await dana.goto("/settings/profile/requests");
  await expect(dana.getByRole("link", { name: "Ines Duarte" })).toBeVisible();
  await expect(dana.getByText(/^Interview on .*10:00/)).toBeVisible();
  await expect(dana.getByText("Looking forward to it.")).toBeVisible();
  await context.close();
});
