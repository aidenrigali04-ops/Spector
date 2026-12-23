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
  { path: "/product/meetings", h1: "Meeting notes that hold people to their word" },
  { path: "/product/messages", h1: "Law firm chat with a private line for every case" },
  { path: "/product/client-portal", h1: "A client portal they’ll actually use" },
  { path: "/product/security", h1: "Law firm security you can lean on" },
  { path: "/for/solo-lawyers", h1: "Practice software for the lawyer who does it all" },
  { path: "/for/small-firms", h1: "Law firm software that seats everyone" },
  { path: "/for/large-firms", h1: "Legal AI that knows its place" },
  { path: "/for/litigation", h1: "Litigation software that counts the days" },
  { path: "/for/family-law", h1: "Family law software for every other weekend" },
  { path: "/for/estate-planning", h1: "Estate planning software that knows who gets the piano" },
  { path: "/for/real-estate", h1: "Real estate law software, from the point of beginning" },
  { path: "/for/business-law", h1: "Business law software that closes the deal" },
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
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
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

test("The landing page's doors and the menu lead to each kind of practice", async ({ page }) => {
  await page.goto("/");
  const doors = page.getByRole("region", { name: "One workspace, whatever you practice" });
  await expect(doors.getByRole("link")).toHaveText(["Estate planning", "Litigation", "Real estate", "Business law", "Family law"]);
  const menu = page.getByRole("button", { name: "Use cases" });
  await expectHydrated(menu);
  await menu.click();
  await page.getByRole("banner").getByRole("link", { name: "Family law" }).click();
  await expect(page).toHaveURL(/\/for\/family-law$/);
});

test("Litigation: every date follows the day of service", async ({ page }) => {
  await page.goto("/for/litigation");
  const main = page.getByRole("main");
  const served = main.getByLabel("Client served on");
  await expectHydrated(served);
  await served.fill("2027-03-01");
  await expect(main.getByRole("status").first()).toHaveText("Answer due: Monday, March 22. Plan discovery: Friday, April 30. First disclosures: Friday, May 14. Scheduling order: Friday, May 21.");
  const file = page.waitForEvent("download");
  await main.getByRole("button", { name: "Add to my calendar" }).click();
  expect((await file).suggestedFilename()).toBe("first-90-days-from-2027-03-01.ics");
  await main.getByRole("radio", { name: "9 , requested, late" }).press("Space");
  await expect(main.getByText("Question 9", { exact: true })).toBeVisible();
  // The caption is typed once and stands on every paper.
  const papers = main.getByRole("region", { name: "Type the caption once. It’s on all five papers." });
  await papers.getByLabel("Plaintiff").fill("Marsh Bakery, Inc.");
  await expect(papers.getByText(/Marsh Bakery, Inc\./i)).not.toHaveCount(0);
  await expect(papers.getByText(/Harborline Foods, Inc\./i)).toHaveCount(0);
});

test("Family law: a night changes hands, and the schedule goes into the plan", async ({ page }) => {
  await page.goto("/for/family-law");
  const main = page.getByRole("main");
  const count = main.getByRole("status").first();
  const night = main.getByRole("button", { name: "Thursday, January 7, Noor" });
  await expectHydrated(night);
  await expect(count).toHaveText("255 nights with Noor, 110 with Adil.");
  await night.click();
  await expect(count).toHaveText("254 nights with Noor, 111 with Adil.");
  await main.getByRole("heading", { level: 1 }).hover();
  await main.getByRole("button", { name: "Undo" }).click();
  await expect(count).toHaveText("255 nights with Noor, 110 with Adil.");
  await main.getByLabel("The usual schedule").first().selectOption({ label: "Week on, week off" });
  await expect(count).not.toHaveText("255 nights with Noor, 110 with Adil.");
  await main.getByRole("link", { name: "Fill in the whole plan" }).click();
  await expect(page).toHaveURL(/\/legal-templates\/parenting-plan$/);
});

