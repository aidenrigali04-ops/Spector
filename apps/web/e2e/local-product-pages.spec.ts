import { expect, test } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public product pages (S9): each opens for a visitor with its own title, address, share picture and structured
 * data, passes the accessibility check on a computer and a phone, and its hands-on parts work without an account.
 */
const PAGES = [
  { path: "/product/verify", h1: "Cite checking that reads the opinion" },
  { path: "/product/docs", h1: "The document editor built for law" },
  { path: "/product/agreements", h1: "Engagement letters, signed" },
  { path: "/product/clients", h1: "Client intake that checks conflicts first" },
  { path: "/product/calendar", h1: "The legal calendar that’s checked twice" },
  { path: "/product/invoices", h1: "Legal time tracking that ends in an invoice" },
  { path: "/product/matters", h1: "Matter management without the digging" },
  { path: "/product/client-portal", h1: "A client portal they’ll actually use" },
  { path: "/product/security", h1: "Law firm security you can lean on" },
  { path: "/for/solo-lawyers", h1: "Practice software for the lawyer who does it all" },
  { path: "/for/small-firms", h1: "Law firm software that seats everyone" },
  { path: "/for/large-firms", h1: "Legal AI that knows its place" },
];

for (const { path, h1 } of PAGES) {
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
    const faq = data["@graph"].find((x) => x["@type"] === "FAQPage")!.mainEntity!;
    // What search engines are told is what the page says.
    for (const q of faq) await expect(page.locator("#faq summary").filter({ hasText: q.name })).toHaveCount(1);
    await expectAccessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
    await context.close();
  });
}

test("Verify: the visitor corrects the quotation and reads each check", async ({ page }) => {
  await page.goto("/product/verify");
  const main = page.getByRole("main");
  const fix = main.getByRole("button", { name: "Use the opinion’s word" });
  await expectHydrated(fix);
  await fix.click();
  await expect(main.getByText("The quotation matches.")).toBeVisible();
  await main.getByRole("button", { name: "Pin cite" }).click();
  await expect(main.getByText("The passage is on page 52.")).toBeVisible();
});

