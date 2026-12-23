import "server-only";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { lexer, type Token, type Tokens } from "marked";
import { searchEnginesAllowed } from "@/lib/site-url";
import { relatedIn } from "./related";
import { curly, isSection, PILLARS, SECTIONS, type ArticleCard, type Pillar, type Section } from "./sections";

/*
 * The library: every article is one Markdown file in content/library/<section>/<slug>.md, with a block of facts about
 * it at the top. The hubs, the article page, the sitemap and structured data all read it from here. Nothing about an
 * article is written down twice.
 */

export interface Article extends ArticleCard {
  /** What people type to find it. */
  keyword: string;
  /** The title as a search result shows it. */
  searchTitle: string;
  description: string;
  updated: string;
  /** States law or offers a document to sign, so an attorney reads it before search engines may. */
  legal: boolean;
  reviewedBy?: string;
  reviewedAt?: string;
  /** Prices and features were last checked on this day. */
  verified?: string;
  words: number;
  body: string;
}

const ROOT = join(process.cwd(), "content/library");

export function parseFile(raw: string): { data: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  if (!m) throw new Error("An article starts with its facts between two lines of ---");
  const data = Object.fromEntries(m[1]!.split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  return { data, body: raw.slice(m[0].length).trim() };
}

export const plain = (md: string) =>
  md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const files = new Map<string, { saved: number; article: Article }>();
/** Each file is parsed once, and again only when someone saves it. */
function read(section: Section, slug: string): Article {
  const file = join(ROOT, section, `${slug}.md`);
  const saved = statSync(file).mtimeMs;
  const known = files.get(file);
  if (known?.saved === saved) return known.article;
  const article = parse(section, slug, readFileSync(file, "utf8"));
  files.set(file, { saved, article });
  return article;
}
function parse(section: Section, slug: string, raw: string): Article {
  const { data, body } = parseFile(raw);
  const need = (k: string) => data[k] ?? fail(`${section}/${slug} has no ${k}`);
  const pillar = need("pillar") as Pillar;
  if (!(pillar in PILLARS)) fail(`${section}/${slug}: no pillar called ${pillar}`);
  const words = plain(body).split(" ").length;
  return {
    section,
    slug,
    path: `/${section}/${slug}`,
    title: need("title"),
    searchTitle: data.searchTitle ?? need("title"),
    keyword: need("keyword"),
    description: need("description"),
    standfirst: need("standfirst"),
    pillar,
    date: need("date"),
    updated: data.updated ?? need("date"),
    legal: data.legal === "yes",
    ...(data.reviewedBy && data.reviewedAt ? { reviewedBy: data.reviewedBy, reviewedAt: data.reviewedAt } : {}),
    ...(data.verified ? { verified: data.verified } : {}),
    words,
    minutes: Math.max(1, Math.round(words / 230)),
    body,
  };
}
function fail(message: string): never {
  throw new Error(message);
}

/** Whether a reader may have it. Until there's a real domain everything shows; after, a legal page waits for its review. */
export const isOut = (a: Pick<Article, "legal" | "reviewedBy">) => !a.legal || Boolean(a.reviewedBy) || !searchEnginesAllowed();

/** The last day it changed, for search engines: new words, or an attorney's review. */
export const changedOn = (a: Pick<Article, "updated" | "reviewedAt">) => (a.reviewedAt && a.reviewedAt > a.updated ? a.reviewedAt : a.updated);

const slugsIn = (section: Section) => (existsSync(join(ROOT, section)) ? readdirSync(join(ROOT, section)).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : []);

/** Every address in a section, out or not: one that isn't yet is built as "not found". */
export const addressesIn = (section: Section) => slugsIn(section).map((slug) => ({ slug }));

/** The sections with something to read. The blog is always one. */
export const openSections = () => (Object.keys(SECTIONS) as Section[]).filter((s) => s === "blog" || articles(s).length > 0);

let cached: Article[] | undefined;
/** Every article that's out, newest first. */
export function articles(section?: Section): Article[] {
  if (!cached || process.env.NODE_ENV !== "production") {
    cached = (Object.keys(SECTIONS) as Section[])
      .flatMap((s) => slugsIn(s).map((slug) => read(s, slug)))
      .filter(isOut)
      .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  }
  return section ? cached.filter((a) => a.section === section) : cached;
}
export const articleAt = (section: Section, slug: string) => articles(section).find((a) => a.slug === slug);

/** The form or contract an article gives away: content/library/documents/<slug>.md, also downloadable as Word and PDF. */
export function documentOf(slug: string): string | null {
  const file = join(ROOT, "documents", `${slug}.md`);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}

/** What a hub needs to draw an article, and nothing more: this crosses to the browser. */
export const cardOf = ({ section, slug, path, title, standfirst, pillar, date, minutes }: Article): ArticleCard => ({ section, slug, path, title, standfirst, pillar, date, minutes });

/** Three to read next (related.ts). */
export const nextOf = (a: Article): Article[] => relatedIn(articles()).next.get(a) ?? [];

/** The articles a page recommends. One still waiting for its attorney gives up its place to the nearest on the subject, so the row stays three or six. */
export function rowOf(paths: readonly string[]): Article[] {
  const all = articles();
  const out = paths.flatMap((p) => all.find((a) => a.path === p) ?? []);
  const spare = out[0] ? relatedIn(all).ranked.get(out[0])!.filter((a) => !out.includes(a)) : [];
  return [...out, ...spare.slice(0, (3 - (out.length % 3)) % 3)];
}

/* ---- reading the Markdown ---- */

export const idOf = (text: string) => plain(text).toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const FAQ = "Frequently asked questions";
export const TAKEAWAYS = "Key takeaways";
export const SOURCES = "Sources";

export interface Part {
  id: string;
  title: string;
  tokens: Token[];
}

/** The article in its parts: what comes before the first heading, then one part to each "## ". */
export function partsOf(body: string): { intro: Token[]; parts: Part[] } {
  const intro: Token[] = [];
  const parts: Part[] = [];
  for (const t of lexer(body)) {
    if (t.type === "heading" && (t as Tokens.Heading).depth === 2) parts.push({ id: idOf((t as Tokens.Heading).text), title: curly(plain((t as Tokens.Heading).text)), tokens: [] });
    else if (t.type !== "space") (parts.at(-1)?.tokens ?? intro).push(t);
  }
  return { intro, parts };
}

export function questionsOf(parts: Part[]): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = [];
  for (const t of parts.find((p) => p.title === FAQ)?.tokens ?? []) {
    if (t.type === "heading") out.push({ q: plain((t as Tokens.Heading).text), a: "" });
    else if (out.length) out.at(-1)!.a = `${out.at(-1)!.a} ${plain(t.raw)}`.trim();
  }
  return out;
}

/** Whether a link leads somewhere today: a hub needs something in it, and an article may be waiting for its attorney. */
export const articlePathExists = (path: string) => {
  const hub = (Object.keys(SECTIONS) as Section[]).find((s) => SECTIONS[s].hub === path.split(/[#?]/)[0]);
  if (hub) return openSections().includes(hub);
  const [, section, slug] = path.split(/[/#?]/);
  return !slug || !section || !isSection(section) || Boolean(articleAt(section, slug));
};
