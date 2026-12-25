import { expect, test, type Page } from "@playwright/test";
import { expectHydrated } from "./docs-support";
import { CHANNELS, composer, expectAccessible, log, MESSAGES_AUTH, openChannel, pageAs, ready, said, send, sidebar } from "./messages-support";

test.use({ storageState: MESSAGES_AUTH.dana });

/*
 * Channels: making one, finding, joining and leaving it, who's in it, and its details. Each test makes channels of its
 * own, so what one does to them is nothing to the next.
 */

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const row = (page: Page, channel: string) => sidebar(page).getByRole("link", { name: new RegExp(`^${channel} channel`) });
const details = (page: Page) => page.getByRole("complementary", { name: "Details" });
const listed = (page: Page) => page.getByRole("list", { name: "Channels" }).getByRole("listitem");
const goTo = async (page: Page, channel: string) => {
  await page.goto("/messages", { waitUntil: "commit" });
  await openChannel(page, channel);
};
const search = async (page: Page, words: string) => {
  await page.goto("/messages/channels", { waitUntil: "commit" });
  await expect(heading(page, "Channels")).toBeVisible();
  await expect(listed(page).first()).toBeVisible();
  // Until it's hydrated, what's typed is lost.
  await expect(async () => {
    await page.getByRole("searchbox", { name: "Search channels" }).fill(words);
    await expect(page.getByRole("status").filter({ hasText: /^\d+ channels?$/ })).toHaveCount(1, { timeout: 3_000 });
  }).toPass();
};

