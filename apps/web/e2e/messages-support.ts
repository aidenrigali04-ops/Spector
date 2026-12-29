import { expect, type Browser, type Locator, type Page } from "@playwright/test";

import AxeBuilder from "@axe-core/playwright";
import { expectHydrated } from "./docs-support";

export { expectAccessible, signInAs } from "./docs-support";

/*
 * Messages' end-to-end tests run on local mode (PGlite, Marrow & Lisle LLP), like Docs': Dana owns the firm, Sam is
 * an attorney, Priya a paralegal walled off from the Ridgeway acquisition. seed-messages.ts leaves Dana two unread
 * messages in #bellhaven-contract-dispute and an unread mention from Priya. The specs run one after another on one
 * firm, so a test that needs something unread writes it first: an earlier spec may have read what the seed left.
 */

export const MESSAGES_AUTH = {
  dana: "e2e/.auth/messages-dana.json",
  sam: "e2e/.auth/messages-sam.json",
  priya: "e2e/.auth/messages-priya.json",
} as const;

export type MessagesPerson = keyof typeof MESSAGES_AUTH;

export const CHANNELS = {
  general: "firm-general",
  client: "bellhaven-marine-supply-inc",
  dispute: "bellhaven-contract-dispute",
  ridgeway: "ridgeway-acquisition-review",
} as const;

/** A page signed in as someone, in a browser context of its own. */
export async function pageAs(browser: Browser, who: MessagesPerson): Promise<Page> {
  const context = await browser.newContext({ storageState: MESSAGES_AUTH[who] });
  return context.newPage();
}

export const sidebar = (page: Page) => page.getByRole("complementary", { name: "Conversations" });
export const composer = (page: Page) => page.getByRole("textbox", { name: /^Message / });
export const log = (page: Page) => page.getByRole("log");
/** The first unread message: the one right under the New line (whose row also holds Catch me up). */
export const firstUnread = (page: Page) => page.locator('div:has(> [role="separator"][aria-label="New messages"]) + [role="article"]');

/** Waits until the open conversation has hydrated: its composer and the sidebar answer keys and clicks. */
export async function ready(page: Page): Promise<void> {
  await expect(composer(page)).toBeVisible();
  await expectHydrated(composer(page));
  await expectHydrated(sidebar(page).getByRole("link").first());
}

/** Opens a channel from the sidebar by its name. */
export async function openChannel(page: Page, name: string): Promise<void> {
  // /messages lands on the last conversation; a click before that page answers is lost with it.
  await ready(page);
  await toChannel(page, name);
}

/** The same from one of Messages' own views, which has no composer to wait for. */
export async function toChannel(page: Page, name: string): Promise<void> {
  await sidebar(page).getByRole("link", { name: new RegExp(`^${name} channel`) }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await ready(page);
}

/** Opens the direct message with one person from the sidebar. A group's name can start with theirs, but says no status. */
export async function openDirect(page: Page, name: string): Promise<void> {
  await ready(page);
  await sidebar(page).getByRole("link", { name: new RegExp(`^${name}\\s*, (active|away)`) }).click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  await ready(page);
}

/**
 * No WCAG 2.2 A or AA violations axe can find in the menu that's open. The page behind it is left out: it's hidden from
 * screen readers while the menu keeps the keyboard, and axe takes the links there for ones that can still be reached.
 */
export async function expectMenuAccessible(page: Page): Promise<void> {
  await expect(page.getByRole("menu")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).include('[role="menu"]').analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${v.help}\n    ${n.html.slice(0, 240)}`))).toEqual([]);
}

/** Sends a message from the composer and waits for it to be stored (its row loses the pending style). */
export async function send(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await composer(page).press("Enter");
  // Saved, not just shown: the optimistic row has a pending- id until the database has it.
  await expect(log(page).locator('[role="article"]:not([data-message-id^="pending-"])').filter({ has: page.getByText(text, { exact: true }) }).last()).toBeVisible();
}

/** Points at a message and presses one of its tools. The list can move as it does, so it points again. */
export async function press(message: Locator, tool: string): Promise<void> {
  await expect(async () => {
    await message.hover({ timeout: 2_000 });
    await message.getByRole("button", { name: tool }).click({ timeout: 2_000 });
  }).toPass();
}

/** Points at a message and chooses from its menu. */
export async function choose(page: Page, message: Locator, item: string): Promise<void> {
  await press(message, "More actions");
  await page.getByRole("menuitem", { name: item }).click();
}

/** A stored message in a list (a conversation, a thread), by what it says. */
export const said = (list: Locator, text: string) => list.locator('[role="article"]:not([data-message-id^="pending-"])').filter({ hasText: text }).last();
