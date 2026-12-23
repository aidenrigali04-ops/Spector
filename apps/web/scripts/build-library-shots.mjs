/*
 * Retakes the pictures of Spector used in the articles, from the sample firm at /try. Run it when a screen changes:
 *   node scripts/build-library-shots.mjs http://127.0.0.1:3230 [name…]
 * Each is saved to public/site/shots at 1656 by 1000.
 */
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";

const [base = "http://127.0.0.1:3000", ...only] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next"))("sharp");
const OUT = new URL("../public/site/shots/", import.meta.url).pathname;
const browser = await chromium.launch({ channel: "chrome" });

const open = async (path, width) => {
  const page = await browser.newPage({ viewport: { width, height: 1100 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(700);
  return page;
};
const save = async (page, name, clip) => {
  const png = await page.screenshot({ clip });
  await sharp(png).resize(1656, 1000, { fit: "cover", position: "top" }).webp({ quality: 84 }).toFile(`${OUT}${name}.webp`);
  await page.close();
  console.log(name);
};

/** A screen, cut to the part the article is about. */
const screen = (path, x, y, width, at = 1440) => async (name) => save(await open(path, at), name, { x, y, width, height: Math.ceil(width / 1.656) });

/** A question asked in the sample firm, cut to its answer from the first line down. */
const answer = (question, firstLine) => async (name) => {
  const page = await open("/try", 1440);
  const box = page.locator("textarea").first();
  await box.fill(question);
  await box.press("Enter");
  const line = page.getByText(firstLine).first();
  await line.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(3500);
  const { y } = await line.boundingBox();
  await save(page, name, { x: 440, y: Math.max(0, y - 17), width: 810, height: 490 });
};

const SHOTS = {
  "answer-lease": answer("What are the risks in the Pier 4 lease?", /sign this draft yet/),
  "answer-cap": answer("Is Coastline’s liability capped?", /Not for this claim/),
  "answer-consent": answer("Which Northgate contracts need consent?", /Two of the 31/),
  cites: answer("Check the citations in our opposition brief", /I checked all three/),
  "doc-lease": screen("/try/docs/pier4lease", 245, 48, 1195),
  "client-record": screen("/try/clients/bellhaven", 565, 170, 875),
  matter: screen("/try/matters/coastline", 245, 48, 995, 1240),
  agreement: screen("/try/agreements/ag-pier4", 245, 48, 1195),
  "agreement-sent": screen("/try/agreements/ag-hassan", 245, 48, 1195),
  calendar: screen("/try/calendar", 245, 48, 1195),
};

await Promise.all(Object.entries(SHOTS).filter(([name]) => !only.length || only.includes(name)).map(([name, take]) => take(name)));
await browser.close();