test("Estate planning: the will follows the tag, and every paper is searched for a name", async ({ page }) => {
  await page.goto("/for/estate-planning");
  const main = page.getByRole("main");
  const piano = main.getByRole("button", { name: /^The piano: June/ });
  await expectHydrated(piano);
  await piano.click();
  await expect(main.getByText("The will gives my piano to Theo Greer.")).toBeAttached();
  await main.getByLabel("Who gets my piano").selectOption({ label: "my brother, Peter Greer" });
  await expect(main.getByRole("button", { name: /^The piano: Peter/ })).toBeAttached();
  await main.getByRole("radio", { name: "Peter" }).press("Space");
  await expect(main.getByText("Yes, once, in the will.")).toBeVisible();
  await main.getByLabel("The state").selectOption({ label: "Texas" });
  await expect(main.getByLabel("The state")).toHaveValue(/.+/);
});

test("Real estate: a line that's too long misses the beginning, and the deed checker finds it", async ({ page }) => {
  await page.goto("/for/real-estate");
  const main = page.getByRole("main");
  const longer = main.getByRole("button", { name: "5 feet longer" });
  await expectHydrated(longer);
  await longer.click();
  await expect(main.getByText("It misses the beginning by 5.00 feet.")).toBeVisible();
  await main.getByRole("button", { name: "Put it back" }).click();
  await expect(main.getByText("It closes, with 1.11 acres inside.")).toBeVisible();
  const words = main.getByLabel("Legal description");
  await words.fill((await words.inputValue()).replace("213.83", "218.83"));
  await main.getByRole("button", { name: "Try 213.83 feet" }).click();
  await expect(main.getByText("It closes.", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "It came in" }).click();
  await expect(main.getByText("Two to go before the closing.")).toBeVisible();
  await main.getByRole("radio", { name: "How long is left?" }).press("Space");
  await expect(main.getByText("Tully Print and Northlight Yoga are both out within the year.")).toBeVisible();
  await main.getByRole("link", { name: "Put it in a deed" }).click();
  await expect(page).toHaveURL(/\/legal-templates\/warranty-deed$/);
});

test("Business law: the redline settles, the versions are compared, and each paper cuts the shares", async ({ page }) => {
  await page.goto("/for/business-law");
  const main = page.getByRole("main");
  const accept = main.getByRole("button", { name: "Accept" });
  await expectHydrated(accept);
  await main.getByLabel("Change “kills” to").fill("saves");
  await accept.click();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Business law software that saves the deal");
  // The button that accepted now undoes, and keeps the keyboard.
  await expect(main.getByRole("button", { name: "Undo" })).toBeFocused();
  await main.getByRole("button", { name: "Next change" }).click();
  await expect(main.getByText("A promise became a choice.")).toBeVisible();
  await main.getByRole("button", { name: "Compare your own" }).click();
  await main.getByLabel("What you sent").fill("The tenant shall pay rent on the first day of each month.");
  await main.getByLabel("What came back").fill("The tenant shall pay rent on the fifth day of each month.");
  await expect(main.getByText("1 change", { exact: false }).first()).toBeVisible();
  const cap = main.getByRole("slider", { name: "The new draft caps Tidewater’s liability at" });
  await cap.press("End");
  await expect(main.getByText(/^No\. That’s 12 months more than they’ve ever agreed to\./)).toBeVisible();
  await main.getByRole("button", { name: "Sign the next paper" }).click();
  await expect(main.getByText("The founders go from 81% to 64.8%.")).toBeVisible();
});

