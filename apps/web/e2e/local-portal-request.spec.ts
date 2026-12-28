import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";
import { checkerRunning, choose, openClient, PHONE, portalCard, sidewaysScroll, staffPage, stubPdf, stubPhoto, unfile, withoutScripts } from "./portal-support";

/*
 * One missing item (client portal, slice 4), on local mode's seeded firm. Dana asks Marcus Hale at Bellhaven for pay
 * stubs. On a phone, Marcus chooses a password, takes a photo that can't be read, takes it again and sends it, the second
 * time with a connection. Dana is told, reads it and sends it back with a reason; Marcus asks for help with the page's
 * scripts held back, reads the answer, adds a PDF and sends both, then one more while Dana has them open. Looked at and
 * accepted, they're in the matter's Records. What's found in a file needs the verify service (`pnpm verify:dev`, or
 * SPECTOR_E2E_VERIFY=1); without it the rest is walked all the same. Walls, limits and who may do what are proven in
 * packages/db/test/portal-requests.test.ts and src/server/portal/requests.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(240_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string, fullPage = false) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage });
};

const FIRM = "Marrow & Lisle LLP";
const MARCUS = "Marcus Hale";
const EMAIL = "marcus.hale@example.com";
const PASSWORD = "willow-ferry-71";
const WHAT = `Pay stubs ${Date.now()}`;

let link = "";
let request = "";
let matter = "";
let marcus: BrowserContext;
let checked = false;

test.beforeAll(async ({ browser }) => {
  checked = await checkerRunning();
  marcus = await browser.newContext(PHONE);
});
test.afterAll(async () => {
  await marcus.close();
  await unfile(WHAT, "March stub", "Employer letter");
});

/** What the matter is waiting for, on Dana's side. */
const item = (page: Page) => page.getByRole("article", { name: `${WHAT} from ${MARCUS}` });