test("Docs: edits settle, and moving a clause renumbers the rest", async ({ page }) => {
  await page.goto("/product/docs");
  const main = page.getByRole("main");
  const accept = main.getByRole("button", { name: "Accept Priya Shah’s edit" });
  await expectHydrated(accept);
  await accept.click();
  await expect(main.getByText("1 suggested edit", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Move Renewal up" }).click();
  await expect(main.getByText("Renewal is now section 3.")).toBeVisible();
  await main.getByRole("button", { name: "Delete Term" }).click();
  await expect(main.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Rent", exact: true }) })).toContainText("1.1");
  const version = main.getByRole("slider", { name: "Version" });
  await version.press("Home");
  await expect(version).toHaveAttribute("aria-valuetext", /First draft/);
});

test("Agreements: a changed fee no longer matches what was signed", async ({ page }) => {
  await page.goto("/product/agreements");
  const main = page.getByRole("main");
  const name = main.getByLabel("Your name");
  await expectHydrated(name);
  await name.fill("Robin Vale");
  await main.getByRole("button", { name: "Finish signing" }).click();
  await expect(main.getByText(/^Robin Vale, signed /)).toBeVisible();
  await expect(main.getByText("This is exactly what was signed.")).toBeVisible();
  await main.getByRole("button", { name: "Change the fee to $45,000" }).click();
  await expect(main.getByText("This isn’t what was signed.")).toBeVisible();
});

test("Clients: the conflict check finds a name without its accents, and the matter waits for both", async ({ page }) => {
  await page.goto("/product/clients");
  const main = page.getByRole("main");
  const field = main.getByLabel("A name to check");
  await expectHydrated(field);
  await field.fill("jose pena");
  await expect(main.getByText("José Peña")).toBeVisible();
  await field.fill("Someone Else");
  await expect(main.getByText(/^Nothing found/)).toBeVisible();
  const open = main.getByRole("button", { name: "Open the matter" });
  await main.getByRole("switch", { name: /Conflicts cleared/ }).click();
  await open.click();
  await expect(main.getByText("The engagement letter isn’t signed.")).toBeVisible();
  await main.getByRole("switch", { name: /Engagement letter signed/ }).click();
  await open.click();
  await expect(main.getByText(/^It’s open/)).toBeVisible();
});

test("Calendar: the dates follow the trigger, off weekends, and the preparer can't confirm", async ({ page }) => {
  await page.goto("/product/calendar");
  const main = page.getByRole("main");
  const day = main.getByRole("button", { name: /^Served on Friday, 8/ });
  await expectHydrated(day);
  await day.click();
  await expect(main.getByText("Fri, Jan 22")).toBeVisible();
  // Thirty days after January 8 is Sunday, February 7.
  await expect(main.getByText("Mon, Feb 8Day 30 is a Sunday")).toBeVisible();
  await main.getByRole("button", { name: "Confirm as Priya" }).click();
  await expect(main.getByText(/it has to be another attorney/)).toBeVisible();
  await main.getByRole("button", { name: "Confirm as Dana" }).click();
  await expect(main.getByText("Confirmed by Dana Hale")).toBeVisible();
  await expect(main.getByText("Busy", { exact: true })).toHaveCount(0);
  await main.getByRole("button", { name: "As Theo" }).click();
  await expect(main.getByText("Busy", { exact: true })).toHaveCount(3);
  await expect(main.getByText("Ellis hearing")).toHaveCount(0);
});

test("Invoices: time rounds up to a tenth, and a final invoice keeps its lines", async ({ page }) => {
  await page.goto("/product/invoices");
  const main = page.getByRole("main");
  const call = main.getByRole("slider", { name: "Length of the call in minutes" });
  await expectHydrated(call);
  await call.fill("13");
  await expect(call).toHaveAttribute("aria-valuetext", "13 minutes, billed as 0.3 hours");
  await main.getByRole("button", { name: "Add “Filing fee, with receipt”" }).click();
  const invoice = main.getByRole("article", { name: "The invoice" });
  await expect(invoice).toContainText("$855.00");
  await main.getByRole("button", { name: "Approve as Dana" }).click();
  await expect(invoice).toContainText("HO-2026-0421");
  await invoice.getByRole("button", { name: "Take off “Filing fee, with receipt”" }).click();
  await expect(main.getByText(/its lines can’t change/)).toBeVisible();
  await expect(invoice).toContainText("$855.00");
});

test("Matters: folders open by key, and an answer comes with its page", async ({ page }) => {
  await page.goto("/product/matters");
  const main = page.getByRole("main");
  const people = main.getByRole("tab", { name: "People" });
  await expectHydrated(people);
  await people.focus();
  await page.keyboard.press("ArrowRight");
  await expect(main.getByRole("tab", { name: "Papers" })).toBeFocused();
  await expect(main.getByRole("tabpanel")).toContainText("Reply brief, draft 3");
  await main.getByRole("button", { name: "How much did the rent go up?" }).click();
  await expect(main.getByText("Notice of renewal, April 2, page 1")).toBeVisible();
});

test("Client portal: the visitor's firm is on every screen", async ({ page }) => {
  await page.goto("/product/client-portal");
  const main = page.getByRole("main");
  const name = main.getByLabel("Your firm’s name");
  await expectHydrated(name);
  await name.fill("Marrow & Lisle");
  await main.getByRole("button", { name: "11:30" }).click();
  await expect(main.getByText("Thursday at 11:30, for 30 minutes")).toBeVisible();
  await main.getByRole("button", { name: "Next step" }).click();
  await main.getByRole("button", { name: "Next step" }).click();
  await expect(main.getByText("Marrow & Lisle has signed too.")).toBeVisible();
  await expect(main.getByRole("button", { name: "Next step" })).toBeDisabled();
});

test("Security: the wall changes what the other desk finds", async ({ page }) => {
  await page.goto("/product/security");
  const main = page.getByRole("main");
  const wall = main.getByRole("button", { name: "Take the wall down" });
  await expectHydrated(wall);
  await expect(main.getByText("Letter to Harbor Point", { exact: true })).toHaveCount(1);
  await wall.click();
  await expect(main.getByText("Letter to Harbor Point", { exact: true })).toHaveCount(2);
  await main.getByRole("button", { name: "Only Spector" }).click();
  await expect(main.getByText("Exported the client list, 214 names")).toBeHidden();
});

test("The firm pages: each job, seat and viewer changes what's shown", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto("/for/solo-lawyers");
  const job = main.getByRole("button", { name: /Bookkeeper/ });
  await expectHydrated(job);
  await job.click();
  await expect(main.getByText("You approve it, send it and take the payment.")).toBeVisible();
  await page.goto("/for/small-firms");
  const theo = main.getByRole("button", { name: /Theo/ });
  await expectHydrated(theo);
  await theo.click();
  await expect(main.getByText("For Theo, this matter doesn’t exist.", { exact: false })).toBeVisible();
  await page.goto("/for/large-firms");
  const partner = main.getByRole("button", { name: "Managing partner" });
  await expectHydrated(partner);
  await expect(main.getByText("442")).toBeVisible();
  await partner.click();
  await expect(main.getByText("Every matter answers.", { exact: false })).toBeVisible();
});
