import { expect, test } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public site's standalone pages (S14 on): each opens for a visitor with its own title, address, share picture
 * and structured data, passes the accessibility check on a computer and a phone, and its hands-on part works without
 * an account.
 */
const PAGES = [
  { path: "/pricing", h1: "Everything in Spector is $195 a month. The first week is free.", faq: true },
  { path: "/contact", h1: "Write to us. A person writes back.", faq: false },
  { path: "/check-a-lawyer", h1: "Is your lawyer really a lawyer?", faq: false },
  { path: "/find-a-lawyer/family", h1: "Find a family lawyer", faq: false },
  { path: "/find-a-lawyer/personal-injury", h1: "Find a personal injury lawyer", faq: false },
  { path: "/find-a-lawyer/criminal-defense", h1: "Find a criminal defense lawyer", faq: false },
  { path: "/find-a-lawyer/immigration/new-jersey", h1: "Find an immigration lawyer in New Jersey", faq: false },
];

for (const { path, h1, faq } of PAGES) {
  test(`${path} can be found, shared and read by everyone`, async ({ browser, request }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const image = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect((await request.get(new URL(image!).pathname)).ok()).toBe(true);
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!) as { "@graph": { "@type": string; mainEntity?: { name: string }[] }[] };
    expect(data["@graph"].some((x) => x["@type"] === "BreadcrumbList")).toBe(true);
    if (faq) {
      const questions = data["@graph"].find((x) => x["@type"] === "FAQPage")!.mainEntity!;
      // What search engines are told is what the page says.
      for (const q of questions) await expect(page.locator("#faq summary").filter({ hasText: q.name })).toHaveCount(1);
    }
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await context.close();
  });
}

test("Pricing: the visitor's own rate says when the month is paid for", async ({ page }) => {
  await page.goto("/pricing");
  const main = page.getByRole("main");
  const rate = main.getByRole("slider", { name: /Your hourly rate/ });
  await expectHydrated(rate);
  await expect(main.getByRole("heading", { name: "Paid for by 9:34 on the first morning." })).toBeVisible();
  // $195 at $100 an hour is 117 minutes.
  await rate.press("Home");
  await expect(main.getByRole("heading", { name: "Paid for by 10:57 on the first morning." })).toBeVisible();
  await expect(rate).toHaveAttribute("aria-valuetext", "$100 an hour: paid for in an hour and 57 minutes");
  // Everything links to the part's own page, and a firm can ask for its price without leaving.
  await expect(main.getByRole("link", { name: /^Agreements/ })).toHaveAttribute("href", "/product/agreements");
  await main.getByRole("button", { name: "Talk to us" }).first().click();
  await expect(page.getByRole("dialog", { name: "Talk to us about the Firm plan" })).toBeVisible();
});

test("Contact: a letter says what's missing, then reaches Spector's staff", async ({ page }) => {
  await page.goto("/contact?about=problem");
  const main = page.getByRole("main");
  const send = main.getByRole("button", { name: "Send letter" });
  await expectHydrated(send);
  // Whoever linked here chose the subject.
  await expect(main.getByLabel("What it’s about")).toHaveValue("problem");
  await send.click();
  const wrong = main.getByRole("alert");
  await expect(wrong).toHaveText("Fill in your name. Write a line or two, so we know how to help. Fill in your email, so we can write back.");
  await expect(main.getByLabel("Your name")).toBeFocused();
  await expectAccessible(page);
  const email = `lena.${Date.now()}@orchardlaw.example`;
  await main.getByLabel("Your name").fill("Lena Orchard");
  await main.getByLabel("Your message").fill("The export stops at 200 clients.");
  await main.getByLabel("Your email").fill("lena@orchardlaw");
  await expect(wrong).toHaveText("Check your email address.");
  await main.getByLabel("Your email").fill(email);
  await send.click();

  // The words change as soon as it's saved; the envelope follows and stays as the receipt.
  const title = page.getByRole("heading", { level: 1, name: "It’s on its way." });
  await expect(title).toBeFocused();
  await expect(main.getByText(`We’ll reply to ${email}`)).toBeVisible();
  await expect(main.getByText("About something that isn’t working")).toBeVisible();
  await expect(main.getByRole("form", { name: "Your letter to Spector" })).toHaveCount(0);
  await expectAccessible(page);
  await main.getByRole("button", { name: "Write another letter" }).click();
  await expect(main.getByLabel("Your name")).toHaveValue("Lena Orchard");
  await expect(main.getByLabel("Your message")).toHaveValue("");

  await page.goto("/internal/inquiries");
  const row = page.getByRole("row", { name: new RegExp(email.replace(/\./g, "\\.")) });
  await expect(row).toContainText("something that isn’t working");
  await expect(row).toContainText("The export stops at 200 clients.");
});

