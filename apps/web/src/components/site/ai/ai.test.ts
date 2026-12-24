import type { Answer } from "@spector/core";
import { describe, expect, it } from "vitest";
import { everyArticle } from "@/components/site/blog/library";
import { PRODUCT_PAGES } from "@/components/site/product/pages";
import { TOOL_LIST } from "@/components/site/tools/tools";
import { CASE_PAGES } from "@/components/try/data/case-file";
import { docsFor } from "@/components/try/data/docs";
import { docText } from "@/components/try/markup";
import { PUBLIC_PATHS } from "@/lib/site-url";
import { ASSISTANT, PLACES, TELLABS } from "./assistant-samples";
import { changed, CONTRACTS, NOTICE_CLAUSE, quotesIn, SAMPLE_DAY, verdictOn } from "./contract-samples";
import { PROMPTS, QUIZ } from "./lawyers-content";
import { CLAUSE_ASKS, CLIENTS, LETTER, LETTER_ASKS } from "./letter-sample";
import { AI_PAGES, AI_SLUGS, FEATURES } from "./pages";
import { BLANKS, parts, POLICY_START, policyHtml, policyRules, policyText } from "./policy";
import { OUT, PAGE_TEXT, PAGES, READABLE, RECORD_ASKS, RECORDS, SCAN, type PageId } from "./records-sample";
import { canOpen, DESKS, MATTERS, NOTHING, WALL_ASKS } from "./wall-sample";

/*
 * The Legal AI pages show answers that were written ahead of time. These tests do for them what Spector does for a real
 * answer: every quote has to be in its document, word for word, and be at least four words long.
 */
const docs = docsFor(SAMPLE_DAY);
const textOf = (id: string) => docText(docs.find((d) => d.id === id)!.body);
const holds = (quote: string, text: string) => expect(verdictOn(quote, text), quote).toBe("matches");

describe("the pages", () => {
  it.each([...AI_SLUGS.map((s) => AI_PAGES[s]), ...TOOL_LIST].map((p) => [p.path, p] as const))("%s reads well in a search result", (path, p) => {
    expect(p.title.length).toBeLessThanOrEqual(60);
    expect(p.title.toLowerCase().startsWith(p.keyword.toLowerCase())).toBe(true);
    expect(p.title.endsWith(" | Spector")).toBe(true);
    expect(p.description.length).toBeGreaterThanOrEqual(140);
    expect(p.description.length).toBeLessThanOrEqual(160);
    expect(p.description.toLowerCase()).toContain(p.keyword.toLowerCase());
    expect(PUBLIC_PATHS.some((open) => (open.endsWith("/") && open !== "/" ? path.startsWith(open) : path === open))).toBe(true);
  });

  it("each hand a reader on to six articles that exist", () => {
    const paths = new Set(everyArticle().map((a) => a.path));
    for (const p of [...Object.values(AI_PAGES), ...TOOL_LIST]) {
      expect(new Set(p.guides).size).toBe(6);
      for (const g of p.guides) expect(paths, `${p.path} → ${g}`).toContain(g);
    }
  });

  it("have an address of their own", () => {
    const all = [...Object.values(AI_PAGES), ...TOOL_LIST, ...Object.values(PRODUCT_PAGES)].map((p) => p.path);
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(FEATURES)).toHaveLength(4);
  });
});

describe("contract review", () => {
  it.each(CONTRACTS.map((c) => [c.tab, c] as const))("%s: every quote is in the contract", (_, c) => {
    const quotes = quotesIn(c.answer);
    expect(quotes.length).toBeGreaterThan(1);
    for (const { quote } of quotes) holds(quote, textOf(c.doc));
  });

  it("catches a quote someone has changed", () => {
    const lease = textOf("pier4lease");
    holds(NOTICE_CLAUSE, lease);
    expect(verdictOn(NOTICE_CLAUSE.replace("five", "thirty"), lease)).toBe("absent");
    expect(verdictOn("written notice", lease)).toBe("short");
    // Straight and curly quotation marks are the same words.
    expect(verdictOn(NOTICE_CLAUSE.replace("’", "'"), lease)).toBe("matches");
    expect(changed(NOTICE_CLAUSE, NOTICE_CLAUSE.replace("five", "thirty")).filter((r) => !r.same)).toEqual([{ words: "five", same: false }]);
    expect(changed(NOTICE_CLAUSE, NOTICE_CLAUSE)).toEqual([{ words: NOTICE_CLAUSE, same: true }]);
  });
});

describe("contract drafting", () => {
  it("quotes the letter's own words, and never across a blank", () => {
    for (const { answer } of LETTER_ASKS)
      for (const { quote } of quotesIn(answer)) {
        holds(quote, LETTER);
        expect(quote).not.toContain("{{");
      }
  });

  it("fills every field but the rate for each client", () => {
    const fields = new Set([...LETTER.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]!));
    for (const c of CLIENTS) expect([...fields].filter((f) => !(f in c.values))).toEqual(["Fee.HourlyRate"]);
  });

  it("gives each clause three things to check", () => {
    for (const c of CLAUSE_ASKS) expect(c.check).toHaveLength(3);
  });
});

