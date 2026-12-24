/*
 * The scenes that stand for Meetings and Messages where other pages link to them: each page's own hero without its
 * words, saved to public/site/scenes at the sizes scene.tsx asks for. Run it against a running site after changing one
 * of those heroes: `node scripts/build-product-scenes.mjs http://127.0.0.1:3210 [page ...]`.
 */
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
// Next brings sharp along; it's the only one here that writes AVIF.
const sharp = createRequire(require.resolve("next/package.json"))("sharp");

/** What each page wears for its picture. */
const SCENES = {
  meetings: `.mtg-in { max-width: none; display: block; padding: 0; } .mtg-words { display: none; }
    .pad-stage { --pad: 600px; width: 800px; height: 900px; margin: 0 auto; } .pad { left: 70px; top: 64px; height: 900px; }`,
  messages: `.wire-in { max-width: none; display: block; padding: 0; } .wire-says { display: none; }
    .wire-stage { height: 900px; } .wire-box { right: auto; left: 370px; top: -40px; width: 840px; }`,
};
const base = process.argv[2] ?? "http://127.0.0.1:3000";
/** Name pages after the address to take only those. */
const only = process.argv.slice(3);
const out = new URL("../public/site/scenes/", import.meta.url).pathname;
const browser = await chromium.launch();
for (const [slug, css] of Object.entries(SCENES)) {
  if (only.length && !only.includes(slug)) continue;
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" });
  await page.goto(`${base}/product/${slug}`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: `header, nextjs-portal { visibility: hidden !important; } .cloud-hero { height: 912px; } .cloud-hero::after { display: none; } ${css}` });
  // A message on its way: words on every tight string.
  await page.evaluate(() => {
    for (const who of ["dana", "priya", "lee"]) {
      const words = document.querySelector(`[data-part="words-${who}"]`);
      if (!words) return;
      words.textContent = "The receipt came in";
      words.setAttribute("startOffset", "26");
    }
  });
  await page.waitForTimeout(400);
  const shot = await page.screenshot({ clip: { x: 0, y: 0, width: 1600, height: 900 }, animations: "disabled" });
  await page.close();
  for (const width of [960, 1600, 2400]) await sharp(shot).resize({ width }).avif({ quality: 58 }).toFile(`${out}${slug}-${width}.avif`);
  await sharp(shot).resize({ width: 1600 }).webp({ quality: 80 }).toFile(`${out}${slug}-1600.webp`);
}
await browser.close();
