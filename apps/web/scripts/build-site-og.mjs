/*
 * The site pages' share pictures: each page's own hero at 1200 by 630, saved to public/site/og. Run it against a
 * running site after changing a hero: `node scripts/build-site-og.mjs http://127.0.0.1:3210 [page ...]`.
 */
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

/** The find pages, by their slug in components/site/find/areas.ts. */
const FIND = ["family", "personal-injury", "criminal-defense", "real-estate", "employment", "immigration", "estate-planning", "bankruptcy", "business", "litigation", "tax", "intellectual-property"];
/** Each page's key in components/site/product/pages.ts, and its address. */
const PAGES = {
  ...Object.fromEntries(["verify", "docs", "agreements", "clients", "calendar", "invoices", "matters", "security"].map((s) => [s, `/product/${s}`])),
  portal: "/product/client-portal",
  solo: "/for/solo-lawyers",
  "small-firms": "/for/small-firms",
  "large-firms": "/for/large-firms",
  pricing: "/pricing",
  contact: "/contact",
  check: "/check-a-lawyer",
  ...Object.fromEntries(FIND.map((s) => [`find-${s}`, `/find-a-lawyer/${s}`])),
  "blog-check-ai-citations-before-filing": "/blog/check-ai-citations-before-filing",
};
const base = process.argv[2] ?? "http://127.0.0.1:3000";
/** Name pages after the address to take only those. */
const only = process.argv.slice(3);
const out = new URL("../public/site/og/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
await Promise.all(
  Object.entries(PAGES).filter(([slug]) => !only.length || only.includes(slug)).map(async ([slug, path]) => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
    await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
    // The name stays; the menus and buttons mean nothing in a picture. The lines on /check-a-lawyer and the find pages aren't whole without their buttons.
    await page.addStyleTag({ content: `header nav, header a[href="/sign-in"], header a[href="/sign-up"], main section:first-of-type a, main section:first-of-type button, .post-row, .file-foot, nextjs-portal { visibility: hidden !important; } main section:first-of-type :is(.check-bar a, .find-bar button) { visibility: visible !important; }` });
    await page.screenshot({ path: `${out}${slug}.jpg`, type: "jpeg", quality: 84 });
  }),
);
await browser.close();
