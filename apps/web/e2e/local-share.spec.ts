import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated } from "./docs-support";

/*
 * The Share tab (S25), on the local-mode server with its invented people: a lawyer's link, business card, email
 * signature and badge, and the visits they bring. Elena Park's page starts with a month of visits (seed-directory.ts).
 */

test.describe.configure({ mode: "serial" });

/** A person's browser. The test browser calls itself headless, and a robot's visit isn't counted. */
const PERSON = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SHARE = "/settings/profile/share";

const signInAs = async (page: Page, first: string) => {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: `Sign in as ${first}` }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });
};

/** Whether anything is drawn on a side of the card, and how much of it is dark. */
const drawn = (page: Page, side: RegExp) =>
  page.getByRole("img", { name: side }).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! + data[i + 1]! + data[i + 2]! < 240) dark++;
    return dark;
  });

test("a lawyer takes their link, card, signature and badge", async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
  const page = await context.newPage();
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await signInAs(page, "Elena");
  await page.goto("/settings/profile");
  await page.getByRole("link", { name: "Share", exact: true }).click();
  await page.waitForURL(`**${SHARE}`);
  await expect(page.getByText("Opened 45 times in the last 30 days.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^That’s 14 from your business card, 12 from your email signature, 3 from the badge on your website and 16 some other way/)).toBeVisible();

  const link = page.getByRole("button", { name: "Copy link" });
  await expectHydrated(link);
  await link.click();
  await expect(page.getByText("Link copied")).toBeAttached();
  const url = await copied();
  expect(url).toMatch(/^https?:\/\/[^/]+\/lawyers\/elena-park$/);

  // The proof is drawn from the page, and follows what's typed.
  await expect.poll(() => drawn(page, /^Front of the card: Elena Park, Attorney, Park Family Law/)).toBeGreaterThan(200);
  await expect.poll(() => drawn(page, /^Back of the card: a code that opens/)).toBeGreaterThan(1000);
  const before = await drawn(page, /^Front of the card/);
  await page.getByRole("textbox", { name: "Phone" }).fill("(718) 555-0142");
  await expect.poll(() => drawn(page, /^Front of the card: .*\(718\) 555-0142/)).toBeGreaterThan(before);
  // Pressing the name on the card goes to its field.
  const front = (await page.getByRole("img", { name: /^Front of the card/ }).boundingBox())!;
  await page.mouse.click(front.x + front.width * 0.15, front.y + front.height * 0.17);
  await expect(page.getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.getByRole("textbox", { name: "Name" }).blur();
  await expectAccessible(page);

  for (const [button, name, trims] of [["Download for a print shop", "elena-park-business-card.pdf", 2], ["Download a sheet of ten", "elena-park-business-cards.pdf", 0]] as const) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: button }).click()]);
    expect(file.suggestedFilename()).toBe(name);
    const pdf = readFileSync(await file.path(), "latin1");
    expect(pdf.slice(0, 5)).toBe("%PDF-");
    expect(pdf.match(/\/TrimBox/g) ?? []).toHaveLength(trims);
  }

  await page.getByRole("button", { name: "Copy signature" }).click();
  await expect(page.getByText("Signature copied")).toBeAttached();
  expect(await copied()).toBe(`Elena Park\nAttorney, Park Family Law\n(718) 555-0142\nBrooklyn, New York\nAsk me for a consultation: ${url}?from=signature`);
  const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0]!.getType("text/html")).text());
  expect(html).toContain("/api/directory/people/elena-park/photo");
  await page.getByRole("radio", { name: "Outlook" }).click();
  await expect(page.getByText("Press Add signature and give it a name.")).toBeVisible();

  await page.getByRole("button", { name: "Copy code" }).click();
  await expect(page.getByText("Code copied")).toBeAttached();
  expect(await copied()).toBe(`<a href="${url}?from=website"><img src="${url}/badge" height="52" alt="Bar admission verified by Spector"></a>`);

  // Kept for next time, until they start over.
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Phone" })).toHaveValue("(718) 555-0142");
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("textbox", { name: "Phone" })).toHaveValue("");
  await context.close();
});

test("a visit is counted by what brought it, and the lawyer's own isn't", async ({ browser }) => {
  const visitor = await browser.newContext({ userAgent: PERSON });
  const visit = async (page: Page, path: string) => {
    const [told] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/directory/visits")), page.goto(path)]);
    expect(told.status()).toBe(204);
    // A link copied from here doesn't say it came from the card.
    await expect.poll(() => new URL(page.url()).search).toBe("");
  };
  const page = await visitor.newPage();
  await visit(page, "/lawyers/elena-park?from=card");
  await visit(page, "/lawyers/elena-park?from=somewhere");
  expect((await page.request.get("/lawyers/elena-park/contact")).ok()).toBe(true);
  // Another site can't add to them, and nobody is told whether a visit counted.
  expect((await page.request.post("/api/directory/visits", { data: { slug: "elena-park", from: "card" } })).status()).toBe(204);
  await visitor.close();

  const elena = await browser.newContext({ userAgent: PERSON });
  const own = await elena.newPage();
  await signInAs(own, "Elena");
  await visit(own, "/lawyers/elena-park?from=card");
  await own.goto(SHARE);
  await expect(own.getByText("Opened 47 times in the last 30 days.")).toBeVisible({ timeout: 60_000 });
  await expect(own.getByText("That’s 15 from your business card, 12 from your email signature, 3 from the badge on your website and 17 some other way. Your contact details were saved 7 times.")).toBeVisible();
  const days = own.getByText("See each day");
  await expectHydrated(days);
  await days.click();
  await expect(own.getByRole("row").last()).toBeVisible();
  await elena.close();
});

test("the badge and the signature's photo are there for anyone, and gone when there's nothing to show", async ({ request }) => {
  const badge = await request.get("/lawyers/elena-park/badge");
  expect(badge.headers()["content-type"]).toContain("image/svg+xml");
  expect(await badge.text()).toContain("New York and New Jersey, by Spector");
  expect(await (await request.get("/lawyers/nobody-here/badge")).text()).not.toContain("verified");
  expect((await request.get("/api/directory/people/elena-park/photo")).headers()["content-type"]).toBe("image/jpeg");
  const none = await request.get("/api/directory/people/nobody-here/photo");
  expect([none.status(), none.headers()["content-type"]]).toEqual([200, "image/png"]);
});

test("a law student has a card and a signature, and no badge", async ({ page }) => {
  await signInAs(page, "Amara");
  await page.goto(SHARE);
  await expect(page.getByRole("textbox", { name: "School" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("img", { name: /^Back of the card: .*invite me to interview/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Email signature" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Badge for your website" })).toHaveCount(0);
  await expectAccessible(page);
});

test.describe("without a published page", () => {
  test.use({ storageState: AUTH_STATE.priya });
  test("says to publish it first", async ({ page }) => {
    await page.goto(SHARE);
    await expect(page.getByText(/^Publish your page first/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("link", { name: "Go to my profile" })).toBeVisible();
    await expectAccessible(page);
  });
});
