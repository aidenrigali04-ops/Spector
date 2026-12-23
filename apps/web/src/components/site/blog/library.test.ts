import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Title } from "@/components/site/blog/card";
import { clausesIn } from "@/components/site/blog/clauses-in";
import { articleAt, articles, changedOn, documentOf, FAQ, idOf, isOut, nextOf, partsOf, plain, questionsOf, SOURCES, TAKEAWAYS, type Article } from "@/components/site/blog/library";
import { relatedIn } from "@/components/site/blog/related";
import { PILLARS, subjectAt, subjectHash, type Pillar } from "@/components/site/blog/sections";
import { articleJsonLd } from "@/components/site/blog/seo";
import { AI_PAGES } from "@/components/site/ai/pages";
import { PRODUCT_PAGES } from "@/components/site/product/pages";
import { TOOL_LIST } from "@/components/site/tools/tools";

vi.mock("server-only", () => ({}));
// Some of these compare every article with every other, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/*
 * What an article has to be before it goes out. These are the rules the house style came with: the answer first, the
 * search words where a reader expects them, real sources, honest claims, and no two articles saying the same thing.
 */
const all = articles();
const each = all.map((a) => [a.path, a] as const);
const partsFor = (a: Article) => partsOf(a.body).parts;
const LIMITS: Record<Article["section"], [number, number]> = { blog: [1200, 3000], compare: [1200, 2500], clauses: [1000, 1700], templates: [1000, 2000] };
const count = (text: string, phrase: string) => text.toLowerCase().split(phrase.toLowerCase()).length - 1;
const PAGES = new Set([...all.map((a) => a.path), ...[...Object.values(PRODUCT_PAGES), ...Object.values(AI_PAGES), ...TOOL_LIST].map((p) => p.path), "/pricing", "/blog", "/clauses", "/compare", "/blog/templates"]);

it("has articles, and one address each", () => {
  expect(all.length).toBeGreaterThanOrEqual(16);
  expect(new Set(all.map((a) => a.slug)).size).toBe(all.length);
});

