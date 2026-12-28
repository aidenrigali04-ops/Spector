/*
 * The site pages' share pictures: each page's own hero at 1200 by 630, saved to public/site/og. Run it against a
 * running site after changing a hero: `node scripts/build-site-og.mjs http://127.0.0.1:3210 [page ...]`.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

/** The find pages, by their slug in components/site/find/areas.ts. */
const FIND = ["family", "personal-injury", "criminal-defense", "real-estate", "employment", "immigration", "estate-planning", "bankruptcy", "business", "litigation", "tax", "intellectual-property"];
/** The template library's shelves, by their slug in components/site/templates/library/index.ts. A template shows its shelf's picture. */
const SHELVES = ["start-ups", "business", "hiring", "software-ai", "creative", "homes-land", "family", "wills-health", "court", "law-office", "money", "ideas-brands", "immigration", "services-events", "animals-outdoors", "letters", "nonprofits"];
/** The pages for a kind of practice. Their heroes are taller than a share picture, so they're taken larger and scaled to it. */
const PRACTICES = ["litigation", "family-law", "estate-planning", "real-estate", "business-law"];
/** Each page's key in components/site/product/pages.ts, and its address. */
const PAGES = {
  ...Object.fromEntries(["verify", "docs", "agreements", "clients", "calendar", "invoices", "matters", "meetings", "messages", "security"].map((s) => [s, `/product/${s}`])),
  portal: "/product/client-portal",
  solo: "/for/solo-lawyers",
  "small-firms": "/for/small-firms",
  "large-firms": "/for/large-firms",
  ...Object.fromEntries(PRACTICES.map((s) => [s, `/for/${s}`])),
  pricing: "/pricing",
  contact: "/contact",
  check: "/check-a-lawyer",
  ...Object.fromEntries(FIND.map((s) => [`find-${s}`, `/find-a-lawyer/${s}`])),
  templates: "/legal-templates",
  citations: "/citation-checker",
  connect: "/connect",
  help: "/help",
  ...Object.fromEntries(SHELVES.map((s) => [`templates-${s}`, `/legal-templates/${s}`])),
  ...Object.fromEntries(["contract-review", "contract-drafting", "legal-assistant", "document-review"].map((s) => [`ai-${s}`, `/features/ai-${s === "document-review" ? "legal-document-review" : s}`])),
  "ai-lawyers": "/ai-for-lawyers",
  "ai-law-firms": "/ai-for-law-firms",
  "tool-billable-hours": "/tools/billable-hours-calculator",
};
const base = process.argv[2] ?? "http://127.0.0.1:3000";
/** Name pages after the address to take only those. */
const only = process.argv.slice(3);
// Not `.pathname`: a folder with a space in its name would come back as %20, and the pictures land somewhere else.
const out = fileURLToPath(new URL("../public/site/og/", import.meta.url));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
await Promise.all(
  Object.entries(PAGES).filter(([slug]) => !only.length || only.includes(slug)).map(async ([slug, path]) => {
    const width = PRACTICES.includes(slug) ? 1680 : 1200;
    const page = await browser.newPage({ viewport: { width, height: (width / 1200) * 630 }, deviceScaleFactor: 1200 / width, reducedMotion: "reduce" });
    await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
    // The name stays; the menus, buttons and fields mean nothing in a picture. The lines on /check-a-lawyer, the find pages and the template library aren't whole without their buttons, nor a Legal AI page's sample without its tabs; the library's papers are links, the practice pages' moons and tags are buttons, and the help center's questions are links.
    await page.addStyleTag({ content: `header nav, header a[href="/sign-in"], header a[href="/sign-up"], main section:first-of-type a, main section:first-of-type button, .post-row, .file-foot, .lib-said, .lit-served, .fam-bar, .dome-hint, .land-tool, .bus-tool, .mtg-bar, .mtg-said, .wire-bar, .wire-said, nextjs-portal { visibility: hidden !important; } main section:first-of-type :is(.check-bar a, .find-bar button, .lib-fan a, .lib-ask form button, .moon, .est-tag, .cites-link, .help-found a), main section:first-of-type .stage-panel :is(a, button) { visibility: visible !important; }` });
    await page.screenshot({ path: `${out}${slug}.jpg`, type: "jpeg", quality: 84, animations: "disabled" });
  }),
);
await browser.close();
