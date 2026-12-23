/*
 * The library's share pictures: each article's own cover and title at 1200 by 630, saved to public/site/blog/og.
 * Run it against a running site after adding an article: node scripts/build-library-og.mjs http://127.0.0.1:3230 [slug ...]
 */
import { mkdirSync, readdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const [base = "http://127.0.0.1:3000", ...only] = process.argv.slice(2);
const pages = ["blog", "compare", "clauses", "templates"].flatMap((s) => readdirSync(`content/library/${s}`).map((f) => [f.replace(/\.md$/, ""), `/${s}/${f.replace(/\.md$/, "")}`]));
mkdirSync("public/site/blog/og", { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
const shoot = async (slug, path, css) => {
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: `header nav, header a[href="/sign-in"], header a[href="/sign-up"], .lib-sky nav, .lib-standfirst, .lib-downloads, nextjs-portal { display: none !important; } ${css}` });
  await page.screenshot({ path: `public/site/blog/og/${slug}.jpg`, type: "jpeg", quality: 86 });
};
if (!only.length || only.includes("library")) await shoot("library", "/blog", "");
for (const [slug, path] of pages.filter(([s]) => !only.length || only.includes(s))) await shoot(slug, path, ".lib-sky-words { min-height: 630px !important; padding-block: 90px 40px !important; } .lib-sky-words h1 { font-size: 54px !important; margin: 0 !important; } .lib-sky-words h1.lib-long { font-size: 46px !important; }");
await browser.close();