test("Check a lawyer: a name and a state open that state's own record", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read"], reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  // The states' own sites stay out of it.
  await context.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => route.fulfill({ contentType: "text/html", body: "A state's site" }));
  const page = await context.newPage();
  await page.goto("/check-a-lawyer");
  const look = page.getByRole("search", { name: "Look a lawyer up in their state’s record" });
  const state = look.getByLabel("State");
  const name = look.getByLabel("Lawyer’s name");
  await expectHydrated(state);

  // Every block on the map answers a press in its middle, at the widths where the floor once took some of them.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const blocks = page.getByRole("radiogroup", { name: "Pick a state on the map" }).locator("label");
    await expect(blocks).toHaveCount(51);
    for (const block of await blocks.all()) {
      const code = await block.locator("input").inputValue();
      await block.click();
      await expect(state).toHaveValue(code);
    }
  }

  await state.selectOption("NY");
  await expect(page.getByRole("radio", { name: "NY New York" })).toBeChecked();
  await expect(page.getByText("Opens the New York record.")).toBeVisible();
  await name.fill("Elena Park");
  const [record] = await Promise.all([context.waitForEvent("page"), name.press("Enter")]);
  expect(new URL(record.url()).hostname).toBe("iapps.courts.state.ny.us");
  await record.close();
  await page.bringToFront();
  await expect(page.getByText("We copied the name. Paste it there, then look for “Active”.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Elena Park");

  // Two states' records can't be searched like the rest, and the button says so.
  await state.selectOption("VT");
  await expect(look.getByRole("link", { name: "Open the list in Vermont, in a new tab" })).toBeVisible();
  await state.selectOption("NH");
  await expect(look.getByRole("link", { name: "Ask the bar in New Hampshire, in a new tab" })).toBeVisible();
  await expect(page.getByText("Only members can search the New Hampshire directory.")).toBeVisible();

  // Spector's own check, by hand.
  const main = page.getByRole("main");
  await main.getByText("Two digits are swapped").click();
  await expect(main.getByRole("heading", { name: "The number is off." })).toBeVisible();
  await expect(main.getByText("Different number")).toBeVisible();
  await main.getByText("The license is suspended").click();
  await expect(main.getByRole("heading", { name: "The record says Suspended." })).toBeVisible();

  // The last card searches the state picked at the top, and the list has a link for every state.
  await expect(main.getByRole("combobox", { name: "State" }).last()).toHaveValue("NH");
  await main.getByText("Every state’s record, as a list").click();
  await expect(main.getByRole("region", { name: "Every state’s record" }).getByRole("link")).toHaveCount(51);
  await context.close();
});

