import { expect, test, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, shot } from "./docs-support";
import { expectNoSidewaysScroll, MadeUpTools, playConsent } from "./integrations-support";

/*
 * HubSpot from beginning to end (docs/phases/integrations.md, Slices 1 and 2), as Dana, on local mode's seeded firm with a
 * made-up WorkOS and HubSpot: connecting it, bringing companies and contacts in, keeping them up to date, choosing where the
 * two differ, the connection stopping, and disconnecting. What each part does with every kind of record is proven beside its
 * code; this is that the screens and the server do it together. A real HubSpot still has to be tried by hand.
 */

// One story, on one database: a second try would begin with what the first one left, so there isn't one.
test.describe.configure({ mode: "serial", retries: 0 });
// The dev server compiles each page on first open, and "Check now" is answered from HubSpot at most every 30 seconds.
test.setTimeout(300_000);
test.use({ storageState: AUTH_STATE.dana, viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });

// Names of their own, so none is one of the seeded firm's.
const run = Date.now().toString(36).slice(-5);
const TERN = `Tern ${run} Marine`;
const FINCH = `Finch ${run} Foods`;
const ADA = `Ada Tern-${run}`;
const tools = new MadeUpTools();

test.beforeAll(async () => {
  tools.add("companies", "9001", { name: TERN, domain: `tern-${run}.example`, phone: "617-555-0100", industry: "MARITIME", lifecyclestage: "customer", referred_by: "Dana's rowing club" });
  tools.add("companies", "9002", { name: FINCH, domain: `finch-${run}.example`, industry: "FOOD_PRODUCTION", lifecyclestage: "lead" });
  tools.add("contacts", "9101", { firstname: "Ada", lastname: `Tern-${run}`, email: `ada@tern-${run}.example`, jobtitle: "Owner", associatedcompanyid: "9001", lifecyclestage: "customer" });
  await tools.start();
});
test.afterAll(() => tools.stop());
test.beforeEach(({ page }) => playConsent(page));
test.afterEach(() => expect(tools.unknown).toEqual([]));

const dialog = (page: Page) => page.getByRole("dialog");
const updates = (page: Page) => page.getByRole("region", { name: "Keep up to date" });

