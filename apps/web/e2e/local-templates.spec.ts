import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The library of legal templates (S18). Anyone can find one by the name they know it by, fill it in, and take it away
 * in Word without an account, and what they type never leaves the tab. Someone who then wants it signed keeps their
 * answers all the way through sign-up and setup into their firm's own template editor.
 */

const FIRST = "Harbor & Pine LLC";

/** One of each kind of page: the library, a shelf, and a contract, a form with tables, a court paper, a will, a letter. */
const PAGES = [
  { path: "/legal-templates", h1: "What do you need in writing?", list: true },
  { path: "/legal-templates/homes-land", h1: "Papers for homes and land", list: true },
  { path: "/legal-templates/residential-lease", h1: "Residential lease" },
  { path: "/legal-templates/job-application", h1: "Job application form" },
  { path: "/legal-templates/federal-complaint", h1: "Complaint for federal court" },
  { path: "/legal-templates/last-will", h1: "Last will and testament" },
  { path: "/legal-templates/deposit-demand", h1: /deposit/i },
];

for (const { path, h1, list } of PAGES) {
  test(`${path} can be found, shared and read by everyone`, async ({ browser, request }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const image = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect((await request.get(new URL(image!).pathname)).ok()).toBe(true);
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!) as { "@graph": { "@type": string; isAccessibleForFree?: boolean; mainEntity?: { numberOfItems?: number } }[] };
    const of = (type: string) => data["@graph"].find((x) => x["@type"] === type);
    expect(of("BreadcrumbList")).toBeTruthy();
    if (list) expect(of("CollectionPage")!.mainEntity!.numberOfItems).toBeGreaterThan(20);
    else expect(of("DigitalDocument")!.isAccessibleForFree).toBe(true);
    await expectAccessible(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    if (!list) {
      // On a phone the questions stand behind the document, one press away.
      const fill = page.getByRole("radio", { name: "Fill it in" });
      await expectHydrated(fill);
      await fill.press("Space");
      await expect(page.getByRole("form", { name: /^Fill in the/ })).toBeVisible();
      await expectAccessible(page);
    }
    expect(errors).toEqual([]);
    await context.close();
  });
}

test("the library finds a paper by what people call it", async ({ page }) => {
  await page.goto("/legal-templates");
  const main = page.getByRole("main");
  const box = main.getByRole("searchbox", { name: "What do you need in writing?" });
  await expectHydrated(box);
  const fits = main.getByRole("list", { name: "Templates that fit" }).getByRole("link");

  await box.fill("eviction notice");
  await expect(fits.first()).toHaveAttribute("href", "/legal-templates/notice-to-vacate");
  await box.fill("tatoo");
  await expect(fits.first()).toHaveAttribute("href", "/legal-templates/tattoo-consent");
  // The book underneath lists what was found, however many there are.
  await expect(main.getByRole("heading", { name: "Found for “tatoo”" })).toBeVisible();

  await box.fill("zzkqx wwvv");
  await expect(main.getByText("We don’t have that one yet.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Tell us what you need" })).toHaveAttribute("href", "/contact?about=other");

  await box.fill("nda");
  await expect(fits.first()).toHaveAttribute("href", "/legal-templates/mutual-nda");
  await box.press("Enter");
  await page.waitForURL(/\/legal-templates\/mutual-nda$/);
});

test("the book turns to any shelf, by mouse or by keyboard", async ({ page }) => {
  await page.goto("/legal-templates");
  const main = page.getByRole("main");
  const animals = main.getByRole("button", { name: "Animals and outdoors", exact: true });
  await expectHydrated(animals);
  await expect(animals).toHaveAttribute("aria-expanded", "false");
  await animals.click();
  await expect(animals).toHaveAttribute("aria-expanded", "true");
  await expect(main.getByRole("link", { name: /^Puppy or dog sale|^Puppy/ }).first()).toBeVisible();
  // The arrows move from tab to tab, and Enter opens the one they're on.
  await animals.press("ArrowDown");
  const next = page.locator(".book-tab button:focus");
  await expect(next).toHaveAttribute("aria-expanded", "false");
  await next.press("Enter");
  await expect(next).toHaveAttribute("aria-expanded", "true");
  await expect(animals).toHaveAttribute("aria-expanded", "false");
});

