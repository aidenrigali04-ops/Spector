import "server-only";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { lexer, type Token, type Tokens } from "marked";
import { isOut, release, type Release } from "@/lib/release";
import { relatedIn } from "./related";
import { RELEASES } from "./releases";
import { curly, FILTERS_FROM, isSection, PILLARS, SECTIONS, subjectAt, type ArticleCard, type Pillar, type Section } from "./sections";

/*
 * The library: every article is one Markdown file in content/library/<section>/<slug>.md, with a block of facts about
 * it at the top. The hubs, the article page, the sitemap and structured data all read it from here. Nothing about an
 * article is written down twice. A page asks `openArticles()` what's out: they come out two a week (releases.ts).
 */

export interface Article extends ArticleCard {
  /** What people type to find it. */
  keyword: string;
  /** The title as a search result shows it. */
  searchTitle: string;
  description: string;
  updated: string;
  /** States law or offers a document to sign, so an attorney reads it before it comes out. */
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
  // It's dated the day it comes out, whenever it was written.
  const date = RELEASES.get(slug) ?? need("date");
  const changed = data.updated ?? need("date");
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
    date,
    updated: changed > date ? changed : date,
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

/** The last day it changed, for search engines: new words, or an attorney's review. */
export const changedOn = (a: Pick<Article, "updated" | "reviewedAt">) => (a.reviewedAt && a.reviewedAt > a.updated ? a.reviewedAt : a.updated);

const SECTION_NAMES = Object.keys(SECTIONS) as Section[];
const slugsIn = (section: Section) => (existsSync(join(ROOT, section)) ? readdirSync(join(ROOT, section)).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : []);

/** Every address in a section, out or not. One that isn't yet is built as "not found", and becomes a page on its day. */
export const addressesIn = (section: Section) => slugsIn(section).map((slug) => ({ slug }));

let known: Article[] | undefined;
/** Every article there is, newest first, out or not. What a visitor may open is `openArticles`'s. */
export function everyArticle(): Article[] {
  if (!known || process.env.NODE_ENV !== "production") known = SECTION_NAMES.flatMap((s) => slugsIn(s).map((slug) => read(s, slug))).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  return known;
}

/** Whether it can go out at all: one that states law waits for an attorney's name. */
export const cleared = (a: Pick<Article, "legal" | "reviewedBy">) => !a.legal || Boolean(a.reviewedBy);

/** A list opens with its third article. One card on a page of its own helps nobody. */
const A_LIST = 3;

/** The library as a visitor finds it. An article whose day hasn't come isn't in it, and neither is one that isn't cleared. */
export interface Articles {
  /** Newest first. */
  all: Article[];
  in: (section: Section) => Article[];
  find: (section: Section, slug: string) => Article | undefined;
  /** The sections whose list page is open. The blog's always is. */
  open: Section[];
  /** Whether a link leads somewhere today: to an article that's out, a list that's open, or a subject with enough on it (/blog#litigation). */
  has: (path: string) => boolean;
  /** Three to read next (related.ts). */
  next: (a: Article) => Article[];
  /** The articles a page recommends. One that isn't out gives up its place to the nearest on the subject, so the row stays three or six. */
  row: (paths: readonly string[]) => Article[];
}
export function articlesOn(r: Release): Articles {
  const all = r.early ? everyArticle() : everyArticle().filter((a) => cleared(a) && isOut(RELEASES.get(a.slug), r));
  const at = new Map(all.map((a) => [a.path, a]));
  const open = SECTION_NAMES.filter((s) => s === "blog" || all.filter((a) => a.section === s).length >= A_LIST);
  return {
    all,
    in: (section) => all.filter((a) => a.section === section),
    find: (section, slug) => at.get(`/${section}/${slug}`),
    open,
    has: (path) => {
      const { pathname: page, hash } = new URL(path, "https://spector.example");
      const hub = SECTION_NAMES.find((s) => SECTIONS[s].hub === page);
      const subject = hub === "blog" && subjectAt(hash);
      if (subject) return all.length >= FILTERS_FROM && all.filter((a) => a.pillar === subject).length >= A_LIST;
      const [, section = "", slug] = page.split("/");
      return hub ? open.includes(hub) : !slug || !isSection(section) || at.has(page);
    },
    next: (a) => relatedIn(all).next.get(a) ?? [],
    row: (paths) => {
      const out = paths.flatMap((p) => at.get(p) ?? []);
      const spare = out[0] ? relatedIn(all).ranked.get(out[0])!.filter((a) => !out.includes(a)) : [];
      return [...out, ...spare.slice(0, (3 - (out.length % 3)) % 3)];
    },
  };
}
export const openArticles = async () => articlesOn(await release());

/** The form or contract an article gives away: content/library/documents/<slug>.md, also downloadable as Word and PDF. */
export function documentOf(slug: string): string | null {
  const file = join(ROOT, "documents", `${slug}.md`);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}

/** What a hub needs to draw an article, and nothing more: this crosses to the browser. */
export const cardOf = ({ section, slug, path, title, standfirst, pillar, date, minutes }: Article): ArticleCard => ({ section, slug, path, title, standfirst, pillar, date, minutes });

/* ---- reading the Markdown ---- */

export const idOf = (text: string) => plain(text).toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const FAQ = "Frequently asked questions";
export const TAKEAWAYS = "Key takeaways";
export const SOURCES = "Sources";

/** "See our guide to ...", "We cover that in ...": words with no use but to send the reader somewhere. */
const POINTS = /^(see|read)\b|\b(our|we|download)\b/i;
const SENTENCES = /(?<=[.!?][)"”*]*)\s+(?=["“([*]*[A-Z])/;
/**
 * An article as it reads today. A sentence that only points at another article waits for that article's day. Any other
 * sentence keeps its words, and prose.tsx leaves the link out of it.
 */
export const bodyToday = (body: string, has: Articles["has"]): string =>
  body
    .split("\n")
    .flatMap((line) => {
      if (/^[|#]/.test(line)) return [line];
      const mark = /^\s*(?:[-*]|\d+\.)\s+(?:\[[ x]\]\s+)?/.exec(line)?.[0] ?? "";
      const said = line.slice(mark.length).split(SENTENCES);
      const kept = said.filter((s) => !POINTS.test(plain(s)) || [...s.matchAll(/\]\((\/[^)\s]+)/g)].every((m) => has(m[1]!)));
      return kept.length === said.length ? [line] : kept.length ? [mark + kept.join(" ")] : [];
    })
    .join("\n");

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
