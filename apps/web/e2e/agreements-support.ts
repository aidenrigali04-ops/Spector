import { expect as baseExpect, type Browser, type Page } from "@playwright/test";
import { expectAccessible, expectHydrated } from "./docs-support";

/*
 * What the Agreements browser tests share, on local mode's seeded firm: the seeded engagement letter, copying a signing
 * link from the Outbox as a lawyer passing it on would, and signing as whoever the link belongs to.
 */

/** Most steps here are a server action on PGlite under next dev (approve, send, sign, duplicate): they get longer. */
const expect = baseExpect.configure({ timeout: 45_000 });

export const LETTER = "Engagement letter · Bellhaven lease renewal";
/** The letter's id: SEED_AGREEMENTS.engagementDraft in packages/db/src/seed-agreements.ts. */
export const LETTER_ID = "a9ee1000-0000-4000-8000-000000000007";
export const CLIENT_SIGNER = "Jordan Pike";

/** Opens an agreement's page, and waits for its title. */
export async function openAgreement(page: Page, id: string, title: string): Promise<void> {
  await page.goto(`/agreements/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** The Outbox's row for this agreement's signing request to one person, if there is one. */
export function requestRow(page: Page, title: string, to: string) {
  return page
    .getByRole("listitem")
    .filter({ hasText: "Signing request" })
    .filter({ hasText: to })
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
}

/** Copies one person's signing link from the Outbox, as a lawyer passing it on would, and reads it back. */
export async function copyLinkFromOutbox(page: Page, title: string, to: string): Promise<string> {
  await page.goto("/agreements/outbox");
  await expect(page.getByRole("heading", { level: 1, name: "Outbox" })).toBeVisible();
  const row = requestRow(page, title, to);
  await expect(row).toHaveCount(1);
  const copy = row.getByRole("button", { name: "Copy link" });
  await expectHydrated(copy);
  await expectAccessible(page);
  await copy.click();
  await expect(page.getByText(`Link copied. Paste it in your message to ${to}.`)).toBeVisible();
  // Noted as sent on, it leaves the messages still waiting.
  await expect(row).toHaveCount(0);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/sign\/[^/?#]+$/);
  return link;
}

/**
 * Signs on a signing page as whoever it belongs to, on a wide screen: agree to sign electronically in the panel, start,
 * adopt a typed signature in each box left to sign, finish. A client stays on the page, which says where it stands; a
 * member who opened it from Spector is taken back to the agreement. Checks with axe once it's open and once it's signed.
 */
export async function signOnPage(page: Page, name: string, inSpector = false): Promise<void> {
  const start = page.getByRole("button", { name: "Start signing" });
  await expect(start).toBeVisible();
  await expectHydrated(start);
  await expectAccessible(page);
  await page.getByRole("checkbox", { name: "I agree to use electronic records and signatures for this agreement." }).check();
  await start.click();

  const finish = page.getByRole("button", { name: "Finish signing" });
  const box = page.getByRole("button", { name: /: (sign|initial) here$/ });
  // Each box the signer fills, until the panel's button says there's none left.
  for (let i = 0; i < 10 && !(await finish.isVisible()); i++) {
    await box.first().click();
    const adopt = page.getByRole("dialog", { name: /^Adopt your (signature|initials)$/ });
    await expect(adopt).toBeVisible();
    const typed = adopt.getByRole("textbox", { name: /^Your (full name|initials)$/ });
    if ((await typed.inputValue()) === "") await typed.fill(name);
    await adopt.getByRole("button", { name: /^Adopt and (sign|initial)$/ }).click();
    await expect(adopt).toBeHidden();
  }
  await expect(box).toHaveCount(0);
  await finish.click();
  if (inSpector) {
    // Saving the signature, then the agreement's page: under next dev, its first compile can take a while.
    await expect(page).toHaveURL(/\/agreements\/[^/?#]+$/, { timeout: 60_000 });
    await expect(page).toHaveTitle(/^Agreement/);
  } else await expect(page.getByRole("region", { name: "Where this agreement stands" })).toBeVisible();
  await expectAccessible(page);
}

/** A browser context with nobody signed in: the client's own browser. */
export async function asTheClient(browser: Browser, link: string, name = CLIENT_SIGNER): Promise<void> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const page = await context.newPage();
    await page.goto(link);
    await signOnPage(page, name);
  } finally {
    await context.close();
  }
}