test("anyone can fill one in and take it away, and what they type stays in the tab", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const sent: string[] = [];
  page.on("request", (r) => {
    const all = decodeURIComponent(r.url()) + (r.postData() ?? "");
    if (all.includes("Harbor")) sent.push(r.url());
  });
  await page.goto("/legal-templates/mutual-nda");
  const form = page.getByRole("form", { name: /^Fill in the mutual/ });
  const paper = page.getByRole("article", { name: "Mutual nondisclosure agreement" });
  const first = form.getByLabel("First side", { exact: true });
  await expectHydrated(first);
  const count = form.getByText(/^\d+ of \d+ blanks$/);
  await expect(count).toHaveText(/^0 of/);

  await first.fill(FIRST);
  await expect(paper).toContainText(`It is between ${FIRST},`);
  await expect(count).toHaveText(/^1 of/);
  // A choice changes the words themselves.
  await expect(paper).toContainText("five years");
  await form.getByRole("radio", { name: "Two years after this ends" }).press("Space");
  await expect(paper).toContainText("two years");

  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download in Word" }).click()]);
  expect(file.suggestedFilename()).toBe("Mutual nondisclosure agreement.docx");
  const word = (await readFile(await file.path())).toString("utf8");
  expect(word.startsWith("PK")).toBe(true);
  expect(word).toContain("Harbor &amp; Pine LLC");
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText("Copied. Paste it anywhere.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`It is between ${FIRST},`);

  // On paper there's the document and nothing else.
  await page.emulateMedia({ media: "print" });
  await expect(paper).toBeVisible();
  await expect(form).toBeHidden();
  await expect(page.getByRole("banner")).toBeHidden();
  await expect(page.getByRole("complementary", { name: "In plain words" }).first()).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  // A reload loses nothing, and one press starts again.
  await page.reload();
  await expect(first).toHaveValue(FIRST);
  await expect(paper).toContainText("two years");
  await form.getByRole("button", { name: "Clear the blanks" }).click();
  await expect(first).toHaveValue("");
  await form.getByRole("button", { name: "Fill it with an example" }).click();
  await expect(paper).toContainText("Northbeam Labs, Inc.");
  expect(sent).toEqual([]);
});

/** Fills in the first blank of the mutual NDA and asks for it to be signed. */
async function sendIt(page: Page) {
  await page.goto("/legal-templates/mutual-nda");
  const first = page.getByRole("form", { name: /^Fill in the mutual/ }).getByLabel("First side", { exact: true });
  await expectHydrated(first);
  await first.fill(FIRST);
  await expect(page.getByText(/^1 of \d+ blanks$/)).toBeVisible();
  await page.getByRole("button", { name: /^Send it for signature/ }).click();
}

/** The firm's own editor, holding what was filled in. */
async function expectInTheEditor(page: Page) {
  await page.waitForURL(/\/agreements\/templates\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await expect(page.getByText(FIRST).first()).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("spector:first-template"))).toBeNull();
}

test("someone new keeps their answers through sign-up and setup, into their firm's editor", async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await sendIt(page);
  await page.waitForURL(/\/sign-up/);
  const submit = page.getByRole("button", { name: "Start free trial" });
  await expectHydrated(submit);
  await page.getByLabel("Your name").fill("Robin Vale");
  await page.getByLabel("Work email").fill(`robin.${Date.now()}@vale.example`);
  await submit.click();
  await page.waitForURL(/\/onboarding$/, { timeout: 120_000 });
  const next = page.getByRole("button", { name: "Continue" });
  await expectHydrated(next);
  await page.getByRole("radio", { name: /^Lawyer/ }).click();
  await next.click();
  await page.getByRole("radio", { name: /^My firm You/ }).click();
  await page.getByLabel("Firm name").fill("Vale & Orr LLP");
  await page.getByRole("radio", { name: /2 to 10/ }).click();
  const states = page.getByRole("combobox", { name: "States" });
  await states.click();
  await states.fill("New Jersey");
  await page.getByRole("option", { name: /New Jersey/ }).click();
  await page.getByRole("button", { name: "Business law" }).click();
  await next.click();
  await page.getByRole("button", { name: "Open my workspace" }).click();
  await expectInTheEditor(page);
  await expectAccessible(page);
  await context.close();
});

test.describe("someone already signed in", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("goes straight to the editor, and comes back to nothing left over", async ({ page }) => {
    await sendIt(page);
    await expectInTheEditor(page);
    await page.goto("/agreements/templates/from-library");
    await expect(page.getByRole("heading", { name: "There’s no template waiting" })).toBeVisible();
    await expectAccessible(page);
    // One that can't be found says so and keeps what was typed.
    await page.evaluate(() => sessionStorage.setItem("spector:first-template", JSON.stringify({ slug: "not-a-template", values: {} })));
    await page.reload();
    await expect(page.getByRole("heading", { name: "Your template wasn’t added" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("What you filled in is kept in this tab.");
    expect(await page.evaluate(() => sessionStorage.getItem("spector:first-template"))).toContain("not-a-template");
  });
});