const creating = (page: Page) => page.getByRole("dialog", { name: "Create a channel" });
/** Opens the dialog from the sidebar and fills it in. */
async function describeNew(page: Page, name: string, { people = [], secret = false }: { people?: string[]; secret?: boolean } = {}) {
  await sidebar(page).getByRole("button", { name: "Add channels" }).click();
  await page.getByRole("menuitem", { name: "Create a channel" }).click();
  await expect(creating(page).getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.keyboard.type(name);
  if (secret) await creating(page).getByRole("radio", { name: /^Private/ }).click();
  const add = creating(page).getByRole("combobox", { name: "Add people" });
  for (const person of people) {
    await add.fill(person);
    await add.press("Enter");
  }
}
async function make(page: Page, name: string, how: { people?: string[]; secret?: boolean } = {}) {
  await describeNew(page, name, how);
  await creating(page).getByRole("button", { name: "Create channel" }).click();
  await expect(heading(page, name)).toBeVisible();
  await ready(page);
}

test.describe("channels", () => {
  test("a private channel is there at once for who was added, and nowhere for anyone else", async ({ page, browser }) => {
    const s = Date.now();
    const name = `vendor-ndas-${s}`;
    const priya = await pageAs(browser, "priya");
    await goTo(priya, CHANNELS.general);
    await goTo(page, CHANNELS.general);
    await describeNew(page, `Vendor NDAs ${s}`, { people: ["priya"], secret: true });
    await expect(creating(page).getByText(`It will be #${name}.`)).toBeVisible();
    await expect(creating(page).getByRole("button", { name: "Remove Priya Natarajan" })).toBeVisible();
    await expectAccessible(page);
    await creating(page).getByRole("button", { name: "Create channel" }).click();
    await expect(heading(page, name)).toBeVisible();
    await expect(row(page, name)).toHaveAttribute("aria-current", "page");
    await expect(log(page)).toContainText("This channel is private.");
    await expect(log(page)).toContainText("Priya Natarajan");

    // In the page she has open already, and Activity says who added her.
    await expect(row(priya, name)).toBeVisible();
    await priya.getByRole("navigation", { name: "Messages" }).getByRole("link", { name: /^Activity/ }).click();
    await expect(priya.getByRole("listitem").filter({ hasText: `#${name}` })).toContainText("Dana Okafor added you");

    // Sam isn't told that there is one.
    const sam = await pageAs(browser, "sam");
    await search(sam, name);
    await expect(sam.getByText(`No channel matches “${name}”.`)).toBeVisible();
    await sam.goto(page.url(), { waitUntil: "commit" });
    await expect(sam.getByText("This conversation isn't available")).toBeVisible();
    await priya.context().close();
    await sam.context().close();
  });

  test("a public channel is found, read before it's joined, joined and left", async ({ page, browser }) => {
    const s = Date.now();
    const name = `cle-credits-${s}`;
    await goTo(page, CHANNELS.general);
    await make(page, name);
    await send(page, `ethics is due ${s}`);
    const sam = await pageAs(browser, "sam");
    await search(sam, name);
    await expect(listed(sam)).toHaveCount(1);
    await expectAccessible(sam);
    await listed(sam).getByRole("link").click();
    await expect(said(log(sam), `ethics is due ${s}`)).toBeVisible();
    await expect(sam.getByText(`You’re reading #${name}.`)).toBeVisible();
    await expect(row(sam, name)).toHaveCount(0);
    await ready(sam);
    await sam.getByRole("button", { name: "Join channel" }).click();
    await expect(row(sam, name)).toBeVisible();
    await expect(sam.getByText(`You’re reading #${name}.`)).toHaveCount(0);
    await expect(composer(sam)).toBeFocused();
    await expect(log(page)).toContainText("Sam Reyes joined");

    await row(sam, name).click({ button: "right" });
    await sam.getByRole("menuitem", { name: "Leave channel" }).click();
    await expect(row(sam, name)).toHaveCount(0);
    // It's public, so there's still reading it. Posting joins.
    await expect(sam.getByText(`You’re reading #${name}.`)).toBeVisible();
    await send(sam, `one more thing ${s}`);
    await expect(row(sam, name)).toBeVisible();
    await sam.context().close();
  });

  test("someone who's removed loses it everywhere, the page they have open too", async ({ page, browser }) => {
    const s = Date.now();
    const name = `partners-${s}`;
    await goTo(page, CHANNELS.general);
    await make(page, name, { people: ["priya"], secret: true });
    await send(page, `the numbers ${s}`);
    const priya = await pageAs(browser, "priya");
    await goTo(priya, name);
    const link = priya.url();
    await expect(said(log(priya), `the numbers ${s}`)).toBeVisible();

    await page.getByRole("button", { name: "2 members" }).click();
    await details(page).getByRole("button", { name: "More for Priya Natarajan" }).click();
    await page.getByRole("menuitem", { name: "Remove from the channel" }).click();
    const sure = page.getByRole("dialog", { name: "Remove Priya Natarajan?" });
    await expect(sure).toContainText(`They won’t be able to read #${name} anymore.`);
    await sure.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByRole("button", { name: "1 member" })).toBeVisible();

    await expect(priya.getByText("This conversation isn't available")).toBeVisible();
    await expect(row(priya, name)).toHaveCount(0);
    await expect(priya.getByText(`the numbers ${s}`)).toHaveCount(0);
    await priya.goto(`/messages/search?q=${encodeURIComponent(`"the numbers ${s}"`)}`, { waitUntil: "commit" });
    await expect(priya.getByText(/^No messages match/)).toBeVisible();
    await priya.goto(link, { waitUntil: "commit" });
    await expect(priya.getByText("This conversation isn't available")).toBeVisible();
    await priya.context().close();
  });

  test("whoever manages a channel names it, describes it, shares that, and archives it", async ({ page, browser }) => {
    const s = Date.now();
    const name = `intake-${s}`;
    await goTo(page, CHANNELS.general);
    await make(page, name, { people: ["priya"] });
    const priya = await pageAs(browser, "priya");
    await goTo(priya, name);
    await priya.getByRole("button", { name, exact: true }).click();
    await expect(details(priya).getByRole("button", { name: "Edit name" })).toHaveCount(0);

    await page.getByRole("button", { name, exact: true }).click();
    await expect(details(page).getByRole("tab", { name: "About" })).toBeFocused();
    await expectAccessible(page);
    await details(page).getByRole("button", { name: "Edit name" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill(`New clients ${s}`);
    await page.keyboard.press("Enter");
    const renamed = `new-clients-${s}`;
    await expect(heading(page, renamed)).toBeVisible();
    await expect(row(page, renamed)).toBeVisible();
    await expect(heading(priya, renamed)).toBeVisible();
    await details(page).getByRole("button", { name: "Add what it’s for" }).click();
    await page.getByRole("textbox", { name: "What it’s for" }).fill("Who we take on, and why.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(details(page)).toContainText("Who we take on, and why.");

    await details(page).getByRole("tab", { name: /^Members/ }).click();
    await details(page).getByRole("button", { name: "More for Priya Natarajan" }).click();
    await page.getByRole("menuitem", { name: "Make a manager" }).click();
    await expect(details(page).getByRole("listitem").filter({ hasText: "Priya Natarajan" })).toContainText("Manager");
    await expectAccessible(page);
    await expect(details(priya).getByRole("button", { name: "Edit name" })).toBeVisible();

    await details(page).getByRole("tab", { name: "Settings" }).click();
    await expectAccessible(page);
    await details(page).getByRole("button", { name: "Archive channel" }).click();
    await page.getByRole("dialog", { name: `Archive #${renamed}?` }).getByRole("button", { name: "Archive channel" }).click();
    await expect(page.getByText("This channel is archived.")).toBeVisible();
    await expect(row(page, renamed)).toHaveCount(0);
    await expect(priya.getByText("This channel is archived.")).toBeVisible();
    await expect(row(priya, renamed)).toHaveCount(0);
    // It isn't among the channels there are, and what's said there leads to where it is.
    await search(priya, renamed);
    await expect(priya.getByText(`No channel matches “${renamed}”.`)).toBeVisible();
    await priya.getByRole("button", { name: "Look in archived channels" }).click();
    await expect(listed(priya)).toContainText("Archived");
    await expect(priya.getByRole("searchbox", { name: "Search channels" })).toBeFocused();
    await details(page).getByRole("button", { name: "Unarchive channel" }).click();
    await expect(row(page, renamed)).toBeVisible();
    await expect(composer(page)).toBeVisible();
    await priya.context().close();
  });

  test("a walled matter's channel is nowhere for someone behind the wall, and nobody can add them to it", async ({ page, browser }) => {
    const priya = await pageAs(browser, "priya");
    await search(priya, "ridgeway");
    await expect(priya.getByText("No channel matches “ridgeway”.")).toBeVisible();
    await priya.getByRole("searchbox", { name: "Search channels" }).fill("");
    await priya.getByRole("combobox", { name: "Which channels" }).click();
    await priya.getByRole("option", { name: "Matter channels" }).click();
    await expect(listed(priya).filter({ hasText: CHANNELS.dispute })).toHaveCount(1);
    await expect(listed(priya).filter({ hasText: "ridgeway" })).toHaveCount(0);
    await priya.context().close();

    await goTo(page, CHANNELS.ridgeway);
    await page.getByRole("button", { name: "2 members" }).click();
    await details(page).getByRole("button", { name: "Add people" }).click();
    const adding = page.getByRole("dialog", { name: `Add people to #${CHANNELS.ridgeway}` });
    await expect(adding).toContainText("Only people who can open the matter are listed.");
    await expect(adding).toContainText("Everyone who could be is in it.");
    await expect(adding.getByRole("option")).toHaveCount(0);
  });

  test("by the keyboard alone: find a channel, open it, set it, and come back to writing", async ({ page }) => {
    await goTo(page, CHANNELS.general);
    await page.keyboard.press("ControlOrMeta+Shift+l");
    await expect(heading(page, "Channels")).toBeVisible();
    await expect(page.getByRole("region", { name: "Channels" })).toBeFocused();
    await expect(page.locator("section[aria-busy]")).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("region", { name: "Channels" }).getByRole("button", { name: "Create a channel" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("searchbox", { name: "Search channels" })).toBeFocused();
    await page.keyboard.type("lease");
    await expect(listed(page)).toHaveCount(1);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(listed(page).getByRole("link")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(heading(page, "bellhaven-lease-renewal")).toBeVisible();
    await ready(page);
    await expect(composer(page)).toBeFocused();

    await page.keyboard.press("ControlOrMeta+Shift+i");
    await expect(details(page).getByRole("tab", { name: "About" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(details(page).getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const mute = details(page).getByRole("switch");
    await expect(async () => {
      if (!(await mute.evaluate((el) => el === document.activeElement))) await page.keyboard.press("Tab");
      await expect(mute).toBeFocused({ timeout: 200 });
    }).toPass();
    await page.keyboard.press("Space");
    await expect(row(page, "bellhaven-lease-renewal")).toHaveAccessibleName("bellhaven-lease-renewal channel, muted");
    await page.keyboard.press("Space");
    await expect(row(page, "bellhaven-lease-renewal")).toHaveAccessibleName("bellhaven-lease-renewal channel");
    await page.keyboard.press("Escape");
    await expect(details(page)).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
  });

  test("the lists fit a phone, and the details are a page there, closed with Back", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fits = async (what: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth), what).toBeLessThanOrEqual(390);
    for (const name of ["Channels", "Unreads", "Files", "People"]) {
      await page.goto(`/messages/${name.toLowerCase()}`, { waitUntil: "commit" });
      await expect(heading(page, name)).toBeVisible();
      await expect(page.locator("section[aria-busy]")).toHaveCount(0);
      await fits(name);
      await expectAccessible(page);
    }
    await page.goto("/messages/channels", { waitUntil: "commit" });
    await listed(page).getByRole("link", { name: new RegExp(`^${CHANNELS.dispute}`) }).click();
    // Not ready(): there's no sidebar beside a conversation here.
    await expect(composer(page)).toBeVisible();
    await expectHydrated(composer(page));
    await page.getByRole("button", { name: CHANNELS.dispute, exact: true }).click();
    await expect(composer(page)).toBeHidden();
    await fits("Details");
    await expectAccessible(page);
    await page.goBack();
    await expect(details(page)).toHaveCount(0);
    await expect(composer(page)).toBeVisible();
    await expect(heading(page, CHANNELS.dispute)).toBeVisible();
  });
});
