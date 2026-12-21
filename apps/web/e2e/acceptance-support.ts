import { expect, request as playwrightRequest, type APIRequestContext, type Locator, type Page } from "@playwright/test";

/*
 * Support for the acceptance list's browser tests (acceptance-*.spec.ts, M1 Slice 7). They run on main's local mode:
 * the dev server on its own PGlite database. acceptance-auth.setup.ts plants the seeded book of business through the
 * Clients test-data route (/api/crm/e2e, see src/server/crm/e2e-data.ts): Hale & Ortiz LLP, with 150 clients and
 * their matters, people, activity and tasks, and Northgate Law PLLC on its first day. Every name is invented.
 */

/** Signed-in sessions that acceptance-auth.setup.ts saves before the specs run (git-ignored). */
export const AUTH_STATE = {
  rachel: "e2e/.auth/acceptance-rachel.json",
  marcus: "e2e/.auth/acceptance-marcus.json",
  avery: "e2e/.auth/acceptance-avery.json",
} as const;

export const EMAIL = {
  rachel: "rachel.lee@haleortiz.example",
  marcus: "marcus.ortiz@haleortiz.example",
  avery: "avery.chen@northgatelaw.example",
} as const;

export const FIRM = "Hale & Ortiz LLP";
export const TIME_ZONE = "America/New_York";

type Op =
  | { op: "seed" }
  | { op: "signIn"; email: string }
  | { op: "memberId"; email: string }
  | { op: "indexRows"; view: "client_index" | "person_index" | "matter_index"; firm?: string }
  | { op: "clientId"; name: string; firm?: string };

/** Asks the test-data route, through `request` (the page's own, to keep a session it sets) or a fresh one. */
export async function testData<T>(body: Op, request?: APIRequestContext): Promise<T> {
  const own = request ? null : await playwrightRequest.newContext({ baseURL: baseURL() });
  try {
    const res = await (request ?? own!).post("/api/crm/e2e", { data: body, timeout: 0 });
    const json = (await res.json().catch(() => ({}))) as { result?: T; error?: string };
    if (!res.ok()) throw new Error(`The test-data route refused ${body.op} (${res.status()}): ${json.error ?? "no reason"}`);
    return json.result as T;
  } finally {
    await own?.dispose();
  }
}

function baseURL(): string {
  return `http://localhost:${Number(process.env.SPECTOR_E2E_PORT ?? 3100)}`;
}

/** Signs a seeded person in, in this page's browser context. */
export async function signIn(page: Page, email: string): Promise<void> {
  await testData({ op: "signIn", email }, page.request);
}

export const memberId = (email: string) => testData<string>({ op: "memberId", email });
export const clientId = (name: string, firm?: string) => testData<string>({ op: "clientId", name, firm });
export const indexRows = (view: "client_index" | "person_index" | "matter_index", firm?: string) =>
  testData<Record<string, unknown>[]>({ op: "indexRows", view, firm });

/** "1–25 of 150": which rows are showing, out of how many match. */
export const range = (page: Page) => page.getByText(/^\d+–\d+ of \d+$/);
export const shown = (n: number) => `1–${Math.min(n, 25)} of ${n}`;
export const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
export const toasts = (page: Page) => page.getByRole("status", { name: "Notifications" });

/** Presses Tab (Shift+Tab with `back`) until `target` has focus, as someone with only a keyboard does. */
export async function tabTo(page: Page, target: Locator, { back = false, max = 150 } = {}): Promise<void> {
  await expect(target).toBeAttached();
  for (let i = 0; i <= max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
  }
  throw new Error(`${max} presses of Tab never reached ${target.toString()}`);
}

/** In an open menu, listbox or radio group: arrows until `target` has focus, turning back at the end of the list. */
export async function arrowTo(page: Page, target: Locator, { key = "ArrowDown", max = 40 } = {}): Promise<void> {
  await expect(target).toBeVisible();
  const back: Record<string, string> = { ArrowDown: "ArrowUp", ArrowUp: "ArrowDown", ArrowRight: "ArrowLeft", ArrowLeft: "ArrowRight" };
  const focused = () => page.evaluate(() => document.activeElement?.outerHTML ?? "");
  let last = await focused();
  for (let i = 0; i <= max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(key);
    const now = await focused();
    if (now === last) key = back[key] ?? key;
    last = now;
  }
  throw new Error(`${max} arrow presses never reached ${target.toString()}`);
}
