import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BELLHAVEN, CONTRACT, expectAccessible, expectHydrated, matterIdByNumber } from "./docs-support";
import { openClient, portalCard, staffPage, withoutScripts } from "./portal-support";

/*
 * Client accounts (client portal, slice 3), on local mode's seeded firm. Dana publishes the brand, which opens the
 * portal, and gives Jordan Pike at Bellhaven a link. Jordan chooses a password, finds the agreement waiting for them,
 * and an update once Dana sends one through the portal; Dana sees it reached them. A link from Sam, who can't open the
 * lease renewal, takes a new password. Then Dana turns it off. The forms are sent once with the page's scripts held
 * back, as on a slow phone. Whose link opens what, walls, limits and merges are proven in
 * packages/db/test/portal-accounts.test.ts and src/server/portal/portal.test.ts.
 */

test.describe.configure({ mode: "serial" });
// The dev server compiles each page on first open.
test.setTimeout(180_000);

const SHOTS = process.env.SPECTOR_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const PASSWORD = "harbor-lantern-42";
const SECOND = "copper-orchard-19";
const FEES = "Hourly fee agreement · Bellhaven lease renewal";
const said = `The judge set the hearing for March 3. ${Date.now()}`;
let link = "";
let home = "";
let jordan: BrowserContext;

