import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { ACQUISITION, BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber, RIDGEWAY } from "./docs-support";
import { checkerRunning, choose, PHONE, plant, sentTo, sidewaysScroll, signInHere, staffPage, stubPhoto, unfile } from "./portal-support";

/*
 * The client portal, slice 5: Phase 3's done-when list, walked on local mode's seeded firm as two of its clients,
 * Marcus Hale at Bellhaven and Elena Voss at Ridgeway, and as a stranger.
 *
 * - A client sees nothing from another client and nothing from private notes.
 * - An expired or forwarded link reveals nothing.
 * - A poor image stays pending until staff accept it.
 * - An inquiry that matches an existing client is flagged for staff, never merged automatically.
 *
 * "Nothing" is looked for in everything the server sent the browser, not only in what the page shows. Then every page a
 * client can meet, on the narrowest phone, with axe. What each screen does is walked in local-client-portal and
 * local-portal-request; the rules behind them are proven in packages/db/test/portal-accounts and portal-requests.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const FIRM = "Marrow & Lisle LLP";
const run = Date.now().toString(36);
const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

const MARCUS = { name: "Marcus Hale", email: "marcus.hale@example.com", password: "cedar-anchor-64", client: BELLHAVEN, matter: CONTRACT };
const ELENA = { name: "Elena Voss", email: "elena.voss@example.com", password: "granite-kite-58", client: RIDGEWAY, matter: ACQUISITION };
type Client = typeof MARCUS | typeof ELENA;

/** What each was told and asked, and what the firm wrote about their matter that isn't for them. */
const said = {
  told: { Marcus: `The judge set the hearing for March 3 (${run}).`, Elena: `The seller answered the first round of questions (${run}).` },
  /** Who leads each one's matter. */
  lawyer: { Marcus: "Sam Reyes", Elena: "Dana Okafor" },
  asked: { Marcus: `Pay stubs ${run}`, Elena: `Board minutes ${run}` },
  example: { Marcus: `One for each time you were paid (${run})`, Elena: `Signed by the secretary (${run})` },
  notes: { Marcus: `Marcus sounded unsure of the delivery dates (${run})`, Elena: `Elena may walk away over the indemnity (${run})` },
  drafts: { Marcus: `Draft: we may lose the motion (${run})`, Elena: `Draft: the price could still move (${run})` },
  emailed: { Marcus: `Emailed: our invoice for November (${run})`, Elena: `Emailed: our invoice for October (${run})` },
};
const first = (c: Client) => c.name.split(" ")[0] as "Marcus" | "Elena";
/** Nobody but the firm reads these, whoever's matter they're about. */
const FIRMS_OWN = [...Object.values(said.notes), ...Object.values(said.drafts), ...Object.values(said.emailed)];
/** Everything that would say who a client is, or what the firm does for them. */
const about = (c: Client) => [c.name, c.email, c.client, c.matter.name, said.told[first(c)], said.asked[first(c)], said.example[first(c)]];

let home = "";
const link = { Marcus: "", Elena: "" };
const request = { Marcus: "", Elena: "" };
const browsers = {} as { Marcus: BrowserContext; Elena: BrowserContext };

test.beforeAll(async ({ browser }) => {
  home = `/portal/${await plant<string>({ op: "open" })}`;
  for (const c of [MARCUS, ELENA]) {
    const who = first(c);
    link[who] = await plant<string>({ op: "invite", client: c.client, name: c.name, email: c.email });
    const asked = { op: "ask", matter: c.matter.number, email: c.email, what: said.asked[who], example: said.example[who], from: "2026-01-01", to: "2026-03-31", until: soon };
    // Asking them makes a newer link, which signs them in and goes on to what's asked.
    const made = await plant<{ request: string; link: string | null }>(asked);
    request[who] = made.request;
    link[who] = made.link!;
    await plant({ op: "update", matter: c.matter.number, channel: "portal", status: "sent", body: said.told[who] });
    await plant({ op: "update", matter: c.matter.number, channel: "portal", status: "draft", body: said.drafts[who] });
    await plant({ op: "update", matter: c.matter.number, channel: "email", status: "sent", body: said.emailed[who] });
    await plant({ op: "note", matter: c.matter.number, body: said.notes[who] });
    await plant({ op: "engaged", matter: c.matter.number, signed: true });
    browsers[who] = await browser.newContext(who === "Marcus" ? PHONE : {});
  }
});
test.afterAll(async () => {
  await Promise.all(Object.values(browsers).map((b) => b.close()));
  // The seeded firm is shared by every spec: nobody has the portal when this one is done, and Records has nothing of it.
  for (const client of [BELLHAVEN, RIDGEWAY]) await plant({ op: "turnOff", client });
  for (const c of [MARCUS, ELENA]) await plant({ op: "engaged", matter: c.matter.number, signed: false });
  await unfile(said.asked.Marcus);
});

