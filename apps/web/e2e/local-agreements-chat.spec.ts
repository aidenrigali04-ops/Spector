import { expect as baseExpect, test, type Page } from "@playwright/test";
import { LETTER, LETTER_ID, openAgreement } from "./agreements-support";
import { AUTH_STATE, expectAccessible } from "./docs-support";

/*
 * A chat that stays with its agreement (docs/phases/m6-agreements-next.md, slice 25), on local mode's seeded firm with
 * recorded replies: asked beside the agreement, there after a reload, on its own page and back, and behind the wall.
 */

const expect = baseExpect.configure({ timeout: 45_000 });
test.setTimeout(240_000);
test.use({ storageState: AUTH_STATE.dana });

/** The NDA on Ridgeway's walled matter: SEED_AGREEMENTS.ndaWalledDraft in packages/db/src/seed-agreements.ts. */
const NDA_ID = "a9ee1000-0000-4000-8000-000000000004";

const panel = (page: Page) => page.getByRole("complementary", { name: /^Spector on this agreement/ });
const box = (page: Page) => panel(page).getByRole("textbox", { name: "Ask Spector about this agreement" });

/** Opens Spector beside the agreement with its shortcut: pressed until the page, which listens once it's hydrated, takes it. */
async function openSpector(page: Page) {
  const ai = page.getByRole("button", { name: "AI: ask Spector about this agreement" });
  await expect(async () => {
    if ((await ai.getAttribute("aria-pressed")) !== "true") await page.keyboard.press("ControlOrMeta+j");
    await expect(ai).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 });
  }).toPass();
  await expect(box(page)).toBeFocused();
}
/** Asks in the panel, and waits for the whole answer. */
async function ask(page: Page, question: string) {
  await box(page).fill(question);
  await page.keyboard.press("Enter");
  await expect(panel(page).getByText(question, { exact: true })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Stop answering" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "New chat" })).toBeEnabled();
}

test("a chat beside an agreement is there after a reload, on its own page, and back", async ({ page }) => {
  await openAgreement(page, LETTER_ID, LETTER);
  await openSpector(page);
  await ask(page, "Does it cover filing fees?");

  // The address keeps the panel open, so a reload shows the chat without asking for it.
  await page.reload();
  await expect(panel(page).getByText("Does it cover filing fees?", { exact: true })).toBeVisible();
  await expectAccessible(page);

  // On its own page, with the way back to the agreement.
  await panel(page).getByRole("link", { name: "Open this chat on its own page" }).click();
  await expect(page).toHaveURL(/\/chats\/[0-9a-f-]{36}$/);
  const back = page.getByRole("navigation").getByRole("link", { name: LETTER });
  await expect(back).toBeVisible();
  await expectAccessible(page);
  const composer = page.getByRole("combobox", { name: "Message Spector" });
  await composer.click();
  await page.keyboard.type("And how does it end?");
  await page.keyboard.press("Enter");
  // The page's own questions name what they read after them.
  await expect(page.getByRole("main").getByText(/^And how does it end\?/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop answering" })).toHaveCount(0);

  // Back to the agreement, by the browser's Back or by the link: what was asked since is there too.
  const both = async () => {
    await expect(page).toHaveURL(new RegExp(`/agreements/${LETTER_ID}`));
    for (const question of ["Does it cover filing fees?", "And how does it end?"]) await expect(panel(page).getByText(question, { exact: true })).toBeVisible();
  };
  await page.goBack();
  await both();
  await page.goForward();
  await back.click();
  await both();

  // A new one puts it away; from then on the new one is what comes back.
  await panel(page).getByRole("button", { name: "New chat" }).click();
  await expect(panel(page).getByText("Does it cover filing fees?", { exact: true })).toHaveCount(0);
  await expect(box(page)).toBeFocused();
  await ask(page, "Who pays for travel?");
  await page.goto(`/agreements/${LETTER_ID}?ai=1`);
  await expect(panel(page).getByText("Who pays for travel?", { exact: true })).toBeVisible();
  await expect(panel(page).getByText("Does it cover filing fees?", { exact: true })).toHaveCount(0);
});

test("a chat on an agreement behind the Ridgeway wall isn't there for Priya, shared with the firm or not", async ({ page, browser }) => {
  const made = await page.request.post("/api/chats", { data: { scope: { kind: "agreement", agreementId: NDA_ID } } });
  expect(made.status()).toBe(200);
  const { id } = (await made.json()) as { id: string };
  expect((await page.request.put(`/api/chats/${id}/shares`, { data: { firm: true, members: [] } })).status()).toBe(204);
  await page.goto(`/chats/${id}`);
  await expect(page.getByRole("navigation").getByRole("link", { name: /^Mutual NDA/ })).toBeVisible();

  const context = await browser.newContext({ storageState: AUTH_STATE.priya });
  const priyas = await context.newPage();
  await priyas.goto(`/chats/${id}`);
  await expect(priyas.getByText("Mutual NDA")).toHaveCount(0);
  await expect(priyas.getByRole("combobox", { name: "Message Spector" })).toHaveCount(0);
  const listed = (await (await context.request.get("/api/chats?limit=50")).json()) as { chats: { id: string }[] };
  expect(listed.chats.map((c) => c.id)).not.toContain(id);
  expect((await context.request.post("/api/chats", { data: { scope: { kind: "agreement", agreementId: NDA_ID } } })).status()).toBe(404);
  await context.close();
});
