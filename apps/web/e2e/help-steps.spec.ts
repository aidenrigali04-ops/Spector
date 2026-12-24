import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { ARTICLES } from "../src/components/site/help/articles";
import type { Act, Control, HelpArticle, HelpStep, Pictures, Shot } from "../src/components/site/help/types";
import { AUTH_STATE, expectHydrated } from "./docs-support";

/*
 * The help center's steps, carried out in the product (S22). `pnpm e2e:help` does what every article says, as Dana at
 * the seeded firm, and fails when a control is gone, renamed, or not where the article says it is.
 *
 * `pnpm help:pictures` does the same and takes the articles' pictures again: one for each step, with the place to look
 * at, into public/site/help and components/site/help/pictures.json. Add `-g "add a client"` for one article alone.
 */

const RECORD = process.env.SPECTOR_HELP_RECORD === "1";
const WINDOW = { width: 1280, height: 800 };
/** How near the window's edge a place to look may be, before the page is moved to bring it in. */
const EDGE = 28;
const FILES = join(__dirname, "help-files");
const OUT = join(__dirname, "../public/site/help");
const LIST = join(__dirname, "../src/components/site/help/pictures.json");

test.describe.configure({ mode: "default", timeout: 180_000 });
// A person's browser lets a button copy something. Without it, a picture would show the words for when that fails.
test.use({ storageState: AUTH_STATE.dana, viewport: WINDOW, deviceScaleFactor: 2, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] } as never);

const pictures = (): Record<string, Pictures> => JSON.parse(readFileSync(LIST, "utf8")) as Record<string, Pictures>;
/** Pictures already saved in this run, by what's in them: the same screen is kept once. */
const saved = new Map<string, string>();

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function find(page: Page, c: Control): Locator {
  const within = c.inside ? find(page, c.inside) : page;
  const name = c.begins ? new RegExp(`^${escaped(c.name)}`, "i") : c.name;
  const found = c.role === "text" ? within.getByText(name, { exact: !c.begins }) : within.getByRole(c.role, { name, exact: !c.begins });
  return found.filter({ visible: true }).nth(c.nth ?? 0);
}

/** Waits until it's there, whole and still: drawers slide in, and next dev builds a page the first time it's opened. */
async function settled(at: Locator): Promise<[number, number, number, number]> {
  await expect(at).toBeVisible({ timeout: 60_000 });
  let last = "";
  let moved = false;
  let box: [number, number, number, number] = [0, 0, 0, 0];
  await expect
    .poll(
      async () => {
        // A list that loads again puts a new row where the old one was, so every look finds it afresh.
        const b = await at.scrollIntoViewIfNeeded({ timeout: 2_000 }).then(
          () => at.boundingBox({ timeout: 2_000 }),
          () => null,
        );
        box = b ? [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] : [0, 0, 0, 0];
        if (b && !moved && b.height < WINDOW.height / 2 && (b.y < EDGE || b.y + b.height > WINDOW.height - EDGE)) {
          moved = true;
          await at.evaluate((el) => el.scrollIntoView({ block: "center" }));
          return false;
        }
        const same = box.join() === last;
        last = box.join();
        return same && box[2] > 0;
      },
      { intervals: [120], timeout: 20_000 },
    )
    .toBe(true);
  const [, y, , h] = box;
  expect(h > WINDOW.height / 2 || (y >= 0 && y + h <= WINDOW.height), `${at} can be scrolled into the window: it's from ${y} to ${y + h}`).toBe(true);
  return box;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The day in New York, where the sample firm is and the site's own calendar runs. */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

/** What goes in a date box, said in words and worked out on the day the test runs, so it's never long past or on a weekend. */
function dateOf(when: string): string {
  const [day, time] = when.split(" at ") as [string, string?];
  const d = new Date(`${today()}T12:00:00Z`);
  const weekday = DAYS.indexOf(day.replace("next ", ""));
  if (day === "yesterday") d.setUTCDate(d.getUTCDate() - 1);
  else if (weekday < 0) throw new Error(`A date box can take "yesterday" or "next Wednesday", not "${when}"`);
  else do d.setUTCDate(d.getUTCDate() + 1);
    while (d.getUTCDay() !== weekday);
  return `${d.toISOString().slice(0, 10)}${time ? `T${time}` : ""}`;
}

/** Types or chooses. Pressing is apart, because a picture comes between finding a button and pressing it. */
async function put(page: Page, act: Act): Promise<boolean> {
  const at = find(page, act.at);
  if (act.type !== undefined) {
    await settled(at);
    await at.click();
    await at.fill((await at.getAttribute("type"))?.startsWith("date") ? dateOf(act.type) : act.type);
  } else if (act.choose !== undefined) await at.selectOption({ label: act.choose });
  else if (act.select) {
    await settled(at);
    // A menu that has just closed takes the keyboard back a moment later, so it's looked at again after one.
    await expect(async () => {
      await at.click({ clickCount: 3 });
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => !!document.activeElement?.closest("[contenteditable=true]") && !getSelection()?.isCollapsed)).toBe(true);
    }).toPass({ timeout: 20_000 });
  } else if (act.write !== undefined) {
    await page.keyboard.type(act.write);
    await expect(at).toContainText(act.write);
  } else return false;
  return true;
}