describe.each(each)("%s", (_, a) => {
  const { intro } = partsOf(a.body);
  const parts = partsFor(a);
  const text = plain(a.body);

  it("reads well in a search result", () => {
    expect(a.searchTitle.length).toBeLessThanOrEqual(60);
    // The facts aren't YAML: quotation marks around one would be drawn on the page.
    for (const fact of [a.title, a.searchTitle, a.description, a.standfirst, a.keyword]) expect(fact).not.toMatch(/^["“'].*["”']$/);
    expect(a.description.length).toBeGreaterThanOrEqual(130);
    expect(a.description.length).toBeLessThanOrEqual(165);
    expect(a.description.toLowerCase()).toContain(a.keyword.toLowerCase());
    for (const other of all) if (other !== a) expect([other.searchTitle, other.description]).not.toContain(a.searchTitle);
  });

  it("answers first, in the words people search for", () => {
    const opening = plain(intro[0]!.raw);
    const words = opening.split(" ").length;
    expect(words).toBeGreaterThanOrEqual(35);
    expect(words).toBeLessThanOrEqual(85);
    expect(opening.toLowerCase()).toContain(a.keyword.toLowerCase());
    const density = (count(text, a.keyword) * a.keyword.split(" ").length * 100) / a.words;
    expect(density).toBeLessThanOrEqual(3);
  });

  it("is long enough to be useful and short enough to finish", () => {
    const [min, max] = LIMITS[a.section];
    expect(a.words).toBeGreaterThanOrEqual(min);
    expect(a.words).toBeLessThanOrEqual(max);
  });

  it("has its takeaways, questions and sources", () => {
    const titles = parts.map((p) => p.title);
    expect(titles[0]).toBe(TAKEAWAYS);
    expect(titles.slice(-2)).toEqual([FAQ, SOURCES]);
    expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
    const questions = questionsOf(parts);
    expect(questions.length).toBeGreaterThanOrEqual(5);
    for (const { q, a: answer } of questions) {
      expect(q).toMatch(/\?$/);
      expect(answer.split(" ").length).toBeGreaterThanOrEqual(10);
    }
    const sources = parts.at(-1)!.tokens.map((t) => t.raw).join("\n");
    expect(sources.match(/^\d+\. \[[^\]]+\]\(https:\/\/[^)]+\)$/gm)?.length ?? 0).toBeGreaterThanOrEqual(6);
  });

  it("links only to pages that exist, and to at least one other here", () => {
    const inside = [...a.body.matchAll(/(?<!!)\[[^\]]+\]\((\/[^)#]+)/g)].map((m) => m[1]!);
    for (const href of inside) expect(PAGES).toContain(href);
    expect(new Set(inside.filter((h) => h !== a.path)).size).toBeGreaterThanOrEqual(1);
    for (const [, src] of a.body.matchAll(/!\[[^\]]{20,}\]\((\/[^)#\s]+)#\d+x\d+ "/g)) expect(existsSync(join("public", src!))).toBe(true);
    expect(count(a.body, "![")).toBe([...a.body.matchAll(/!\[[^\]]{20,}\]\(\/[^)#\s]+#\d+x\d+ "[^"]+"\)/g)].length);
  });

  it("says when prices were checked, and claims nothing we haven't done", () => {
    if (/\$\d+[^.]{0,30}per (user|seat)/.test(a.body)) expect(a.verified).toBeTruthy();
    expect(text).not.toMatch(/\b(we tested|our testing|our data shows|studies show|game.chang|seamless|cutting.edge|in today['’]s)\b/i);
    expect(text).not.toMatch(/specter|lexora/i);
  });

  it("has its pictures", () => {
    for (const file of [`${a.slug}-640.avif`, `${a.slug}-1280.avif`, `${a.slug}-1280.webp`, `${a.slug}-hero-1280.avif`, `${a.slug}-hero-2400.avif`, `og/${a.slug}.jpg`]) expect(existsSync(join("public/site/blog", file))).toBe(true);
  });

  if (a.section === "templates") {
    it("gives the whole document away, in Word and PDF", () => {
      expect(documentOf(a.slug)).toBeTruthy();
      expect(a.body).toContain("```document");
      expect(readFileSync(`content/library/files/${a.slug}.docx`).subarray(0, 2).toString()).toBe("PK");
      expect(readFileSync(`content/library/files/${a.slug}.pdf`).subarray(0, 4).toString()).toBe("%PDF");
      expect(a.legal).toBe(true);
    });
  }
});

it("no two articles repeat each other", () => {
  const shingles = (a: Article) => {
    const words = plain(a.body.split(`## ${SOURCES}`)[0]!).toLowerCase().split(" ");
    return new Set(words.slice(0, -7).map((_, i) => words.slice(i, i + 8).join(" ")));
  };
  const sets = all.map((a) => [a, shingles(a), new Set(partsFor(a).map((p) => p.title))] as const);
  const common = new Set<string>([TAKEAWAYS, FAQ, SOURCES, "When you need it", "Key clauses in plain English", "Common mistakes", "State notes"]);
  for (const [i, [a, x, heads]] of sets.entries())
    for (const [b, y, others] of sets.slice(i + 1)) {
      const shared = [...x].filter((s) => y.has(s)).length / Math.min(x.size, y.size);
      expect(shared, `${a.path} and ${b.path}`).toBeLessThanOrEqual(0.08);
      expect([...heads].filter((h) => others.has(h) && !common.has(h)).length, `${a.path} and ${b.path}`).toBeLessThanOrEqual(1);
    }
});

it("holds back a page about the law until an attorney has read it", () => {
  vi.stubEnv("SPECTOR_SITE_URL", "https://www.a-real-address.com");
  expect(isOut({ legal: false })).toBe(true);
  expect(isOut({ legal: true, reviewedBy: "A. Lawyer" })).toBe(true);
  // Nothing on the page says it's waiting, so this is all that keeps an unread one off the real address.
  expect(isOut({ legal: true })).toBe(false);
  vi.unstubAllEnvs();
  expect(articleAt("blog", "no-such-article")).toBeUndefined();
});

// Once the site has a real address, only the pages that don't wait for an attorney are out.
it.each([["everything out", all], ["legal pages waiting", all.filter((a) => !a.legal)]])("leads to every article from at least three others, with %s", (_, out) => {
  const { next } = relatedIn(out);
  for (const a of out) {
    const row = next.get(a)!;
    expect(new Set(row).size, a.path).toBe(3);
    expect(row).not.toContain(a);
    expect(out.filter((b) => b !== a && (next.get(b)!.includes(a) || b.body.includes(`](${a.path})`))).length, a.path).toBeGreaterThanOrEqual(3);
  }
});

it("suggests what a reader would want next", () => {
  const next = (section: Article["section"], slug: string) => nextOf(articleAt(section, slug)!).map((a) => a.slug);
  expect(next("templates", "lien-waiver")).toContain("mechanics-lien");
  expect(next("templates", "codicil-to-will")).toContain("revocable-living-trust");
  expect(next("compare", "harvey-ai-pricing")).toContain("harvey-ai-alternatives");
});

it("finds the clauses in a document that have a guide, and the section each is in", () => {
  const found = (slug: string) => clausesIn(slug, documentOf(slug)!).map((c) => `${c.slug} ${c.section}`);
  expect(found("independent-contractor-agreement")).toEqual(["confidentiality 6", "integration 9.2", "limitation-of-liability 7.2", "severability 9.3"]);
  expect(found("separation-agreement")).toEqual(["confidentiality 7", "integration 13.1", "non-disparagement 8.2", "severability 13.2"]);
  expect(found("release-of-liability")).toEqual(["integration B.9", "severability A.8"]);
  // A lawyer's own duty, a list of a firm's positions, and a court paper have none.
  for (const slug of ["engagement-letter", "contract-playbook", "motion-to-dismiss"]) expect(found(slug)).toEqual([]);
  const lines = readdirSync("content/library/documents").flatMap((f) => clausesIn(f.slice(0, -3), documentOf(f.slice(0, -3))!));
  expect(lines.length).toBeGreaterThanOrEqual(80);
  for (const c of lines) expect(articleAt("clauses", c.slug), c.slug).toBeTruthy();
  for (const c of lines) expect(c.section, c.slug).toMatch(/^([A-Z]\.)?\d+(\.\d+)?$/);
});

it("tells search engines who reviewed a page and when, and counts that as a change", () => {
  const a = { ...articleAt("clauses", "severability")!, updated: "2026-12-23", reviewedBy: "Jane Roe, New York", reviewedAt: "2027-01-15" };
  const page = JSON.parse(articleJsonLd(a, []))["@graph"][0].mainEntityOfPage;
  expect(page).toMatchObject({ "@type": "WebPage", reviewedBy: { "@type": "Person", name: "Jane Roe, New York" }, lastReviewed: "2027-01-15" });
  expect(changedOn(a)).toBe("2027-01-15");
  expect(changedOn({ updated: "2027-03-01", reviewedAt: "2027-01-15" })).toBe("2027-03-01");
  expect(changedOn({ updated: "2026-12-23" })).toBe("2026-12-23");
});

it("keeps a hyphenated word and a rule number on one line, without adding to the title's words", () => {
  const drawn = renderToStaticMarkup(createElement(Title, null, "What's in a Mid-Sized Firm's Rule 12(b)(6) Motion"));
  expect(drawn.match(/<span class="whitespace-nowrap">[^<]+/g)).toEqual(['<span class="whitespace-nowrap">Mid-Sized', '<span class="whitespace-nowrap">12(b)(6)']);
  expect(drawn.replace(/<[^>]+>/g, "")).toBe("What’s in a Mid-Sized Firm’s Rule 12(b)(6) Motion");
});

it("gives each subject its own address in the library", () => {
  for (const p of Object.keys(PILLARS) as Pillar[]) expect(subjectAt(subjectHash(p))).toBe(p);
  expect(subjectHash("Legal AI")).toBe("#legal-ai");
  for (const other of ["", "#", "#main"]) expect(subjectAt(other)).toBeNull();
});

it("every picture and document in the folders belongs to an article", () => {
  const slugs = new Set(all.map((a) => a.slug));
  for (const f of readdirSync("content/library/documents")) expect(slugs).toContain(f.replace(/\.md$/, ""));
  expect(idOf("Who owns the work?")).toBe("who-owns-the-work");
});
