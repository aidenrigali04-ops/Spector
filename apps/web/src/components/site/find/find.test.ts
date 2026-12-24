import { PRACTICE_AREAS, US_STATES } from "@spector/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIND_AREAS, FIND_STATES, findArea, findPath, findState } from "./areas";
import { COLUMNS } from "./clock";
import { findData, findMetadata } from "./meta";

const number = (s: string) => Number(s.replace(/[$,]/g, "").replace("−", "-"));
const unique = (list: readonly unknown[]) => new Set(list).size === list.length;

describe("the find pages (S17)", () => {
  it("there's one for every practice area, and one address for each in every state", () => {
    expect(FIND_AREAS.map((a) => a.id).sort()).toEqual(PRACTICE_AREAS.map((p) => p.id).sort());
    expect(unique(FIND_AREAS.map((a) => a.slug))).toBe(true);
    expect(FIND_STATES).toHaveLength(US_STATES.length);
    expect(unique(FIND_STATES.map((s) => s.slug))).toBe(true);
    for (const { slug } of [...FIND_AREAS, ...FIND_STATES]) expect(slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(findPath(findArea("family")!, findState("new-york"))).toBe("/find-a-lawyer/family/new-york");
  });

  it.each(FIND_AREAS.map((a) => [a.slug, a] as const))("%s has five papers, five situations, four questions and a source", (_, a) => {
    expect(unique(a.papers.map((p) => p.name))).toBe(true);
    expect(a.need).toHaveLength(5);
    expect(a.ask).toHaveLength(4);
    expect(unique(a.fees)).toBe(true);
    expect(a.clock.source.href).toMatch(/^https:\/\//);
    const { big, blocks } = a.clock;
    if (blocks) {
      // What's drawn is what's said, in whole rows.
      expect(blocks.n % COLUMNS[blocks.n]!).toBe(0);
      expect(big).toBe(blocks.unit === "day" ? `${blocks.n} days` : blocks.n === 52 ? "1 year" : `${blocks.n / 52} years`);
    } else {
      expect(a.clock.asks).toMatch(/\?$/);
    }
  });

  it("the sums on the papers add up", () => {
    const sums = FIND_AREAS.flatMap((a) => a.papers.map((p) => p.look)).flatMap((l) => (l.kind === "table" && l.total && /^(Net pay|You owe|In all|About|Worked)$/.test(l.total[0]) ? [l] : []));
    expect(sums.length).toBeGreaterThan(5);
    for (const l of sums) expect(l.rows.reduce((sum, [, v]) => sum + number(v), 0), l.title).toBeCloseTo(number(l.total![1]), 2);
  });
});

describe("what search engines are told about them", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("titles and descriptions fit, and each page has its own", () => {
    const pages = FIND_AREAS.map((a) => findMetadata(a));
    for (const m of pages) {
      expect((m.title as { absolute: string }).absolute.length).toBeLessThanOrEqual(62);
      expect(m.description!.length).toBeLessThanOrEqual(230);
    }
    expect(unique(pages.map((m) => m.description))).toBe(true);
  });

  it("a state's page is kept out of results until someone is listed on it", () => {
    vi.stubEnv("SPECTOR_SITE_URL", "https://spector.example");
    const [area, state] = [findArea("tax")!, findState("ohio")!];
    expect(findMetadata(area).robots).toEqual({ index: true, follow: true });
    expect(findMetadata(area, state, true).robots).toEqual({ index: true, follow: true });
    expect(findMetadata(area, state, false).robots).toEqual({ index: false, follow: true });
  });

  it("each page answers its five questions in its own words", () => {
    for (const a of FIND_AREAS) {
      const data = JSON.parse(findData(a)) as { "@graph": { "@type": string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }[] };
      const faq = data["@graph"].find((x) => x["@type"] === "FAQPage")!.mainEntity!;
      expect(faq).toHaveLength(5);
      expect(faq.map((q) => q.acceptedAnswer.text).join(" ")).toContain(a.clock.body);
    }
  });
});
