/*
 * Retakes the pictures of Spector from the sample firm at /try: the ones in the articles (public/site/shots), and the
 * two of its chat on Pricing and at the end of onboarding (public/site/try-ask). Run it when a screen changes:
 *   node scripts/build-library-shots.mjs http://127.0.0.1:3230 [name…]
 * Browsers keep a picture for a day, so one that can't wait needs a new name.
 */
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";

const [base = "http://127.0.0.1:3000", ...only] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next"))("sharp");
const OUT = new URL("../public/site/", import.meta.url).pathname;
const browser = await chromium.launch({ channel: "chrome" });

const open = async (path, width, height = 1100) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(700);
  return page;
};
const save = async (page, name, clip, [width, height] = [1656, 1000]) => {
  const png = await page.screenshot({ clip });
  await sharp(png).resize(width, height, { fit: "cover", position: "top" }).webp({ quality: 84 }).toFile(`${OUT}${name}.webp`);
  await page.close();
  console.log(name);
};

/** A screen, cut to the part the article is about. */
const screen = (path, x, y, width, at = 1440) => async (name) => save(await open(path, at), name, { x, y, width, height: Math.ceil(width / 1.656) });

/** A question asked in the sample firm without the case a new chat opens with, cut to its answer from the first line down. */
const answer = (question, firstLine, width = 810) => async (name) => {
  const page = await open("/try", 1440);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Remove / }).first().click();
  await main.getByRole("combobox", { name: "Message Spector" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(question, { delay: 10 });
  await page.waitForTimeout(800);
  await page.keyboard.press("Enter");
  const line = main.getByText(firstLine).first();
  await line.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3500);
  const { y } = await line.boundingBox();
  await save(page, name, { x: 845 - width / 2, y: Math.max(0, y - 17), width, height: Math.ceil(width / 1.656) });
};

/** The question a new chat opens with, answered: the top left of its page, `shown` in size, on a screen `at` by `high`. */
const firstAnswer = (at, high, shown, size) => async (name) => {
  const page = await open("/try", at, high);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Review file", exact: true }).click();
  await main.getByText("6 sources checked").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(800);
  const { x, y } = await main.boundingBox();
  await save(page, name, { x, y, width: shown[0], height: shown[1] }, size);
};

const SHOTS = {
  "shots/answer-lease": answer("Review the Pier 4 lease for risks", /sign this draft yet/),
  "shots/answer-cap": answer("Does the liability cap in the supply agreement apply to our claim?", /Not to a claim about corrosion/, 770),
  "shots/answer-consent": answer("Which contracts need consent in the diligence memo?", /Two of the 31/, 830),
  "shots/cites": answer("Check the citations in our opposition brief", /citations verified/, 838),
  "shots/doc-lease": screen("/try/docs/pier4lease", 245, 48, 1195),
  "shots/client-record": screen("/try/clients/bellhaven", 565, 170, 875),
  "shots/matter": screen("/try/matters/coastline", 245, 48, 995, 1240),
  "shots/agreement": screen("/try/agreements/ag-pier4", 245, 48, 1195),
  "shots/agreement-sent": screen("/try/agreements/ag-hassan", 245, 48, 1195),
  "shots/calendar": screen("/try/calendar", 245, 48, 1195),
  // On a desk down to the box, whole; on a phone only what is above it.
  "try-ask": firstAnswer(1349, 715, [1104, 667], [1656, 1000]),
  "try-ask-m": firstAnswer(360, 900, [360, 434], [720, 868]),
};

await Promise.all(Object.entries(SHOTS).filter(([name]) => !only.length || only.includes(name.split("/").at(-1))).map(([name, take]) => take(name)));
await browser.close();
