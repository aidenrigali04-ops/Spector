/*
 * The stone ledge the Legal AI pages stand their demos on: the one in every cover, empty, cut out of its sky.
 * Saved to public/site/scenes/ledge-*. Run it after changing the ledge in kit.js: `node scripts/blog-covers/ledge.mjs`.
 */
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { chromium } from "@playwright/test";

const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve("next"))("sharp");
const three = join(dirname(require.resolve("three")), "..");
const out = join(here, "../../public/site/scenes/ledge");
const [W, H] = [2400, 1080];
/** The back edge of the stone: everything above it is sky. */
const TOP = 776;

const TYPES = { ".js": "text/javascript", ".html": "text/html" };
/* Seed 3 lays the stones with a single fine joint, near the middle. */
const html = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>*{margin:0}html,body{background:transparent;overflow:hidden}canvas{position:absolute;inset:0;filter:saturate(1.04)}</style>
<script type="importmap">{ "imports": { "three": "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } }</script>
<script type="module">import { render, THREE } from "/kit.js";
await render({ scene: () => new THREE.Group(), seed: 3, width: innerWidth, height: innerHeight, shift: 0, zoom: 1, look: 1.62, samples: 72 });
document.title = "done";</script>`;
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/ledge.html") return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const file = path.startsWith("/three/") ? join(three, path.slice(7)) : join(here, path);
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));

const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on("pageerror", (e) => console.error(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/ledge.html`);
await page.waitForFunction(() => document.title === "done", null, { timeout: 60_000 });
const cut = await sharp(await page.screenshot({ omitBackground: true })).extract({ left: 0, top: TOP, width: W, height: H - TOP }).png().toBuffer();
await browser.close();
server.close();
await Promise.all([...[1600, 2400].map((w) => sharp(cut).resize(w).avif({ quality: 62, effort: 6 }).toFile(`${out}-${w}.avif`)), sharp(cut).resize(1600).webp({ quality: 84 }).toFile(`${out}-1600.webp`)]);