describe("the legal assistant", () => {
  const papers = [textOf("supply"), ...CASE_PAGES];
  it.each(ASSISTANT.map((s) => [s.tab, s] as const))("%s: what it used is what it shows", (_, s) => {
    const answer = "kind" in s.answer ? null : (s.answer as Answer);
    const file = s.took.file && "passage" in s.took.file ? s.took.file : null;
    for (const { quote } of answer ? quotesIn(answer) : []) {
      expect(file?.words).toContain(quote);
      expect(papers.some((t) => verdictOn(quote, t) === "matches"), quote).toBe(true);
    }
    for (const t of Object.values(s.took)) if ("passage" in t) for (const w of t.words) expect(t.passage).toContain(w);
    for (const id of Object.keys(s.took)) expect(PLACES.map((p) => p.id)).toContain(id);
  });

  it("quotes Tellabs from the page it cites", () => {
    const seen = ASSISTANT.flatMap((s) => (s.took.cases && "passage" in s.took.cases ? [s.took.cases.passage] : []));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.replace("[C]", "c")).toContain(TELLABS.checks.proposition_support!.evidenceText);
  });
});

describe("document review", () => {
  it("accounts for all 214 pages", () => {
    expect([PAGES, OUT, READABLE]).toEqual([214, 8, 206]);
    for (const f of RECORDS) for (const n of Object.keys(f.out)) expect(Number(n)).toBeLessThanOrEqual(f.pages);
  });

  it("quotes only pages it searched, in their own words", () => {
    const real = (id: PageId) => {
      const [file, page] = id.split(":");
      const f = RECORDS.find((r) => r.id === file)!;
      return Number(page) >= 1 && Number(page) <= f.pages && !(Number(page) in f.out);
    };
    for (const a of RECORD_ASKS) {
      expect(new Set(a.searched).size).toBe(6);
      for (const id of a.searched) expect(real(id), `${a.ask} ${id}`).toBe(true);
      for (const { page, quote } of [...a.why, ...a.missing])
        if (quote) {
          expect(a.searched).toContain(page);
          holds(quote, PAGE_TEXT[page!]!.text);
        }
      if (a.absence) expect(PAGE_TEXT[a.absence.silent]).toBeDefined();
    }
    expect(PAGE_TEXT[SCAN.page]!.text).toContain(`${SCAN.before}${SCAN.read}${SCAN.after}`);
    expect(PAGE_TEXT[SCAN.page]!.rough).toBe(true);
  });
});

describe("AI for lawyers", () => {
  it("has one invented case in three, and nine prompts", () => {
    expect(QUIZ.filter((c) => !c.real).map((c) => c.name)).toEqual(["Varghese v. China Southern Airlines Co., Ltd."]);
    for (const c of QUIZ) expect(Boolean(c.href)).toBe(c.real);
    expect(PROMPTS).toHaveLength(9);
    expect(new Set(PROMPTS.map((p) => p.practice)).size).toBe(9);
  });
});

describe("AI for law firms", () => {
  it("answers each desk from the matters it can open, and says nothing of the one it can't", () => {
    const theo = MATTERS.filter((m) => canOpen("theo", m));
    expect(MATTERS.filter((m) => canOpen("dana", m))).toHaveLength(MATTERS.length);
    expect(theo.map((m) => m.id)).not.toContain("ellis");
    expect(DESKS.map((d) => d.id)).toEqual(["dana", "theo"]);
    for (const a of WALL_ASKS) for (const { quote } of quotesIn(a.answer as Answer)) holds(quote, a.passage);
    // What Theo is told can't confirm a matter, a letter or a wall.
    expect(JSON.stringify(NOTHING)).not.toMatch(/Ellis|\$|wall|access|permission|the letter|matter/i);
  });

  it("fills the policy in, and only what was asked for", () => {
    const blank = policyText(POLICY_START);
    for (const b of Object.values(BLANKS)) expect(blank).toContain(b);
    const full = { firm: "Hale & <Ortiz>", tool: "Spector", person: "Dana Hale", california: true, letters: true, refused: true };
    const text = policyText(full);
    for (const b of Object.values(BLANKS)) expect(text).not.toContain(b);
    expect(text).toContain("In California, tell the court");
    expect(blank).not.toContain("California");
    expect(policyText({ ...full, letters: false })).not.toContain("engagement letters");
    expect(policyHtml(full)).toContain("Hale &amp; &lt;Ortiz&gt;");
    expect(policyRules(full)).toHaveLength(8);
    expect(parts("Tell {person} now.", full)).toEqual([{ text: "Tell " }, { text: "Dana Hale", blank: "person", filled: true }, { text: " now." }]);
    // One page, whatever is chosen.
    expect(text.split(/\s+/).length).toBeLessThan(330);
  });
});
