import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_STATE, deleteReviewTables } from "./docs-support";

/* What the client portal's browser tests share: the firm's side of it, a client's phone, and what they photograph with it. */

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

export const PHONE = { viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true };
/** How far a page can be pushed sideways, which a phone's shouldn't be. */
export const sidewaysScroll = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Whether files are really looked at: the verify service is up (`pnpm verify:dev`, or SPECTOR_E2E_VERIFY=1). */
export async function checkerRunning(): Promise<boolean> {
  try {
    return (await fetch("http://127.0.0.1:8787/health", { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

interface Chosen {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const stub = (period: string, css = "") => `<html style="${css}"><body style="margin:0;padding:48px;width:760px;font:26px/1.6 Georgia;background:#fff;color:#111">
  <h1 style="font-size:36px">Bellhaven Marine Supply Inc.</h1><p>Employee: Marcus Hale</p><p>Pay period: ${period}</p>
  <p>Regular hours 80.00 at $46.50</p><p>Gross pay $3,720.00</p><p>Federal tax $409.20</p><p>Net pay $2,783.18</p></body></html>`;

/** A pay stub in front of a camera, drawn here so no picture is kept: `dark` is one nobody could read. */
export async function stubPhoto(browser: Browser, name: string, light: "good" | "dark" = "good"): Promise<Chosen> {
  const page = await browser.newPage({ viewport: { width: 860, height: 1100 } });
  await page.setContent(stub("January 1 to January 15, 2026", light === "dark" ? "filter:blur(7px) brightness(.35)" : ""));
  const buffer = await page.screenshot({ type: "jpeg", quality: 85 });
  await page.close();
  return { name, mimeType: "image/jpeg", buffer };
}
/** One as a payroll service makes it, with words in it. */
export async function stubPdf(browser: Browser, name: string, period: string): Promise<Chosen> {
  const page = await browser.newPage();
  await page.setContent(stub(period));
  const buffer = await page.pdf({ format: "Letter" });
  await page.close();
  return { name, mimeType: "application/pdf", buffer };
}

/** Takes what a walk filed out of the matter's Records, by how each name starts: every spec shares the seeded firm. */
export const unfile = (...names: string[]): Promise<void> => deleteReviewTables(...names);

/** Files, by the button that asks for them. */
export async function choose(page: Page, button: string, files: Chosen[]): Promise<void> {
  const opens = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button }).click();
  await (await opens).setFiles(files);
}

const ORIGIN = `http://localhost:${process.env.SPECTOR_E2E_PORT ?? 3100}`;
/** One step taken at the firm by the server's test-data route (server/portal/e2e-data.ts); its answer. */
export async function plant<T = unknown>(op: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${ORIGIN}/api/portal/e2e`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(op) });
  const body = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
  if (!res.ok) throw new Error(`The test-data route said ${res.status} to ${JSON.stringify(op).slice(0, 200)}: ${body.error ?? ""}`);
  return body.result as T;
}

/** Everything the server sends a page from here on: its HTML, its data and the answers to its forms. */
export function sentTo(page: Page): { without: (words: string[]) => Promise<void> } {
  const bodies: Promise<string>[] = [];
  page.on("response", (r) => {
    if (new URL(r.url()).origin === ORIGIN && !r.url().includes("/_next/static/")) bodies.push(r.text().catch(() => ""));
  });
  return {
    /** None of these is anywhere in it, as text or as HTML writes it. */
    without: async (words) => {
      const all = (await Promise.all(bodies)).join("\n");
      expect(all.length, "the server sent something").toBeGreaterThan(0);
      const written = (w: string) => [w, w.replaceAll("&", "&amp;").replaceAll("'", "&#x27;")];
      expect(words.filter((w) => written(w).some((x) => all.includes(x)))).toEqual([]);
    },
  };
}

/** Whoever has the page open sets up their sign-in there. */
export async function signInHere(page: Page, email: string, password: string): Promise<void> {
  const send = page.getByRole("button", { name: "Set password and sign in" });
  await expect(send).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Choose a password").fill(password);
  await send.click();
}
