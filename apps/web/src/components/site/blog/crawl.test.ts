import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as llms } from "@/app/llms.txt/route";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { everyArticle } from "@/components/site/blog/library";
import { SECTIONS, type Section } from "@/components/site/blog/sections";
import { articleMetadata, hubMetadata } from "@/components/site/blog/seo";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("@/server/directory", () => ({ lawyerSlugs: async () => [], listedAreasAndStates: async () => [] }));
vi.mock("@/server/firm-page", () => ({ publicFirmSlugs: async () => [] }));

afterEach(() => vi.unstubAllEnvs());

/** Whether robots.txt lets a crawler read an address: the longest rule that fits it wins, and Allow wins a tie. */
function readable(path: string): boolean {
  const { allow = [], disallow = [] } = robots().rules as { allow?: string | string[]; disallow?: string | string[] };
  const longest = (rules: string | string[]) => Math.max(-1, ...[rules].flat().filter((r) => (r.endsWith("$") ? path === r.slice(0, -1) : path.startsWith(r))).map((r) => r.length));
  return longest(allow) >= longest(disallow);
}

const articles = everyArticle();
const [one] = articles;
const lists = Object.keys(SECTIONS) as Section[];
const library = [...articles.map((a) => a.path), ...lists.map((s) => SECTIONS[s].hub), `/library/${one!.slug}.pdf`, `/site/blog/${one!.slug}-1280.webp`];
const site = ["/", "/pricing", "/legal-templates", "/legal-templates/nda", "/product/docs", "/ai-for-lawyers", "/lawyers/jo-park", "/help/open-a-matter", "/site/try-docs.webp", "/_next/static/chunks/site.css", "/brand/spector-logo-badge.png", "/icon.png?icon.1a2b.png"];

/* The owner, 2026-12-23: "i don't want google to crawl the blogs yet". */
describe("what search engines may read", () => {
  it.each([
    ["no address set", "", "open", false, false],
    ["the temporary address", "https://spector-zeta.vercel.app", "open", false, false],
    ["the real domain", "https://spector.example", "", true, false],
    ["the real domain, and the owner's yes to the articles", "https://spector.example", "open", true, true],
  ])("with %s", async (_, address, indexing, siteOpen, articlesOpen) => {
    vi.stubEnv("SPECTOR_SITE_URL", address);
    vi.stubEnv("SPECTOR_BLOG_INDEXING", indexing);

    expect(library.filter((path) => readable(path) !== articlesOpen)).toEqual([]);
    expect(site.filter((path) => readable(path) !== siteOpen)).toEqual([]);

    const pages = [await articleMetadata(one!.section, one!.slug), ...(await Promise.all(lists.map(hubMetadata)))];
    expect(pages.map((m) => (m.robots as { index: boolean }).index)).toEqual(pages.map(() => articlesOpen));

    const mapped = new Set((await sitemap()).map((p) => new URL(p.url).pathname));
    expect(library.slice(0, articles.length + lists.length).filter((path) => mapped.has(path) !== articlesOpen)).toEqual([]);
    expect(mapped.has("/pricing")).toBe(true);

    const list = await llms();
    const text = await list.text();
    expect(list.status).toBe(siteOpen ? 200 : 404);
    expect(text.includes("/help/open-a-matter")).toBe(siteOpen);
    expect(text.includes(one!.path)).toBe(articlesOpen);
  });
});