/** A browser nobody has signed in with. */
const strangerPage = async (browser: Browser): Promise<Page> => (await browser.newContext()).newPage();

test("a client sees their own, and nothing of another client's or of the firm's own notes", async () => {
  for (const [me, other] of [
    [MARCUS, ELENA],
    [ELENA, MARCUS],
  ] as [Client, Client][]) {
    const page = await browsers[first(me)].newPage();
    const sent = sentTo(page);
    await page.goto(link[first(me)]);
    await signInHere(page, me.email, me.password);
    await expect(page.getByRole("heading", { level: 1, name: said.asked[first(me)] })).toBeVisible();
    await page.goto(home);
    await expect(page.getByRole("heading", { level: 1, name: `Hello, ${first(me)}` })).toBeVisible();
    await expect(page.getByRole("region", { name: "Needs you" })).toContainText(said.asked[first(me)]);
    await expect(page.getByRole("region", { name: "Updates" })).toContainText(said.told[first(me)]);
    // Who acts for them: nobody else's lawyer, and no email the lawyer hasn't made public.
    await expect(page.getByRole("region", { name: "Your lawyer" }).getByRole("listitem")).toHaveText([said.lawyer[first(me)]]);
    await sent.without([...about(other), said.lawyer[first(other)], "sam@example.com", "dana@example.com", ...FIRMS_OWN]);

    // Nor by the address of what's theirs: a request, and an agreement.
    await page.goto(request[first(other)]);
    await expect(page.getByRole("heading", { level: 1, name: "This isn't open to you" })).toBeVisible();
    await sent.without([...about(other), ...FIRMS_OWN]);
    await page.close();
  }

  const marcus = await browsers.Marcus.newPage();
  await marcus.goto(home);
  const waiver = await marcus.getByRole("link", { name: /^Review and sign Conflict waiver/ }).getAttribute("href");
  const elena = await browsers.Elena.newPage();
  const sent = sentTo(elena);
  await elena.goto(waiver!);
  await expect(elena).toHaveURL(new RegExp(`${home}\\?agreement=gone$`));
  await expect(elena.getByText("That agreement isn't open to you any more.")).toBeVisible();
  await sent.without([...about(MARCUS), "Conflict waiver", ...FIRMS_OWN]);
  await marcus.close();
  await elena.close();
});