test("Dana asks someone at the client for one thing, and gets a link to pass on", async ({ browser }) => {
  const page = await staffPage(browser, "dana");
  matter = `/matters/${await matterIdByNumber(CONTRACT.number)}`;
  await page.goto(matter);
  const ask = page.getByRole("button", { name: "Ask the client", exact: true });
  await expectHydrated(ask);
  await ask.click();
  const sheet = page.getByRole("dialog", { name: "Ask the client for one thing" });

  // Nobody can be asked until the portal is open, and someone at the client can sign in to it.
  const notOpen = sheet.getByRole("link", { name: "Go to Brand" });
  const nobody = sheet.getByRole("link", { name: "the client's record" });
  await expect(notOpen.or(nobody)).toBeVisible();
  await shot(page, "40-ask-nobody");
  if (await notOpen.isVisible()) {
    await notOpen.click();
    const review = page.getByRole("button", { name: "Review and publish" });
    await expectHydrated(review);
    await review.click();
    await page.getByRole("button", { name: "Publish brand" }).click();
    await expect(page.getByRole("region", { name: "Client portal" })).toBeVisible();
  }
  await openClient(page, BELLHAVEN);
  await portalCard(page).getByRole("button", { name: "Give access" }).click();
  const give = page.getByRole("dialog", { name: "Give someone the client portal" });
  await give.getByRole("button", { name: MARCUS }).click();
  await give.getByRole("button", { name: "Make their link" }).click();
  await page.getByRole("dialog", { name: `Pass this link on to ${MARCUS}` }).getByRole("button", { name: "Done" }).click();

  await page.goto(matter);
  await expectHydrated(ask);
  await ask.click();
  await expect(sheet.getByRole("radio", { name: MARCUS })).toBeChecked();
  await sheet.getByRole("button", { name: "Pay stubs", exact: true }).click();
  await expect(sheet.getByLabel("What it should show")).toHaveValue(/showing your name, the dates/);
  await sheet.getByLabel("What you need", { exact: true }).fill(WHAT);
  await sheet.getByLabel("First day").fill("2026-01-01");
  await sheet.getByLabel("Last day").fill("2026-03-31");
  await shot(page, "41-ask");
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Ask Marcus" }).click();

  const pass = page.getByRole("dialog", { name: `Pass this link on to ${MARCUS}` });
  link = await pass.getByLabel("Their link").inputValue();
  expect(link).toMatch(/\/portal\/[a-z0-9-]+\/join\/[0-9a-f]{64}\?to=[0-9a-f-]{36}$/);
  request = `${link.slice(0, link.indexOf("/join/"))}/requests/${link.slice(-36)}`;
  await shot(page, "42-ask-link");
  await expectAccessible(page);
  await pass.getByRole("button", { name: "Done" }).click();
  await expect(ask).toBeFocused();

  await expect(item(page)).toContainText("Asked");
  await expect(item(page)).toContainText(/Asked Marcus Hale .* by Dana Okafor · January 1 to March 31, 2026 · hasn't used their link yet · open until/);
  await item(page).scrollIntoViewIfNeeded();
  await shot(page, "43-asked");
  await expectAccessible(page);
  await page.context().close();
});

test("Marcus signs in on a phone, takes a photo again when it can't be read, and sends it", async ({ browser }) => {
  // Passed on to someone else, the page behind the link says nothing about what's asked.
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(request);
  await expect(stranger.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  expect(await stranger.content()).not.toContain(WHAT);
  await stranger.context().close();

  const page = await marcus.newPage();
  await page.goto(link);
  const set = page.getByRole("button", { name: "Set password and sign in" });
  await expectHydrated(set);
  await expect(page.getByText(`Choose a password, and see what ${FIRM} asked you for.`)).toBeVisible();
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await set.click();
  await expect(page).toHaveURL(request);
  await expect(page.getByRole("heading", { level: 1, name: WHAT })).toBeVisible();
  await expect(page.getByText("January 1 to March 31, 2026")).toBeVisible();
  await shot(page, "50-request", true);
  expect(await sidewaysScroll(page)).toBe(0);
  await expectAccessible(page);

  // Nothing added yet: it says so, and stays.
  await choose(page, "Add a photo or PDF", [await stubPhoto(browser, "IMG_2041.jpg", "dark")]);
  const files = page.getByRole("region", { name: "Your files" });
  await expect(files).toContainText(`${WHAT}.pdf`);
  await expect(files).toContainText("1 page · Not sent yet", { timeout: 60_000 });
  if (checked) {
    await expect(files).toContainText("Page 1 looks too blurred, dark or faint to read.");
    await shot(page, "51-blurred", true);
    await expectAccessible(page);
    await choose(page, "Take page 1 again", [await stubPhoto(browser, "IMG_2042.jpg")]);
    await expect(files).toContainText("1 page · Not sent yet", { timeout: 60_000 });
    await expect(files).not.toContainText("too blurred, dark or faint");
  }
  // No date can be read in a photo, so it's asked.
  await files.getByRole("group", { name: "Does it cover January 1 to March 31, 2026?" }).getByRole("radio", { name: "Part of it" }).check();
  await page.getByLabel("Anything they should know?").fill("March is still to come.");
  await shot(page, "52-ready", true);
  expect(await sidewaysScroll(page)).toBe(0);
  await expectAccessible(page);
  // With no connection, all of it stays where it is.
  const send = page.getByRole("button", { name: `Send to ${FIRM}` });
  await marcus.setOffline(true);
  await send.click();
  await expect(page.getByText("That didn't go through. Check your connection, then send it again.")).toBeVisible();
  await expect(page.getByLabel("Anything they should know?")).toHaveValue("March is still to come.");
  await expect(files.getByRole("img", { name: "Page 1" })).toBeVisible();
  await shot(page, "52-offline", true);
  await marcus.setOffline(false);
  await send.click();

  const outcome = page.getByRole("region", { name: `Sent to ${FIRM}` });
  await expect(outcome).toContainText("March is still to come.");
  await expect(outcome).toBeFocused();
  await shot(page, "53-sent", true);
  await expectAccessible(page);
  await page.getByRole("link", { name: "Go to your portal" }).click();
  await expect(page.getByRole("region", { name: "Your documents" })).toContainText(WHAT);
  await expect(page.getByRole("region", { name: "Your documents" })).toContainText("Sent. The firm is looking at it");
  await shot(page, "54-home", true);
  await expectAccessible(page);
});

test("Dana is told, reads the photo, and sends it back with a reason", async ({ browser }) => {
  const page = await staffPage(browser, "dana");
  await page.goto("/clients");
  const notices = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(notices);
  await notices.click();
  const notice = page.getByRole("dialog", { name: "Notifications" }).getByRole("link", { name: `${MARCUS} sent files: ${WHAT}` });
  await expect(notice).toContainText("“March is still to come.”");
  await shot(page, "60-notice");
  await expectAccessible(page);
  await notice.click();
  await expect(page).toHaveURL(new RegExp(`${matter}#waiting-[0-9a-f-]{36}$`));
  await expect(item(page)).toBeInViewport({ timeout: 30_000 });

  await expect(item(page)).toContainText("Needs review");
  await expect(item(page)).toContainText("They say it covers part of January 1 to March 31, 2026.");
  const file = item(page).getByRole("list", { name: `Files from ${MARCUS}` }).getByRole("link", { name: `${WHAT}.pdf` });
  const read = await page.request.get((await file.getAttribute("href"))!);
  expect(read.status()).toBe(200);
  expect((await read.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await shot(page, "61-review");
  await expectAccessible(page);
  await item(page).getByRole("button", { name: `Send back ${WHAT}` }).click();
  const back = page.getByRole("dialog", { name: `Send back ${WHAT}` });
  await expect(back).toContainText(`${MARCUS} reads this in the portal.`);
  await back.getByLabel("Why it's sent back").fill("We need March too: its last stub covers the month the lease ended.");
  await shot(page, "62-send-back");
  await expectAccessible(page);
  await back.getByRole("button", { name: "Send back" }).click();
  await expect(item(page)).toContainText("Sent back");
  await expect(item(page)).toContainText(/Dana Okafor sent it back/);
  await shot(page, "63-sent-back");
  await page.context().close();
});

test("Marcus asks for help before the page's scripts have loaded, and Dana answers", async ({ browser }) => {
  const slow = await withoutScripts(marcus);
  await slow.goto(request);
  await expect(slow.getByRole("region", { name: `${FIRM} sent this back` })).toContainText("We need March too");
  await shot(slow, "70-sent-back", true);
  await expectAccessible(slow);
  await slow.getByText("I need help", { exact: true }).click();
  await slow.getByLabel("What do you need help with?").fill("My March stub hasn't been posted yet. Is a bank statement enough?");
  await shot(slow, "71-help", true);
  await slow.getByRole("button", { name: `Ask ${FIRM}` }).click();
  await expect(slow.getByRole("region", { name: `You asked ${FIRM} for help` })).toContainText("Is a bank statement enough?");
  await shot(slow, "72-asked-help", true);
  await slow.close();

  const page = await staffPage(browser, "dana");
  await page.goto(matter);
  const answer = item(page).getByRole("button", { name: `Answer ${MARCUS} about ${WHAT}` });
  await expectHydrated(answer);
  await expect(item(page)).toContainText("Needs help");
  await shot(page, "73-needs-help");
  await answer.click();
  const reply = page.getByRole("dialog", { name: `Answer ${MARCUS}` });
  await reply.getByLabel("Your answer").fill("The letter your employer gives new banks is enough. Ask payroll for it.");
  await reply.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(item(page)).toContainText(/Dana Okafor answered/);
  await page.context().close();
});

test("Marcus adds a PDF and sends it all; accepted, it's in the matter's Records", async ({ browser }) => {
  // How many pages someone else's PDF has is read with the rest of it.
  const counted = checked ? "1 page · " : "";
  const page = await marcus.newPage();
  await page.goto(request);
  await expect(page.getByRole("region", { name: `${FIRM} answered you` })).toContainText("Ask payroll for it.");
  const more = page.getByRole("button", { name: "Add another photo or PDF" });
  await expectHydrated(more);
  await choose(page, "Add another photo or PDF", [await stubPdf(browser, "March stub.pdf", "March 16 to March 31, 2026")]);
  const files = page.getByRole("region", { name: "Your files" });
  const added = files.getByRole("listitem").filter({ hasText: "March stub.pdf" });
  await expect(added).toContainText(`${counted}Not sent yet`, { timeout: 60_000 });
  // Its dates were read, and are the ones asked for: nothing to ask, nothing to put right.
  if (checked) await expect(added.getByRole("group")).toHaveCount(0);
  await shot(page, "80-both", true);
  expect(await sidewaysScroll(page)).toBe(0);
  await expectAccessible(page);
  await page.getByRole("button", { name: `Send to ${FIRM}` }).click();
  await expect(page.getByRole("region", { name: `Sent to ${FIRM}` })).toBeVisible();

  const dana = await staffPage(browser, "dana");
  await dana.goto(matter);
  const accept = item(dana).getByRole("button", { name: `Accept and file ${WHAT}` });
  await expectHydrated(accept);
  // He sends one more while she has them open. She's told, and it's in front of her before anything is filed.
  await choose(page, "Add another photo or PDF", [await stubPdf(browser, "Employer letter.pdf", "March 16 to March 31, 2026")]);
  const letter = files.getByRole("listitem").filter({ hasText: "Employer letter.pdf" });
  await expect(letter).toContainText(`${counted}Not sent yet`, { timeout: 60_000 });
  await page.getByRole("button", { name: `Send to ${FIRM}` }).click();
  await expect(letter).toContainText(`${counted}Sent`);
  await accept.click();
  await expect(dana.getByText("They've sent something since you opened this page. Look at it first.")).toBeVisible();
  await expect(item(dana)).toContainText("Employer letter.pdf");
  // Nor is it cancelled from under him.
  await item(dana).getByRole("button", { name: `More for ${WHAT}`, exact: true }).click();
  await dana.getByRole("menuitem", { name: "Cancel item" }).click();
  await expect(dana.getByText(/^The client has sent something for this\./)).toBeVisible();
  await shot(dana, "80-look-first");
  await accept.click();
  await expect(dana.getByText("Accepted, and filed in Records")).toBeVisible();
  // Done with, it leaves the matter's list; the closed ones are on the firm's.
  await expect(item(dana)).toHaveCount(0);
  await dana.goto(`/clients/waiting?tab=closed&matter=${matter.split("/").at(-1)}`);
  await expect(item(dana)).toContainText("Accepted");
  await shot(dana, "81-closed");
  await expectAccessible(dana);
  await item(dana).getByRole("link", { name: "March stub.pdf" }).click();
  await expect(dana).toHaveURL(new RegExp(`${matter}/records/[0-9a-f-]{36}`));
  await shot(dana, "82-record");
  await dana.context().close();

  await page.reload();
  await expect(page.getByRole("region", { name: `${FIRM} has what it needs` })).toBeVisible();
  await shot(page, "83-done", true);
  await expectAccessible(page);
  // On a computer, the same page isn't stretched across the screen.
  const wide = await (await browser.newContext({ storageState: await marcus.storageState() })).newPage();
  await wide.goto(request);
  await expect(wide.getByRole("heading", { level: 1, name: WHAT })).toBeVisible();
  await shot(wide, "84-wide");
  await wide.context().close();
});
