import { expect, test } from "@playwright/test";
import { zip } from "../src/components/site/templates/word";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * The public site's standalone pages (S14 on): each opens for a visitor with its own title, address, share picture
 * and structured data, passes the accessibility check on a computer and a phone, and its hands-on part works without
 * an account.
 */
const PAGES = [
  { path: "/pricing", h1: "Everything in Spector is $195 a month. The first week is free.", faq: "#faq summary" },
  { path: "/contact", h1: "Write to us. A person writes back.", faq: "" },
  { path: "/check-a-lawyer", h1: "Is your lawyer really a lawyer?", faq: "" },
  { path: "/citation-checker", h1: "A free legal citation checker that goes to the shelf", faq: "#questions dt" },
  { path: "/find-a-lawyer/family", h1: "Find a family lawyer", faq: "" },
  { path: "/find-a-lawyer/personal-injury", h1: "Find a personal injury lawyer", faq: "" },
  { path: "/find-a-lawyer/criminal-defense", h1: "Find a criminal defense lawyer", faq: "" },
  { path: "/find-a-lawyer/immigration/new-jersey", h1: "Find an immigration lawyer in New Jersey", faq: "" },
  { path: "/help", h1: "How do I use Spector?", faq: ".help-trouble summary" },
  { path: "/help/get-an-agreement-signed", h1: "How do I get an agreement signed?", faq: "" },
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
      for (const q of questions) await expect(page.locator(faq).filter({ hasText: q.name })).toHaveCount(1);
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

/** What our server says is in each volume the next two tests ask for. */
const VOLUMES: Record<string, { first: number; last: number; name: string; full: string; year: number; court: string; also: string[] }[]> = {
  "us/347": [{ first: 483, last: 496, name: "Brown v. Board of Education", full: "", year: 1954, court: "U.S.", also: ["74 S. Ct. 686"] }],
  "f3d/925": [
    { first: 1000, last: 1022, name: "Sierra Club, Inc. v. U.S. Fish & Wildlife Serv.", full: "", year: 2019, court: "9th Cir.", also: [] },
    { first: 1291, last: 1349, name: "J.D. v. Azar", full: "", year: 2019, court: "D.C. Cir.", also: [] },
  ],
};

test("Citation checker: one citation, with nothing but the volume asked for", async ({ page }) => {
  const asked: string[] = [];
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  await page.route("**/api/citations/**", (route) => {
    const which = new URL(route.request().url()).pathname.replace("/api/citations/", "");
    asked.push(which);
    return VOLUMES[which] ? route.fulfill({ json: { complete: true, cases: VOLUMES[which] } }) : route.fulfill({ status: 404, json: { error: "not_found" } });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/citation-checker");
  const main = page.getByRole("main");
  const answer = main.locator("#cite-answer");
  const box = main.getByLabel("A case citation");
  const check = main.getByRole("button", { name: "Check", exact: true });
  await expectHydrated(check);
  // It opens on an invented citation from a real filing, and says whose page that is.
  await expect(answer).toContainText("Page 1339 is inside J.D. v. Azar (D.C. Cir. 2019), pages 1291 to 1349.");
  await expect(answer.getByRole("link", { name: "A chatbot made it up" })).toHaveAttribute("href", /nhd\.uscourts\.gov/);
  expect(asked).toEqual([]);

  await box.fill("Brown v. Board of Education, 347 U.S. 483 (1954)");
  await box.press("Enter");
  await expect(answer).toContainText("It’s there: Brown v. Board of Education (1954).");
  await expect(answer.getByRole("link", { name: "Open it on CourtListener" })).toHaveAttribute("href", "https://www.courtlistener.com/c/U.S./347/483/");
  expect(asked).toEqual(["us/347"]);

  // The same volume isn't asked for twice, and a year that doesn't fit is a correction.
  await box.fill("Brown v. Board of Education, 347 U.S. 483 (1964)");
  await check.click();
  await expect(answer).toContainText("Harvard’s copy dates it 1954, not 1964.");
  expect(asked).toEqual(["us/347"]);

  await box.fill("Roe v. Doe, 1204 F.3d 88 (2d Cir. 2021)");
  await check.click();
  await expect(answer).toContainText("F.3d stopped at volume 999, in 2021. There is no volume 1204.");
  await expect(answer.getByRole("link")).toHaveText("Search for the name");
  await box.fill("Brown v. Board");
  await check.click();
  await expect(answer).toHaveText("That’s a name. Add where it’s printed: 410 U.S. 113.");
  await expectAccessible(page);
  // The names never left the browser.
  expect(sent.filter((r) => /Brown|Board(?!er)|1204/.test(decodeURIComponent(r)))).toEqual([]);
});

test("Citation checker: a whole brief, pasted or opened from Word, then printed", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));
  await page.route("**/api/citations/**", (route) => {
    const which = new URL(route.request().url()).pathname.replace("/api/citations/", "");
    return VOLUMES[which] ? route.fulfill({ json: { complete: true, cases: VOLUMES[which] } }) : route.fulfill({ status: 404, json: { error: "not_found" } });
  });
  await page.addInitScript(() => {
    window.print = () => document.documentElement.setAttribute("data-printed", document.body.className);
  });
  // The pen strokes are drawn as they're scrolled to, so without this some would never finish.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/citation-checker");
  const brief = page.getByRole("main").locator("#brief");
  const paste = brief.getByRole("button", { name: "Paste your brief" });
  await expectHydrated(paste);
  await expect(brief.getByRole("status")).toHaveText("Of 6 citations, 3 aren’t where the brief says, 1 needs a correction, 1 is for you to look up and 1 is right.");

  await paste.click();
  await brief.getByLabel("Your brief").fill("The Marlowe estate relies on Brown v. Board of Education, 347 U.S. 483, 495 (1954). See also Marlowe v. Finch Airways, 925 F.3d 1300 (11th Cir. 2019).");
  await brief.getByRole("button", { name: "Check it" }).click();
  await expect(brief.getByRole("status")).toHaveText("Of 2 citations, 1 isn’t where the brief says and 1 is right.");
  await expect(brief.getByRole("listitem").filter({ hasText: "Marlowe v. Finch Airways" })).toContainText("Page 1300 is inside J.D. v. Azar (D.C. Cir. 2019), pages 1291 to 1349.");
  await expectAccessible(page);

  await brief.locator("input[type=file]").setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await expect(brief.getByRole("alert")).toHaveText("We can’t open a PDF here. Select its text, copy it and paste it.");
  const words = '<w:p><w:r><w:t xml:space="preserve">Schools may not be separate. </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>Brown v. Board of Education</w:t></w:r><w:r><w:t>, 347 U.S. 483 (1954).</w:t></w:r></w:p>';
  const file = zip({ "word/document.xml": `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${words}</w:body></w:document>` });
  await brief.locator("input[type=file]").setInputFiles({ name: "Reply brief.docx", mimeType: "application/octet-stream", buffer: Buffer.from(file) });
  await expect(brief.getByRole("status")).toHaveText("The one citation is right.");
  await expect(brief.getByRole("alert")).toHaveCount(0);

  await brief.getByRole("button", { name: "Print the list" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-printed", /is-printing-cites/);
  await page.emulateMedia({ media: "print" });
  const list = page.getByRole("heading", { name: "Citations checked: Reply brief.docx" });
  await expect(list).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
  expect(sent.filter((r) => /Marlowe|Finch|Schools/.test(decodeURIComponent(r)))).toEqual([]);
});

test("Citation checker: the slider shows a year's volumes", async ({ page }) => {
  await page.goto("/citation-checker");
  const main = page.getByRole("main");
  const slider = main.getByRole("slider");
  await expectHydrated(slider);
  await expect(main.getByRole("heading", { name: "Which volumes came out in 1987?" })).toBeVisible();
  await slider.press("ArrowRight");
  await expect(main.getByRole("heading", { name: "Which volumes came out in 1988?" })).toBeVisible();
  await slider.press("Home");
  await expect(main.getByRole("heading", { name: "Which volumes came out in 1942?" })).toBeVisible();
  const federal = main.locator(".year-case").getByRole("listitem");
  await expect(federal.filter({ hasText: "F.3d" })).toHaveCount(0);
  await slider.press("End");
  await expect(federal.filter({ hasText: "F.3d" })).toHaveCount(1);
});

test("Help: finish the question and the answer opens on the product's own screen", async ({ page }) => {
  await page.goto("/help");
  const ask = page.getByRole("searchbox", { name: "What you’re trying to do" });
  await expectHydrated(ask);
  const answers = page.getByRole("list", { name: "Answers" });
  await ask.fill("track changes");
  await expect(answers.getByRole("link").first()).toContainText("Suggest a change without changing the text");
  // Down and up go through the answers and back to the question.
  await ask.press("ArrowDown");
  await expect(answers.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(ask).toBeFocused();
  await ask.fill("xylophone");
  await expect(page.getByText("Nothing here answers that yet.")).toBeVisible();
  await expectAccessible(page);
  await ask.fill("my client needs to sign");
  await ask.press("Enter");
  await expect(page).toHaveURL(/\/help\/get-an-agreement-signed$/);

  // The button on the screen goes on to the next step, as it would in the product.
  const steps = page.getByRole("list").filter({ has: page.locator('[aria-current="step"]') });
  const step = (n: number) => steps.getByRole("button").nth(n);
  await expect(step(0)).toHaveAttribute("aria-current", "step");
  const next = page.getByRole("button", { name: /^Next: / });
  await expectHydrated(next);
  await next.click();
  await expect(step(1)).toHaveAttribute("aria-current", "step");
  await step(3).click();
  await expect(step(3)).toHaveAttribute("aria-current", "step");
  await expectAccessible(page);
});

test("An address nobody made is a real 404", async ({ request }) => {
  for (const path of ["/help/fly-a-kite", "/find-a-lawyer/family/atlantis", "/find-a-lawyer/plumbing/new-york", "/templates/nothing-here", "/blog/nothing-here"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  // A real one beside each of the first three still opens.
  for (const path of ["/help/open-a-matter", "/find-a-lawyer/family/new-york", "/find-a-lawyer/immigration/new-jersey"]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
  // A person's page has begun before Spector knows whether there is one, so it says so and stays out of search.
  for (const path of ["/lawyers/nobody-here", "/firms/nobody-here", "/interns/nobody-here"]) {
    const html = await (await request.get(path)).text();
    expect(html, path).toContain("Page not found");
    expect(html, path).toMatch(/<meta name="robots" content="noindex/);
  }
});