/** One thing with no picture of its own. */
async function carryOut(page: Page, act: Act): Promise<void> {
  if (!act.look && (await put(page, act))) return;
  await settled(find(page, act.at));
  if (!act.look) await press(page, act);
}

async function press(page: Page, act: Act): Promise<void> {
  const at = find(page, act.at);
  // A page that would open beside this one opens here, where the next step looks for it.
  await at.evaluate((el) => el.removeAttribute("target"));
  const chooser = act.attach === undefined ? null : page.waitForEvent("filechooser");
  if (act.key) await at.press(act.key);
  else await at.click();
  await (await chooser)?.setFiles(join(FILES, act.attach!));
}

/** The words a step puts in bold are what the reader looks for: each is on the screen, as text or as a control's name. */
async function wordsAreThere(page: Page, say: string): Promise<void> {
  for (const [, words] of say.matchAll(/\*\*(.+?)\*\*/g)) {
    const text = page.getByText(words!, { exact: false }).filter({ visible: true });
    const named = page.locator(`[aria-label*=${JSON.stringify(words)} i]`).filter({ visible: true });
    const placeholder = page.getByPlaceholder(words!).filter({ visible: true });
    await expect(text.or(named).or(placeholder).first(), `“${words}” is on the screen`).toBeVisible();
  }
}

/** Only this computer has these: a visitor's Spector never shows them, so neither does a picture. */
const LOCAL_ONLY = `[data-local-only], nextjs-portal { display: none !important; }`;
/** Not finished: rows still loading, or a button still saving. */
const UNFINISHED = '[aria-busy="true"], .animate-breathe';

/**
 * Waits until nothing on the screen is about to change: what was typed has been answered, nothing is loading, no
 * message lies over the place to look, and no hint is left from the last thing pressed.
 */
async function quiet(page: Page, at: Locator, step: HelpStep): Promise<void> {
  // A list that finds as you type waits for a pause first.
  if (step.type !== undefined || step.write !== undefined) await page.waitForTimeout(600);
  // Until it goes quiet, or for a moment: a page that checks for news every few seconds never does.
  await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => undefined);
  await expect(page.locator(UNFINISHED).filter({ visible: true })).toHaveCount(0, { timeout: 20_000 });
  const hints = page.getByRole("tooltip").filter({ visible: true });
  if (!step.hover && (await hints.count())) {
    // It's under the pointer, or its button has the keyboard.
    await page.mouse.move(WINDOW.width / 2, 2);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(hints).toHaveCount(0);
  }
  // A menu that closes gives the keyboard back to its button, and the outline there looks like a second place to look.
  await page.evaluate(() => {
    const on = document.activeElement as HTMLElement | null;
    if (on?.matches("button:not([role]), a:not([role])")) on.blur();
  });
  const messages = page.getByRole("status", { name: "Notifications" }).locator(":scope > *");
  await expect
    .poll(
      async () => {
        const place = await at.boundingBox();
        const over = await messages.evaluateAll((all) => all.map((m) => m.getBoundingClientRect().toJSON() as DOMRect));
        return !!place && over.some((m) => m.left < place.x + place.width && place.x < m.right && m.top < place.y + place.height && place.y < m.bottom);
      },
      { timeout: 12_000 },
    )
    .toBe(false);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * As a lawyer in the U.S. sees it on Spector's own site. A date box shows the day the way this computer is set, which
 * may be day first, so for the picture it's given the words with the month first; and this computer's address gives way
 * to the site's. Then everything is put back as it was.
 */