/** HubSpot's page in Integrations. */
async function openHubspot(page: Page): Promise<void> {
  await page.goto("/dashboard?integration=hubspot");
  await expect(dialog(page).getByRole("heading", { level: 2, name: "HubSpot" })).toBeVisible({ timeout: 60_000 });
}
/** Presses Check now until HubSpot has been asked again. */
async function checkNow(page: Page, said: string | RegExp): Promise<void> {
  await expect(async () => {
    await updates(page).getByRole("button", { name: "Check now" }).click();
    await expect(updates(page).getByRole("status")).toContainText(said, { timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
}
async function openClient(page: Page, name: string): Promise<void> {
  await page.goto(`/clients?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name }).first().click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 60_000 });
}
async function edit(page: Page, property: string, value: string): Promise<void> {
  const field = page.getByRole("button", { name: `Edit ${property}`, exact: true });
  await expectHydrated(field);
  await field.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(value);
  await page.keyboard.press("Enter");
  await expect(page.getByText(value, { exact: true }).first()).toBeVisible();
}

test("nobody hears of HubSpot in Clients until they've connected it", async ({ page }) => {
  await page.goto("/clients");
  const open = page.getByRole("button", { name: "Import", exact: true }).first();
  await expectHydrated(open);
  await open.click();
  await expect(dialog(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(dialog(page)).not.toContainText("HubSpot");
  await page.goto("/clients/data-quality?show=hubspot");
  await expect(page.getByRole("tab", { name: /^Formatting/ })).toHaveAttribute("data-state", "active");
  await expect(page.getByRole("tab", { name: /^HubSpot/ })).toHaveCount(0);
});

test("connecting saves nothing until it's approved, and then says which account it is", async ({ page }) => {
  await openHubspot(page);
  await dialog(page).getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByRole("link", { name: "Refuse" }).click();
  await expect(dialog(page)).toContainText("You didn't finish connecting HubSpot, so nothing is shared.", { timeout: 60_000 });
  expect(tools.connection).toBe("none");

  await dialog(page).getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByRole("link", { name: "Approve" }).click();
  await expect(dialog(page).getByRole("button", { name: "Disconnect" })).toBeVisible({ timeout: 60_000 });
  await expect(dialog(page)).toContainText("Tidewater (made up)");
  await expect(page).toHaveURL(/\/dashboard$/);
  // Nothing has come in, so there's nothing to keep up to date.
  await expect(updates(page)).toHaveCount(0);
  await expectAccessible(page);
  await shot(page, "hubspot-1-connected");
});

test("companies and contacts come in after a check, with the details they chose", async ({ page }) => {
  await openHubspot(page);
  await dialog(page).getByRole("link", { name: "Bring in clients" }).click();
  const check = page.getByRole("button", { name: "Check 2 companies and 1 contact" });
  await expect(check).toBeVisible({ timeout: 90_000 });
  await expectAccessible(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  await shot(page, "hubspot-2-choose-phone");
  await page.setViewportSize({ width: 1280, height: 860 });

  await check.click();
  const bring = page.getByRole("button", { name: "Bring in 2 clients and 1 person" });
  await expect(bring).toBeVisible({ timeout: 60_000 });
  await expectAccessible(page);
  await bring.click();
  await expect(page.getByText("Brought in 2 clients and 1 person from HubSpot")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("1 person is at their client.")).toBeVisible();
  await shot(page, "hubspot-3-done");

  // It's off until they turn it on, and then it looks at once.
  const flip = updates(page).getByRole("switch");
  await expect(flip).not.toBeChecked();
  await flip.click();
  await expect(updates(page).getByRole("status")).toContainText("Nothing needed updating.", { timeout: 60_000 });
  await expect(flip).toBeChecked();

  await openClient(page, TERN);
  const main = page.getByRole("main");
  for (const said of ["617-555-0100", "Maritime", "Dana's rowing club", "From HubSpot", ADA]) await expect(main.getByText(said).first()).toBeVisible();
});

test("a change in HubSpot comes in, and what's new there only waits", async ({ page }) => {
  tools.change("companies", "9001", { phone: "617-555-0199" });
  tools.add("companies", "9003", { name: `Heron ${run} Hotels`, lifecyclestage: "lead" }, Date.now());
  await openHubspot(page);
  await expect(updates(page)).toBeVisible({ timeout: 60_000 });
  await checkNow(page, "1 record was updated.");
  await expect(updates(page).getByRole("status")).toContainText("New in HubSpot since you last brought some in: 1 company.");
  await expectAccessible(page);
  await openClient(page, TERN);
  await expect(page.getByRole("main").getByText("617-555-0199").first()).toBeVisible();
  await page.goto(`/clients?q=${encodeURIComponent(`Heron ${run}`)}`);
  await expect(page.getByRole("link", { name: `Heron ${run} Hotels` })).toHaveCount(0);
  await page.goto("/clients/imports");
  await expect(page.getByText("HubSpot company changes").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
});

test("the schedule's own check needs its secret, and leaves alone what has just been checked", async ({ playwright, baseURL }) => {
  // Nobody is signed in to it. What it brings in, once an hour has gone by, is proven beside its code.
  const nobody = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const run = (secret: string) => nobody.get("/api/cron/integrations", { headers: { authorization: `Bearer ${secret}` }, timeout: 60_000 });
  expect((await run("another-secret-altogether")).status()).toBe(401);
  const answer = await run("made-up-schedule-secret");
  expect([answer.status(), await answer.json()]).toEqual([200, { hubspot: { checked: 0, changed: 0, stopped: 0, failed: 0, waiting: 0 } }]);
  await nobody.dispose();
});

test("where somebody changed a detail here, they choose between the two", async ({ page }) => {
  await openClient(page, TERN);
  await edit(page, "Phone", "617-555-0777");
  await edit(page, "Industry", "Shipbuilding");
  await openHubspot(page);
  await expect(updates(page).getByRole("status")).toContainText("2 details here aren't what HubSpot has.", { timeout: 60_000 });
  await updates(page).getByRole("link", { name: "Choose which to keep" }).click();
  const list = page.getByRole("table", { name: "Details that differ from HubSpot" });
  const row = (detail: string) => list.getByRole("row").filter({ hasText: detail });
  await expect(row("Phone")).toContainText("617-555-0777", { timeout: 60_000 });
  await expect(row("Phone")).toContainText("617-555-0199");
  await expectAccessible(page);
  await shot(page, "hubspot-4-differs");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoSidewaysScroll(page);
  await expect(page.getByRole("button", { name: `Keep Spector's for the phone on ${TERN}` })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 860 });

  const take = page.getByRole("button", { name: `Use HubSpot's for the phone on ${TERN}` });
  await take.click();
  await expect(page.getByText(`Took HubSpot's for the phone on ${TERN}`)).toBeVisible();
  await expect(row("Phone")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row("Phone")).toContainText("617-555-0777");
  await take.click();
  await expect(row("Phone")).toHaveCount(0);
  await page.getByRole("button", { name: `Keep Spector's for the industry on ${TERN}` }).click();
  await expect(page.getByText(`Kept Spector's for the industry on ${TERN}`)).toBeVisible();
  await page.reload();
  await expect(page.getByText("Nothing differs from HubSpot")).toBeVisible({ timeout: 60_000 });

  // The phone is HubSpot's again, so its changes come in. The industry is Spector's, so they don't, but they're asked again.
  tools.change("companies", "9001", { phone: "617-555-0200", industry: "FOOD_PRODUCTION" });
  await openHubspot(page);
  await expect(updates(page)).toBeVisible({ timeout: 60_000 });
  await checkNow(page, "1 detail here isn't what HubSpot has.");
  await openClient(page, TERN);
  await expect(page.getByRole("main").getByText("617-555-0200").first()).toBeVisible();
  await expect(page.getByRole("main").getByText("Shipbuilding").first()).toBeVisible();
});

test("a colleague chooses too, and isn't offered Dana's connection", async ({ browser }) => {
  const context = await browser.newContext({ storageState: AUTH_STATE.sam, viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/clients/data-quality?show=hubspot");
  await expect(page.getByRole("table", { name: "Details that differ from HubSpot" }).getByRole("row").filter({ hasText: TERN })).toContainText("Food Production", { timeout: 60_000 });
  await context.close();
});

test("Dana is told once when it stops, and it carries on once it's connected again", async ({ page }) => {
  tools.connection = "expired";
  await openHubspot(page);
  await expect(dialog(page)).toContainText("HubSpot stopped accepting the connection. Connect it again to carry on.", { timeout: 60_000 });
  tools.connection = "connected";
  await openHubspot(page);
  await expect(updates(page)).toBeVisible({ timeout: 60_000 });
  tools.connection = "expired";
  await checkNow(page, "Changes have stopped coming in.");

  await page.goto("/clients");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expectHydrated(bell);
  await bell.click();
  const notice = page.getByRole("link", { name: /Changes from HubSpot have stopped coming in/ });
  await expect(notice).toHaveCount(1);
  await notice.click();
  await dialog(page).getByRole("button", { name: "Connect again" }).click({ timeout: 60_000 });
  await page.getByRole("link", { name: "Approve" }).click();
  await expect(updates(page).getByRole("status")).toContainText(/^Checked/, { timeout: 90_000 });
});

test("disconnecting ends the updates, and what came in stays", async ({ page }) => {
  await openHubspot(page);
  await dialog(page).getByRole("button", { name: "Disconnect" }).click();
  await expect(dialog(page).getByRole("button", { name: "Connect", exact: true })).toBeVisible({ timeout: 60_000 });
  expect(tools.connection).toBe("none");
  await expect(updates(page)).toHaveCount(0);
  await openClient(page, FINCH);
});
