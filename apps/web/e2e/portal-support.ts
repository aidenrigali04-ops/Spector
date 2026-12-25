import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_STATE } from "./docs-support";

/* What the client portal's browser tests share: the firm's side of it, and a client's page before its scripts load. */

export const staffPage = async (browser: Browser, who: keyof typeof AUTH_STATE): Promise<Page> => (await browser.newContext({ storageState: AUTH_STATE[who] })).newPage();

/** A page whose own scripts never arrive: only what the server sent, as on a slow phone. */
export async function withoutScripts(client: BrowserContext): Promise<Page> {
  const page = await client.newPage();
  await page.route("**/_next/static/**", (route) => (route.request().resourceType() === "script" ? route.abort() : route.fallback()));
  return page;
}

/** Who has the portal, on a client's record. Its cards show in two places: the one on screen. */
export const portalCard = (page: Page) => page.getByRole("region", { name: /^Client portal/ }).filter({ visible: true });

export async function openClient(page: Page, name: string): Promise<void> {
  await page.goto("/clients");
  const row = page.getByRole("link", { name, exact: true }).first();
  await page.goto((await row.getAttribute("href"))!);
  await expect(portalCard(page)).toBeVisible();
}
