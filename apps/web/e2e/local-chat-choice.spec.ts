import { expect, test, type Browser, type Page } from "@playwright/test";
import { AUTH_STATE, expectAccessible } from "./docs-support";

/*
 * Chat follows AI use on the client's page (server/chat/client-choice.ts), on local mode's seeded firm: the box says so
 * before anyone types, a question there is refused in words, and everything else goes on. The client's choice is put
 * back after each test, since the specs of a run share one firm.
 */

/** Bellhaven Marine Supply Inc. (SEED.clients.bellhaven). */
const CLIENT = "5eed0000-0000-4000-8000-0000000c11e1";
const NOTICE = "This client declined AI use, so Spector doesn't read their records. It's under AI use on the client's page.";

/** Sets AI use on the client's own page, as a person does; says what it was. */
async function choose(page: Page, to: string): Promise<string> {
  await page.goto(`/clients/${CLIENT}`);
  const edit = page.getByRole("button", { name: "Edit AI use" });
  await expect(edit).toBeVisible({ timeout: 45_000 });
  const row = page.locator('dt:text-is("AI use") + dd');
  const was = /Declined|Allowed|Not on file/.exec(await row.innerText())![0];
  if (was === to) return was;
  // The page's own buttons work once it has woken up.
  await expect(async () => {
    await edit.click();
    await expect(page.getByRole("option", { name: to })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined);
  await page.getByRole("option", { name: to }).click();
  await saved;
  await expect(row).toContainText(to);
  return was;
}

async function declined(browser: Browser, more: Parameters<Browser["newContext"]>[0], then: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ storageState: AUTH_STATE.dana, reducedMotion: "reduce", ...more });
  const page = await context.newPage();
  const was = await choose(page, "Declined");
  try {
    await then(page);
  } finally {
    await choose(page, was);
    await context.close();
  }
}
const box = (page: Page) => page.getByRole("combobox", { name: "Message Spector" });
const dock = (page: Page) => page.locator("[data-composer-dock]");

test("the box says so before anyone types, a question is refused in words, and /remember still works", async ({ browser }) => {
  await declined(browser, { viewport: { width: 1280, height: 860 } }, async (page) => {
    await page.goto(`/dashboard?client=${CLIENT}`);
    await expect(dock(page).getByText(NOTICE)).toBeVisible({ timeout: 45_000 });
    await expectAccessible(page);

    await box(page).click();
    await page.keyboard.type("What is the capital of Australia?");
    const [answer] = await Promise.all([page.waitForResponse((r) => /\/api\/chats\/[0-9a-f-]{36}\/messages$/.test(r.url())), page.keyboard.press("Enter")]);
    expect(answer.status()).toBe(403);
    await expect(page.getByTestId("chat-turn").getByRole("alert")).toContainText(NOTICE);
    // The chat is made and the address is its own: it says so there too, after a reload.
    await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}$/);
    await page.reload();
    await expect(dock(page).getByText(NOTICE)).toBeVisible({ timeout: 45_000 });
    await box(page).click();
    await page.keyboard.type("/remember They like a call first");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("chat-turn").last()).toContainText("Remembered.", { timeout: 45_000 });
  });
});

test("a chat about nothing of theirs is answered as before, and says nothing", async ({ browser }) => {
  await declined(browser, { viewport: { width: 1280, height: 860 } }, async (page) => {
    await page.goto("/dashboard");
    await expect(box(page)).toBeVisible({ timeout: 45_000 });
    await expect(dock(page).getByText(NOTICE)).toHaveCount(0);
    await box(page).click();
    await page.keyboard.type("What is the capital of Australia?");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("chat-turn")).toContainText("Canberra is the capital of Australia.", { timeout: 45_000 });
  });
});

test("on a phone the words are read whole, with nothing cut off", async ({ browser }) => {
  await declined(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, async (page) => {
    await page.goto(`/dashboard?client=${CLIENT}`);
    const said = dock(page).getByText(NOTICE);
    await expect(said).toBeVisible({ timeout: 45_000 });
    await expect(said).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expectAccessible(page);
  });
});