async function asVisitorsSeeIt<T>(page: Page, picture: () => Promise<T>): Promise<T> {
  const undo = await page.evaluateHandle(() => {
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input[type="date"], input[type="datetime-local"]')].filter((el) => el.getClientRects().length);
    const icon = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 3h-1V1h-2v2H7V1H5v2H4a2 2 0 0 0-2 2v16c0 1.1.9 2 2 2h16a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 18H4V8h16z"/></svg>')}")`;
    const back = boxes.map((el) => {
      const { type, value } = el;
      const style = el.getAttribute("style");
      const [day = "", time = ""] = value.split("T");
      const [y, m, d] = day.split("-");
      const hour = Number(time.slice(0, 2));
      const said = value ? `${m}/${d}/${y}${time ? `, ${String(hour % 12 || 12).padStart(2, "0")}:${time.slice(3, 5)} ${hour < 12 ? "AM" : "PM"}` : ""}` : `mm/dd/yyyy${type === "date" ? "" : ", --:-- --"}`;
      const right = getComputedStyle(el).paddingRight;
      el.type = "text";
      el.value = said;
      el.style.background = `${icon} no-repeat right ${right} center / 14px`;
      el.style.fontVariantNumeric = "tabular-nums";
      return () => {
        el.type = type;
        el.value = value;
        if (style === null) el.removeAttribute("style");
        else el.setAttribute("style", style);
      };
    });
    const here = /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/g;
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      const was = node.nodeValue ?? "";
      if (was.search(here) < 0) continue;
      node.nodeValue = was.replace(here, "https://spector.example");
      back.push(() => void (node.nodeValue = was));
    }
    return () => back.forEach((put) => put());
  });
  const taken = await picture();
  await undo.evaluate((put) => put());
  return taken;
}

/** The part of the place to look that the window shows: a document runs on below it. */
const inWindow = ([x, y, w, h]: Shot["box"]): Shot["box"] => {
  const [left, top] = [Math.max(x, 8), Math.max(y, 8)];
  return [left, top, Math.min(x + w, WINDOW.width - 8) - left, Math.min(y + h, WINDOW.height - 8) - top];
};

async function shoot(page: Page, article: HelpArticle, n: number, step: HelpStep): Promise<Shot> {
  const at = find(page, step.at);
  await page.addStyleTag({ content: LOCAL_ONLY });
  await quiet(page, at, step);
  const box = inWindow(await settled(at));
  const png = await asVisitorsSeeIt(page, () => page.screenshot({ animations: "disabled", caret: "hide", scale: "device" }));
  const key = createHash("sha256").update(png).digest("hex");
  let src = saved.get(key);
  if (!src) {
    // sharp comes with Next, which uses it for its own images.
    const sharp = createRequire(require.resolve("next/package.json"))("sharp") as {
      (b: Buffer): { avif(o: object): { toBuffer(): Promise<Buffer> } };
      concurrency(threads: number): number;
    };
    // Two threads and a middling effort: a tenth bigger than the smallest it can be, and the computer stays usable.
    sharp.concurrency(2);
    const name = `${article.slug}-${n}.avif`;
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, name), await sharp(png).avif({ quality: 48, effort: 3 }).toBuffer());
    src = `/site/help/${name}`;
    saved.set(key, src);
  }
  return { src, box };
}

/** Someone else in the sample data, signed in the way a developer does it. */
async function signInAs(page: Page, first: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: `Sign in as ${first}` }).first();
  await expectHydrated(button);
  await button.click();
  await page.waitForURL((u) => u.pathname === "/dashboard", { timeout: 120_000 });
}

/** What someone outside the firm has done first, by article. What the firm itself has done is the article's `before`. */
const BEFORE: Record<string, (browser: Browser) => Promise<void>> = {
  // Somebody found Elena in the directory and wrote to her.
  "answer-someone-who-wrote": async (browser) => {
    const visitor = await (await browser.newContext({ storageState: undefined })).newPage();
    await visitor.goto("/lawyers/elena-park");
    const send = visitor.getByRole("button", { name: "Send request" });
    await expectHydrated(send);
    await visitor.getByLabel("Your name").fill("Maya Chen");
    await visitor.getByLabel("Email").fill("maya.chen@example.com");
    await visitor.getByLabel("What's it about?").fill("I'm moving to Queens for work and need to change our custody schedule.");
    await visitor.getByLabel("Who else is involved?").fill("Theo Chen");
    await send.click();
    await expect(visitor.getByText("Your request is on its way")).toBeVisible();
    await visitor.context().close();
  },
};

for (const article of ARTICLES) {
  test(`How do I ${article.ask}?`, async ({ page, browser }) => {
    const shots: Shot[] = [];
    await BEFORE[article.slug]?.(browser);
    if (article.as) await signInAs(page, article.as);
    const begin = async () => {
      await page.goto(article.from);
      await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 60_000 });
    };
    if (article.before) {
      await begin();
      for (const act of article.before) await carryOut(page, act);
    }
    await begin();
    const steps: HelpStep[] = [...article.steps, { ...article.done, look: true }];
    for (const [i, step] of steps.entries()) {
      const last = i === article.steps.length;
      await test.step(`${last ? "Done" : i + 1}: ${step.say}`, async () => {
        for (const act of step.first ?? []) await carryOut(page, act);
        const filled = last ? false : await put(page, step);
        if (step.hover) await find(page, step.at).hover();
        await settled(find(page, step.at));
        await wordsAreThere(page, step.say);
        if (RECORD) shots.push(await shoot(page, article, i + 1, step));
        if (step.look) return;
        if (!filled) await press(page, step);
        else if (step.key) await find(page, step.at).press(step.key);
      });
    }
    if (RECORD) {
      writeFileSync(LIST, `${JSON.stringify({ ...pictures(), [article.slug]: { taken: today(), shots } }, null, 1)}\n`);
    } else expect(pictures()[article.slug]?.shots ?? [], "Take this article's pictures with pnpm help:pictures").toHaveLength(article.steps.length + 1);
  });
}

test.afterAll(() => {
  // A full recording leaves behind only what the articles use.
  if (!RECORD || test.info().config.grep.toString() !== "/.*/" || !existsSync(OUT)) return;
  const used = new Set(Object.values(pictures()).flatMap((p) => p.shots.map((s) => basename(s.src))));
  for (const f of readdirSync(OUT)) if (f.endsWith(".avif") && !used.has(f)) rmSync(join(OUT, f));
});