test("a link that's passed on says nothing about who it's for, or what about", async ({ browser }) => {
  const jordan = { name: "Jordan Pike", email: "jordan.pike@example.com" };
  const jordans = await plant<string>({ op: "invite", client: BELLHAVEN, ...jordan });
  const marcus = await browsers.Marcus.newPage();
  await marcus.goto(home);
  const waiver = await marcus.getByRole("link", { name: /^Review and sign Conflict waiver/ }).getAttribute("href");
  await marcus.close();

  const page = await strangerPage(browser);
  const sent = sentTo(page);
  for (const [path, title] of [
    [jordans, "Set up your sign-in"],
    [request.Marcus, "Sign in"],
    [waiver!, "Sign in"],
    [home, "Sign in"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(FIRM).first()).toBeVisible();
  }
  // Their own address doesn't open it, and they aren't told whose would.
  await page.goto(jordans);
  await signInHere(page, "someone.else@example.com", "a-password-of-mine");
  await expect(page.getByText("This link was made for a different email address.")).toBeVisible();
  await sent.without([...about(MARCUS), jordan.name, jordan.email, "Conflict waiver", ...FIRMS_OWN]);
  await page.context().close();

  // Someone else with a sign-in at the same firm is told no more than a stranger, and it adds nothing to theirs.
  const elena = await browsers.Elena.newPage();
  const hers = sentTo(elena);
  await elena.goto(jordans);
  await expect(elena.getByRole("heading", { level: 1, name: "Set up your sign-in" })).toBeVisible();
  await signInHere(elena, ELENA.email, "a-new-one-for-this-51");
  await expect(elena.getByText("This link was made for a different email address.")).toBeVisible();
  await elena.goto(home);
  await expect(elena.getByRole("heading", { level: 1, name: "Hello, Elena" })).toBeVisible();
  await hers.without([...about(MARCUS), jordan.name, jordan.email, ...FIRMS_OWN]);
  await elena.close();
});

test("once it's used or has run out, a link opens nothing, and neither does what was asked", async ({ browser }) => {
  const jordans = await plant<string>({ op: "invite", client: BELLHAVEN, name: "Jordan Pike", email: "jordan.pike@example.com" });
  await plant({ op: "runOut", path: jordans });
  const page = await strangerPage(browser);
  const sent = sentTo(page);
  for (const path of [jordans, `${home}/join/${"0".repeat(64)}`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "This link doesn't open any more" })).toBeVisible();
  }
  // Marcus's went on to what was asked: used, it's the way back there for whoever can sign in, and says no more.
  await page.goto(link.Marcus);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByText("That link has been used, or has run out.")).toBeVisible();
  await sent.without([...about(MARCUS), "Jordan Pike", "jordan.pike@example.com", ...FIRMS_OWN]);
  await page.context().close();

  // What Elena was asked for runs out: even for her, there's nothing left of it. The firm sees that it did.
  await plant({ op: "runOut", path: request.Elena });
  const elena = await browsers.Elena.newPage();
  const hers = sentTo(elena);
  await elena.goto(request.Elena);
  await expect(elena.getByRole("heading", { level: 1, name: "This isn't open to you" })).toBeVisible();
  await elena.getByRole("link", { name: "Go to your portal" }).click();
  await expect(elena.getByRole("heading", { level: 1, name: "Hello, Elena" })).toBeVisible();
  await expect(elena.getByRole("region", { name: "Updates" })).toContainText(said.told.Elena);
  await hers.without([said.asked.Elena, said.example.Elena]);
  await elena.close();
  const dana = await staffPage(browser, "dana");
  await dana.goto(`/matters/${await matterIdByNumber(ACQUISITION.number)}`);
  const item = dana.getByRole("article", { name: `${said.asked.Elena} from Elena Voss` });
  await expect(item).toContainText("Ran out");
  await expect(item.getByRole("button", { name: `Keep open longer: ${said.asked.Elena}` })).toBeVisible();
  await dana.context().close();
});

test("a photo nobody can read waits for the firm, and isn't in Records until a lawyer accepts it", async ({ browser }) => {
  const checked = await checkerRunning();
  const page = await browsers.Marcus.newPage();
  await page.goto(request.Marcus);
  await expectHydrated(page.getByRole("button", { name: "Add a photo or PDF" }));
  await choose(page, "Add a photo or PDF", [await stubPhoto(browser, "IMG_2041.jpg", "dark")]);
  const files = page.getByRole("region", { name: "Your files" });
  await expect(files).toContainText("1 page · Not sent yet", { timeout: 60_000 });
  if (checked) await expect(files).toContainText("Page 1 looks too blurred, dark or faint to read.");
  // They're told, and it's still theirs to send.
  await page.getByRole("button", { name: `Send to ${FIRM}` }).click();
  await expect(page.getByRole("region", { name: `Sent to ${FIRM}` })).toBeVisible();
  await page.close();

  const matter = `/matters/${await matterIdByNumber(CONTRACT.number)}`;
  const name = `${said.asked.Marcus}.pdf`;
  const item = (p: Page) => p.getByRole("article", { name: `${said.asked.Marcus} from Marcus Hale` });
  const inRecords = async (p: Page) => {
    await p.goto(matter);
    const tab = p.getByRole("tab", { name: "Records" });
    await expectHydrated(tab);
    await tab.click();
    await expect(p.getByLabel("Choose PDF records to add")).toBeAttached();
    return p.getByRole("link", { name });
  };

  // Priya, a paralegal, can read it, and can't accept it.
  const priya = await staffPage(browser, "priya");
  await expect(await inRecords(priya)).toHaveCount(0);
  await priya.goto(matter);
  await expect(item(priya)).toContainText("Needs review");
  if (checked) await expect(item(priya)).toContainText("Page 1 looks too blurred, dark or faint to read.");
  await expect(item(priya).getByRole("link", { name })).toBeVisible();
  await expect(item(priya).getByRole("button", { name: /^(Accept|Send back)/ })).toHaveCount(0);
  await priya.context().close();

  const dana = await staffPage(browser, "dana");
  await dana.goto(matter);
  const accept = item(dana).getByRole("button", { name: `Accept and file ${said.asked.Marcus}` });
  await expectHydrated(accept);
  await accept.click();
  await expect(dana.getByText("Accepted, and filed in Records")).toBeVisible();
  await expect(await inRecords(dana)).toBeVisible();
  await dana.context().close();
});