test("Meetings: a promise gets a name and a day, a page has one reader too many, and a call has its yeses", async ({ page }) => {
  await page.goto("/product/meetings");
  const main = page.getByRole("main");
  const write = main.getByRole("button", { name: "Write it down" });
  await expectHydrated(write);
  const field = main.getByLabel("Something somebody promised");
  await field.fill("Sam calls the bank soon");
  await expect(main.getByText("“Soon” isn’t a day. Which one?")).toBeVisible();
  await field.fill("Sam calls the bank tomorrow");
  await field.press("Enter");
  await expect(main.getByText(/^Written down\. Sam has until /)).toBeVisible();
  await expect(field).toHaveValue("");
  // The private block is for its writer, and the page is for the firm.
  await main.getByRole("radio", { name: "Client intake" }).press("Space");
  const sheet = main.getByRole("article", { name: "First call, Maya Chen" });
  await expect(sheet.getByText("Went quiet when I asked about the texts.")).toBeVisible();
  await main.getByRole("radio", { name: "Priya, on the matter" }).press("Space");
  await expect(sheet.locator(".note-only")).toHaveJSProperty("inert", true);
  await main.getByRole("radio", { name: "Maya, the client" }).press("Space");
  await expect(sheet.getByText("Maya can’t open this.")).toBeVisible();
  await expect(sheet.locator(".note-page")).toHaveJSProperty("inert", true);
  const minute = main.getByRole("slider", { name: "A minute of the call" });
  await minute.press("Home");
  await expect(main.getByText("The call has just begun. Nobody has agreed yet.")).toBeVisible();
  await minute.press("End");
  await expect(main.getByText("Marcus took it back at 2:29.")).toBeVisible();
  // In the sample firm the notes are laid out as the product lays them out.
  await main.getByRole("link", { name: "Open sample meetings" }).click();
  await page.getByRole("main").getByRole("link", { name: "Jordan Pike on settlement" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jordan Pike on settlement");
  await expect(page.getByRole("region", { name: "Private notes" })).toContainText("Only you can see this");
  await expect(page.getByRole("region", { name: "Action items" })).toContainText("Client’s promise");
});

test("Messages: words reach only the people on the line, a channel follows its matter, and a deletion leaves its line", async ({ page }) => {
  await page.goto("/product/messages");
  const main = page.getByRole("main");
  const send = main.getByRole("button", { name: "Send", exact: true });
  await expectHydrated(send);
  await main.getByLabel("Which line").selectOption({ label: "Chen custody" });
  await expect(main.getByText("Priya and Theo are on this line. Dana and Lee aren’t, and can’t tell there is one.")).toBeVisible();
  await main.getByLabel("What to say").fill("Maya signed it");
  await send.click();
  await expect(main.getByText("Priya and Theo have it. Dana and Lee don’t know there’s a line.")).toBeVisible({ timeout: 10_000 });
  const heard = main.locator(".wire-got.is-in");
  await expect(heard).toHaveText(["Maya signed it", "Maya signed it"]);

  await main.getByLabel("Name of matter 2").fill("Chen appeal, José’s part");
  await expect(main.getByText("#chen-appeal-jose-s-part")).toBeVisible();
  await main.getByRole("button", { name: "Close Okafor v. Northline" }).click();
  await expect(main.getByRole("button", { name: "Reopen Okafor v. Northline" })).toBeVisible();
  await main.getByRole("button", { name: "Open a matter" }).click();
  await expect(main.getByLabel("Name of matter 5")).toBeFocused();
  await page.keyboard.type("Marsh estate");
  // Two matters by one name: the second channel takes the matter's number.
  await expect(main.getByText(/^#marsh-estate-\d+-001$/)).toBeVisible();

  await main.getByRole("button", { name: "Edit" }).click();
  const mine = main.getByLabel("Change your message");
  await expect(mine).toBeFocused();
  await mine.fill("They’ll pay $16,800.");
  await mine.press("Enter");
  await expect(main.getByText("(edited)")).toBeVisible();
  await main.getByRole("button", { name: "Delete" }).click();
  await expect(main.getByText("This message was deleted.")).toBeVisible();
  const copy = main.locator(".tape li");
  await expect(copy).toHaveCount(3);
  await expect(copy.first()).toContainText("You deleted it");
  await expect(copy.last()).toContainText("They’ll pay $18,000.");
  await expect(main.getByRole("button", { name: "Start over" })).toBeFocused();
});
