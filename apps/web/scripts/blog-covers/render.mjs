/*
 * Draws the blog's covers. `node scripts/blog-covers/render.mjs` makes every one; name slugs to make only those, and
 * add --draft for a quick, grainy look in .spector-data/covers. Each article gets, in public/site/blog:
 *   <slug>-hero-{1280,2400}.avif   the wide picture its page opens on, with sky left for the title
 *   <slug>-{640,1280}.avif, -1280.webp   the card
 */
import { createReadStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { chromium } from "@playwright/test";

const here = import.meta.dirname;
const web = join(here, "../..");
const require = createRequire(import.meta.url);
const three = join(dirname(require.resolve("three")), "..");
const sharp = createRequire(require.resolve("next"))("sharp");
const args = process.argv.slice(2);
const draft = args.includes("--draft");
const slugs = ["scenes.js", "more.js"].flatMap((f) => [...readFileSync(join(here, f), "utf8").matchAll(/^ {2}"?([a-z0-9-]+)"?: \{ build/gm)].map((m) => m[1]));
const only = args.filter((a) => !a.startsWith("--"));
const out = draft ? join(web, ".spector-data/covers") : join(web, "public/site/blog");
mkdirSync(out, { recursive: true });

const TYPES = { ".js": "text/javascript", ".html": "text/html", ".webp": "image/webp" };
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  const file = path.startsWith("/three/") ? join(three, path.slice(7)) : path === "/sky.webp" ? join(web, "public/site/sky.webp") : join(here, path);
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/studio.html`;

const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const SHAPES = draft ? { card: [960, 600] } : { hero: [2400, 1080], card: [1280, 800] };
for (const slug of slugs.filter((s) => !only.length || only.includes(s))) {
  const started = Date.now();
  for (const [shape, [width, height]] of Object.entries(args.includes("--hero") ? { hero: draft ? [1200, 540] : [2400, 1080] } : SHAPES)) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (e) => console.error(slug, e.message));
    page.on("console", (m) => m.type() === "error" && console.error(slug, m.text()));
    await page.goto(`${base}?scene=${slug}&shape=${shape}&samples=${draft ? 48 : 240}`);
    await page.waitForFunction(() => document.title === "done", null, { timeout: 90_000 });
    const png = await page.screenshot();
    await page.close();
    if (draft) await sharp(png).jpeg({ quality: 86 }).toFile(join(out, `${slug}-${shape}.jpg`));
    else if (shape === "hero") await Promise.all([1280, 2400].map((w) => sharp(png).resize(w).avif({ quality: 58, effort: 5 }).toFile(join(out, `${slug}-hero-${w}.avif`))));
    else await Promise.all([...[640, 1280].map((w) => sharp(png).resize(w).avif({ quality: 58, effort: 5 }).toFile(join(out, `${slug}-${w}.avif`))), sharp(png).webp({ quality: 82 }).toFile(join(out, `${slug}-1280.webp`))]);
  }
  console.log(slug, `${((Date.now() - started) / 1000).toFixed(1)}s`);
}
await browser.close();
server.close();