test("Find a lawyer: the folder fills, and the state goes along to the search", async ({ page }) => {
  await page.goto("/lawyers");
  // The directory leads to a page for every kind.
  const drawer = page.getByRole("navigation", { name: "What each kind of lawyer is for" });
  await expect(drawer.getByRole("listitem")).toHaveCount(12);
  await drawer.getByRole("link", { name: "Family law" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Find a family lawyer" })).toBeVisible();

  const main = page.getByRole("main");
  const folder = main.getByRole("group", { name: "Bring these to the first meeting" });
  const lines = folder.getByRole("checkbox");
  await expect(lines).toHaveCount(5);
  await expectHydrated(folder.getByRole("button", { name: "Print the list" }));
  const ready = main.getByText("That’s all of it. You’re ready.");
  await expect(ready).toBeHidden();
  // A line, a key, and the paper itself all do the same.
  await folder.getByText("Marriage certificate").click();
  await expect(lines.nth(0)).toBeChecked();
  await lines.nth(1).press("Space");
  await expect(lines.nth(1)).toBeChecked();
  await main.locator('[data-paper="2"]').click({ position: { x: 150, y: 60 } });
  await expect(lines.nth(2)).toBeChecked();
  await expect(ready).toBeHidden();
  for (const name of ["Your last two tax returns", "A page of dates"]) await folder.getByText(name, { exact: true }).click();
  await expect(ready).toBeVisible();

  await main.getByRole("combobox", { name: "Where your case is" }).selectOption("NJ");
  await main.getByRole("button", { name: "See family lawyers" }).click();
  await expect(page).toHaveURL(/\/lawyers\?area=family&state=NJ$/);
  await expect(page.getByRole("heading", { name: /^\d+ family lawyers? admitted in New Jersey$/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "What to bring to a family lawyer, what it costs and what to ask" })).toHaveAttribute("href", "/find-a-lawyer/family");
});

test("Find a lawyer: how long there is, what it costs, and the sheet to print", async ({ page }) => {
  await page.goto("/find-a-lawyer/family");
  const main = page.getByRole("main");
  const wait = main.getByRole("slider", { name: "If you start today" });
  await expectHydrated(wait);
  await expect(main.getByRole("heading", { name: "How long you have: 30 days" })).toBeAttached();
  await wait.press("ArrowRight");
  const waited = main.getByRole("slider", { name: "If you wait 1 day" });
  await expect(waited).toHaveAttribute("aria-valuetext", "1 day, 29 days left");
  await waited.press("End");
  await expect(main.getByRole("slider", { name: "If you wait 30 days" })).toHaveAttribute("aria-valuetext", "30 days, too late");
  await expect(main.getByText("Too late.")).toBeVisible();

  // Twenty minutes is billed as twenty-four, at $300 an hour.
  const costs = main.getByRole("region", { name: "What it costs, and how they charge." });
  await expect(costs.getByText("$120")).toBeVisible();
  await costs.getByText("Money up front").click();
  await expect(costs.getByText("$2,100")).toBeVisible();
  await costs.getByText("One price", { exact: true }).click();
  await costs.getByRole("checkbox", { name: "The court’s or the government’s own fee" }).check();
  await expect(costs.getByText("$2,200")).toBeVisible();

  // On paper there's the sheet and nothing else.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "First meeting with a family lawyer" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Find a family lawyer" })).toBeHidden();
  await expect(page.getByRole("banner")).toBeHidden();
  await expect(page.getByRole("contentinfo")).toBeHidden();
});

test("Find a lawyer: a state's page points at that state, and a made-up one isn't there", async ({ page }) => {
  await page.goto("/find-a-lawyer/family/new-york");
  const main = page.getByRole("main");
  await expect(main.getByRole("combobox", { name: "Where your case is" })).toHaveValue("NY");
  await expect(main.getByRole("region", { name: "Family lawyers in New York." }).getByRole("link", { name: "Elena Park" })).toBeVisible();
  await expect(main.getByRole("link", { name: /^Open New York’s record/ })).toHaveAttribute("href", /courts\.state\.ny\.us/);
  // The other kinds stay in the state.
  await main.getByRole("navigation", { name: "Other kinds of lawyer" }).getByRole("link", { name: /^Bankruptcy/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Find a bankruptcy lawyer in New York" })).toBeVisible();
  await expect(main.getByText("Nobody’s listed for bankruptcy in New York yet.")).toBeVisible();
  await expect(main.getByRole("link", { name: "Find legal aid near you" })).toBeVisible();
  for (const path of ["/find-a-lawyer/astrology", "/find-a-lawyer/family/atlantis"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Find a");
  }
});