test("an inquiry in a client's name is flagged for the firm, and changes nothing of theirs", async ({ browser }) => {
  const words = `Our supplier stopped paying us (${run}).`;
  const page = await strangerPage(browser);
  await page.goto(home.replace("/portal/", "/intake/"));
  const send = page.getByRole("button", { name: "Send to the firm" });
  await expectHydrated(send);
  await page.getByText("A business", { exact: true }).click();
  await page.getByLabel("Business name").fill(BELLHAVEN);
  await page.getByLabel("Email").fill(MARCUS.email);
  await page.getByLabel("What do you need help with?").fill(words);
  await send.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/has your message\.$/);
  await page.context().close();

  const dana = await staffPage(browser, "dana");
  await dana.goto("/clients");
  // Both are there: the client, and a lead of its own.
  await expect(dana.getByRole("link", { name: BELLHAVEN, exact: true }).first()).toBeVisible();
  const leads = dana.getByRole("link", { name: /^Bellhaven Marine Supply Inc\. \(web inquiry/ });
  await expect(leads.first()).toBeVisible();
  // Another spec's inquiry can be in the same name: this one is the one with these words.
  const pages = new Set(await leads.evaluateAll((links) => links.map((l) => l.getAttribute("href")!)));
  const inquiry = dana.getByRole("region", { name: "Inquiry from the intake form" });
  for (const href of pages) {
    await dana.goto(href);
    await expect(inquiry).toBeVisible();
    if (await inquiry.getByText(words).isVisible()) break;
  }
  await expect(inquiry).toContainText(words);
  await expect(inquiry).toContainText("This may be an existing client");
  await dana.context().close();

  const marcus = await browsers.Marcus.newPage();
  const sent = sentTo(marcus);
  await marcus.goto(home);
  await expect(marcus.getByText(BELLHAVEN, { exact: true })).toBeVisible();
  await sent.without([words, "web inquiry"]);
  await marcus.close();
});

test("every page a client can meet fits the narrowest phone, with nothing axe can find", async ({ browser }) => {
  const small = { width: 320, height: 640 };
  const fits = async (page: Page, title: string | RegExp) => {
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    expect(await sidewaysScroll(page), page.url()).toBe(0);
    await expectAccessible(page);
  };
  const again = await plant<{ request: string; link: string | null }>({
    op: "ask",
    matter: CONTRACT.number,
    email: MARCUS.email,
    what: "Bank statements for the account the settlement was paid into",
    example: "Every page of each month, even the empty ones, with your name and the bank's name showing.",
    from: "2025-11-01",
    to: "2026-02-28",
    until: soon,
  });
  const sams = await plant<string>({ op: "invite", client: BELLHAVEN, name: MARCUS.name, email: MARCUS.email, by: "sam" });

  const stranger = await strangerPage(browser);
  await stranger.setViewportSize(small);
  for (const [path, title] of [
    [home, "Sign in"],
    [sams, "Set up your sign-in"],
    [`${home}/join/${"0".repeat(64)}`, "This link doesn't open any more"],
    ["/portal/no-such-firm", /./],
  ] as const) {
    await stranger.goto(path);
    await fits(stranger, title);
  }
  await stranger.context().close();

  const page = await browsers.Marcus.newPage();
  await page.setViewportSize(small);
  for (const [path, title] of [
    [home, "Hello, Marcus"],
    [again.request, /^Bank statements/],
    [request.Marcus, said.asked.Marcus],
    [request.Elena, "This isn't open to you"],
    [sams, "Choose a new password"],
  ] as const) {
    await page.goto(path);
    await fits(page, title);
  }
  await page.goto(home);
  await page.getByRole("link", { name: /^Review and sign Conflict waiver/ }).click();
  await expect(page.getByRole("link", { name: "Back to your portal" }).first()).toBeVisible();
  await fits(page, /./);
  await page.close();
});