async function signIn(page: Page, password: string) {
  await page.getByLabel("Email").fill("jordan.pike@example.com");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test.beforeAll(async ({ browser }) => {
  jordan = await browser.newContext();
});
test.afterAll(async () => {
  await jordan.close();
});

test("Dana publishes the brand, and gives someone at a client a link to pass on", async ({ browser }) => {
  const page = await staffPage(browser, "dana");
  await page.goto("/settings/brand");
  const review = page.getByRole("button", { name: "Review and publish" });
  await expectHydrated(review);
  const card = page.getByRole("region", { name: "Client portal" });
  if (!(await card.isVisible())) {
    await openClient(page, BELLHAVEN);
    await expect(portalCard(page)).toContainText("Your clients can sign in once your firm's brand is published");
    await shot(page, "01-record-no-brand");
    await portalCard(page).getByRole("link", { name: "Go to Brand" }).click();
    await expectHydrated(review);
    await review.click();
    await shot(page, "02-brand-review");
    await page.getByRole("button", { name: "Publish brand" }).click();
  }
  await expect(card).toBeVisible();
  home = (await card.locator("code").textContent()) ?? "";
  await shot(page, "03-brand-card");
  await expectAccessible(page);

  await openClient(page, BELLHAVEN);
  await expect(portalCard(page)).toContainText("No one at this client can sign in yet.");
  await shot(page, "04-record-nobody");
  await portalCard(page).getByRole("button", { name: "Give access" }).click();
  const give = page.getByRole("dialog", { name: "Give someone the client portal" });
  await expect(give).toContainText(`every update you send ${BELLHAVEN} through the portal`);
  await give.getByRole("button", { name: "Jordan Pike" }).click();
  await expect(give.getByLabel("Email address")).toHaveValue("jordan.pike@example.com");
  await shot(page, "05-give");
  await expectAccessible(page);
  await give.getByRole("button", { name: "Make their link" }).click();

  const pass = page.getByRole("dialog", { name: "Pass this link on to Jordan Pike" });
  link = await pass.getByLabel("Their link").inputValue();
  expect(link).toMatch(new RegExp(`${home}/join/[0-9a-f]{64}$`));
  await shot(page, "06-link");
  await expectAccessible(page);
  await pass.getByRole("button", { name: "Done" }).click();
  await expect(portalCard(page).getByRole("listitem")).toContainText(/Jordan Pike.*Hasn't signed in yet · link open until/);
  await shot(page, "07-record-waiting");
  await page.context().close();
});

test("Jordan chooses a password, and finds the agreement waiting for them", async () => {
  const page = await jordan.newPage();
  await page.goto(link);
  const send = page.getByRole("button", { name: "Set password and sign in" });
  await expectHydrated(send);
  await expect(page.getByRole("heading", { level: 1, name: "Set up your sign-in" })).toBeVisible();
  await shot(page, "10-join");
  await expectAccessible(page);

  // Someone it was forwarded to can't use it.
  await page.getByLabel("Email").fill("someone.else@example.com");
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await send.click();
  await expect(page.getByText("This link was made for a different email address.")).toBeVisible();
  await shot(page, "11-join-wrong");
  await page.getByLabel("Email").fill("jordan.pike@example.com");
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await send.click();

  await expect(page).toHaveURL(new RegExp(`${home}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Jordan" })).toBeVisible();
  const waiting = page.getByRole("region", { name: "Needs you" });
  await expect(waiting.getByRole("listitem")).toHaveCount(1);
  await expect(waiting).toContainText(FEES);
  await shot(page, "12-home");
  await expectAccessible(page);

  // Their own signing link, with the way back.
  await waiting.getByRole("link", { name: `Review and sign ${FEES}` }).click();
  await expect(page).toHaveURL(/\/sign\/[0-9a-f]{64}\?from=portal$/);
  const back = page.getByRole("link", { name: "Back to your portal" }).first();
  await expect(back).toBeVisible();
  await shot(page, "13-sign");
  await expectAccessible(page);
  await back.click();
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Jordan" })).toBeVisible();

  // The link has done its work.
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "This link doesn't open any more" })).toBeVisible();
  await shot(page, "14-link-used");
});

test("an update Dana sends through the portal reaches Jordan, and she sees that it did", async ({ browser }) => {
  const page = await staffPage(browser, "dana");
  await page.goto(`/matters/${await matterIdByNumber(CONTRACT.number)}`);
  const add = page.getByRole("button", { name: "Add a client update" });
  await expectHydrated(add);
  await add.click();
  const sheet = page.getByRole("dialog", { name: "Add a client update" });
  await sheet.getByLabel("What the client is told").fill(said);
  await sheet.getByRole("combobox", { name: "Channel" }).click();
  await page.getByRole("option", { name: "Portal" }).click();
  await expect(sheet).toContainText("Jordan Pike sees it there once it's sent.");
  await sheet.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Show it in the portal now" }).click();
  await shot(page, "20-update-sheet");
  await expectAccessible(page);
  await sheet.getByRole("button", { name: "Add update" }).click();
  await expect(sheet).toBeHidden();

  const theirs = await jordan.newPage();
  await theirs.goto(home);
  const update = theirs.getByRole("region", { name: "Updates" }).getByRole("listitem").filter({ hasText: said });
  await expect(update.getByRole("heading", { name: CONTRACT.name })).toBeVisible();
  await expect(update).toContainText("New");
  await shot(theirs, "21-home-update");
  await expectAccessible(theirs);
  await theirs.setViewportSize({ width: 375, height: 760 });
  await shot(theirs, "22-home-phone");
  expect(await theirs.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expectAccessible(theirs);
  await theirs.setViewportSize({ width: 1280, height: 720 });

  // What's to do comes first, so the top says there's something new, and goes to it.
  await theirs.getByRole("link", { name: "There's a new update" }).click();
  await expect(update).toBeInViewport();

  // It was on their screen: the firm has it as delivered, and knows they were there.
  await expect(async () => {
    await page.reload();
    await expect(page.getByText("Delivered", { exact: true }).first()).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await openClient(page, BELLHAVEN);
  await expect(portalCard(page).getByRole("listitem")).toContainText(/Jordan Pike.*Last there/);
  await shot(page, "23-record-seen");
  await page.context().close();
});

test("a link from another lawyer takes a new password, chosen before the page's scripts have loaded", async ({ browser }) => {
  const sam = await staffPage(browser, "sam");
  await openClient(sam, BELLHAVEN);
  await portalCard(sam).getByRole("button", { name: "Portal options for Jordan Pike" }).click();
  await sam.getByRole("menuitem", { name: "Make a new link" }).click();
  const sams = await sam.getByRole("dialog", { name: "Pass this link on to Jordan Pike" }).getByLabel("Their link").inputValue();
  await sam.context().close();

  const page = await withoutScripts(jordan);
  await page.goto(sams);
  await expect(page.getByRole("heading", { level: 1, name: "Choose a new password" })).toBeVisible();
  await shot(page, "25-new-password");
  await expectAccessible(page);
  const set = async (password: string) => {
    await page.getByLabel("New password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Set password and go to my portal" }).click();
  };
  await set(PASSWORD);
  await expect(page.getByText("You've used that password here before. This link needs a new one.")).toBeVisible();
  await shot(page, "26-new-password-used");
  await set(SECOND);
  await expect(page).toHaveURL(new RegExp(`${home}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Jordan" })).toBeVisible();
  // What Dana's link showed is still there, on the matter Sam can't open too.
  await expect(page.getByRole("region", { name: "Needs you" })).toContainText(FEES);
  await expect(page.getByText(said)).toBeVisible();
});

test("Jordan signs out and in again; once Dana turns it off, nothing opens", async ({ browser }) => {
  const slow = await withoutScripts(jordan);
  await slow.goto(home);
  await slow.getByRole("button", { name: "Sign out" }).click();
  await expect(slow.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await signIn(slow, "not-the-password");
  await expect(slow.getByText("That email and password don't match.")).toBeVisible();
  await signIn(slow, SECOND);
  await expect(slow.getByRole("heading", { level: 1, name: "Hello, Jordan" })).toBeVisible();

  const page = await jordan.newPage();
  await page.goto(home);
  const out = page.getByRole("button", { name: "Sign out" });
  await expectHydrated(out);
  await out.click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await shot(page, "30-sign-in");
  await expectAccessible(page);
  await signIn(page, PASSWORD);
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
  await shot(page, "31-sign-in-wrong");
  await signIn(page, SECOND);
  await expect(page.getByRole("heading", { level: 1, name: "Hello, Jordan" })).toBeVisible();

  const dana = await staffPage(browser, "dana");
  await openClient(dana, BELLHAVEN);
  const options = portalCard(dana).getByRole("button", { name: "Portal options for Jordan Pike" });
  await options.click();
  await dana.getByRole("menuitem", { name: "Turn off" }).click();
  const off = dana.getByRole("dialog", { name: "Turn off the portal for Jordan Pike?" });
  await shot(dana, "32-turn-off");
  await expectAccessible(dana);
  await off.getByRole("button", { name: "Turn off" }).click();
  await expect(portalCard(dana)).toContainText("No one at this client can sign in yet.");
  await dana.context().close();

  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await signIn(page, SECOND);
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
});
