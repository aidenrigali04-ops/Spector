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
const FILES = join(__dirname, "help-files");
const OUT = join(__dirname, "../public/site/help");
const LIST = join(__dirname, "../src/components/site/help/pictures.json");

test.describe.configure({ mode: "default", timeout: 180_000 });
test.use({ storageState: AUTH_STATE.dana, viewport: WINDOW, deviceScaleFactor: 2, reducedMotion: "reduce" } as never);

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
        const same = box.join() === last;
        last = box.join();
        return same && box[2] > 0;
      },
      { intervals: [120], timeout: 20_000 },
    )
    .toBe(true);
  return box;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** What goes in a date box, said in words and worked out on the day the test runs, so it's never long past or on a weekend. */
function dateOf(when: string): string {
  const [day, time] = when.split(" at ") as [string, string?];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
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

async function shoot(page: Page, article: HelpArticle, n: number, box: Shot["box"]): Promise<Shot> {
  await page.addStyleTag({ content: LOCAL_ONLY });
  // Until it goes quiet, or for a moment: a page that checks for news every few seconds never does.
  await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ animations: "disabled", caret: "hide", scale: "device" });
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

/** What has to have happened before a lawyer can do it, by article. */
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
    await page.goto(article.from);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 60_000 });
    const steps: HelpStep[] = [...article.steps, { ...article.done, look: true }];
    for (const [i, step] of steps.entries()) {
      const last = i === article.steps.length;
      await test.step(`${last ? "Done" : i + 1}: ${step.say}`, async () => {
        for (const act of step.first ?? []) if (!(await put(page, act))) await settled(find(page, act.at)).then(() => press(page, act));
        const filled = last ? false : await put(page, step);
        const box = await settled(find(page, step.at));
        await wordsAreThere(page, step.say);
        if (RECORD) shots.push(await shoot(page, article, i + 1, box));
        if (step.look) return;
        if (!filled) await press(page, step);
        else if (step.key) await find(page, step.at).press(step.key);
      });
    }
    if (RECORD) {
      const taken = new Date().toISOString().slice(0, 10);
      writeFileSync(LIST, `${JSON.stringify({ ...pictures(), [article.slug]: { taken, shots } }, null, 1)}\n`);
    } else expect(pictures()[article.slug]?.shots ?? [], "Take this article's pictures with pnpm help:pictures").toHaveLength(article.steps.length + 1);
  });
}

test.afterAll(() => {
  // A full recording leaves behind only what the articles use.
  if (!RECORD || test.info().config.grep.toString() !== "/.*/" || !existsSync(OUT)) return;
  const used = new Set(Object.values(pictures()).flatMap((p) => p.shots.map((s) => basename(s.src))));
  for (const f of readdirSync(OUT)) if (f.endsWith(".avif") && !used.has(f)) rmSync(join(OUT, f));
});
