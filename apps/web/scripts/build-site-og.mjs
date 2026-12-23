/*
 * The product pages' share pictures: each page's own hero at 1200 by 630, saved to public/site/og. Run it against a
 * running site after changing a hero: `node scripts/build-site-og.mjs http://127.0.0.1:3210`.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const out = new URL("../public/site/og/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
await Promise.all(
  ["verify", "docs", "agreements", "clients"].map(async (slug) => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
    await page.goto(`${base}/product/${slug}`, { waitUntil: "networkidle" });
    // The name stays; the menus and buttons mean nothing in a picture.
    await page.addStyleTag({ content: `header nav, header a[href="/sign-in"], header a[href="/sign-up"], main section:first-of-type a, nextjs-portal { visibility: hidden !important; }` });
    await page.screenshot({ path: `${out}${slug}.jpg`, type: "jpeg", quality: 84 });
  }),
);
await browser.close();
