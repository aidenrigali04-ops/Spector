/*
 * The landing page's five doors to the practice pages: a piece of each page's own hero, without its words, saved to
 * public/site/practice. Run it against a running site after changing one of those heroes:
 * `node scripts/build-practice-doors.mjs http://127.0.0.1:3210 [page ...]`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

/** What's saved, in pixels: twice the size a door has on the page. */
const WIDTH = 480;
const HEIGHT = 640;

/** The screen each hero is taken on, what's hidden from it, and the left, top and width of the piece that's kept. */
const DOORS = {
  "estate-planning": { screen: [1440, 900], hide: ".est-words, .est-will, .est-tag:not(.is-front)", at: [543, 62, 354] },
  litigation: { screen: [1440, 900], hide: ".lit-words", at: [630, 196, 450] },
  "real-estate": { screen: [1440, 900], hide: "h1, h1 ~ *, .land-tool, .land-post:has(.land-sign)", at: [762, 62, 500] },
  "business-law": { screen: [320, 700], hide: ".bus-under, .bus-bit:is([data-bit=a], [data-bit=b], [data-bit=c], [data-bit=d])", at: [6, 62, 236] },
  "family-law": { screen: [1440, 900], hide: ".dome-words, .dome-hint, .dome-count", at: [268, 62, 420] },
};
const base = process.argv[2] ?? "http://127.0.0.1:3000";
/** Name pages after the address to take only those. */
const only = process.argv.slice(3);
const out = new URL("../public/site/practice/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const press = await browser.newPage();
for (const [slug, { screen, hide, at }] of Object.entries(DOORS)) {
  if (only.length && !only.includes(slug)) continue;
  const [x, y, width] = at;
  const page = await browser.newPage({ viewport: { width: screen[0], height: screen[1] }, deviceScaleFactor: 3, reducedMotion: "reduce" });
  await page.goto(`${base}/for/${slug}`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: `header, nextjs-portal, ${hide} { visibility: hidden !important; }` });
  const shot = await page.screenshot({ clip: { x, y, width, height: (width * HEIGHT) / WIDTH }, animations: "disabled" });
  await page.close();
  const webp = await press.evaluate(
    async ([src, w, h]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${src}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const ink = canvas.getContext("2d");
      ink.imageSmoothingQuality = "high";
      ink.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL("image/webp", 0.82).split(",")[1];
    },
    [shot.toString("base64"), WIDTH, HEIGHT],
  );
  writeFileSync(`${out}${slug}.webp`, Buffer.from(webp, "base64"));
}
await browser.close();
