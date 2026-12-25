import { describe, expect, it, vi } from "vitest";
import { TEMPLATES } from "../templates/catalog";
import { articlesOn, cleared, everyArticle } from "./library";
import { OPENING_DAY, RELEASES } from "./releases";
import { PILLARS, subjectHash, type Pillar } from "./sections";

vi.mock("server-only", () => ({}));

const on = (day: string) => articlesOn({ day, early: false });
const opening = on(OPENING_DAY);
const at = (slug: string) => everyArticle().find((a) => a.slug === slug)!;
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const later = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

describe("the articles' schedule", () => {
  it("has a day for every article that can go out, and none for one an attorney hasn't read", () => {
    expect(everyArticle().filter((a) => cleared(a) !== RELEASES.has(a.slug)).map((a) => a.path)).toEqual([]);
    expect([...RELEASES.keys()].filter((slug) => !at(slug))).toEqual([]);
  });

  it("opens with one on each subject that has one ready", () => {
    // Everything on litigation states law, so none of it is ready until an attorney has read it.
    const ready = Object.keys(PILLARS).filter((p) => everyArticle().some((a) => a.pillar === p && RELEASES.has(a.slug)));
    expect(opening.all.map((a) => a.pillar).sort()).toEqual(ready.sort());
    expect(ready.length).toBeGreaterThanOrEqual(6);
  });

  it("adds one each Tuesday and one each Thursday, on different subjects, without missing a week", () => {
    const then = [...RELEASES].filter(([, day]) => day !== OPENING_DAY);
    for (let i = 0; i < then.length; i += 2) {
      const [a, tuesday] = then[i]!;
      expect([a, weekday(tuesday)]).toEqual([a, 2]);
      if (i) expect([a, tuesday]).toEqual([a, later(then[i - 2]![1], 7)]);
      // The last week may have only its Tuesday.
      const [b, thursday] = then[i + 1] ?? [];
      if (!b) continue;
      expect([b, thursday]).toEqual([b, later(tuesday, 2)]);
      expect(at(a).pillar, `${a} and ${b}`).not.toBe(at(b).pillar);
    }
  });

  it("keeps one that's still to come out of everything until its day", () => {
    const [slug, day] = [...RELEASES].find(([s]) => at(s).section === "compare")!;
    const a = at(slug);
    const before = on(later(day, -1));
    expect([before.find("compare", slug), before.has(a.path), before.all.includes(a)]).toEqual([undefined, false, false]);
    const then = on(day);
    expect([then.find("compare", slug), then.has(a.path), then.has(`${a.path}#sources`)]).toEqual([a, true, true]);
    expect(then.all[0]).toBe(a);
  });

  it("opens a list with its third article, and a subject once there's a choice of them", () => {
    const comparisons = [...RELEASES].filter(([s]) => at(s).section === "compare").map(([, day]) => day);
    for (const [i, day] of comparisons.slice(0, 3).entries()) expect([on(day).open.includes("compare"), on(day).has("/compare")], day).toEqual([i === 2, i === 2]);
    // On the first day "Everything on litigation" would hold only the article it's on.
    for (const p of Object.keys(PILLARS) as Pillar[]) {
      expect(opening.has(`/blog${subjectHash(p)}`), p).toBe(false);
      expect(on("2027-04-22").has(`/blog${subjectHash(p)}`), p).toBe(on("2027-04-22").all.filter((a) => a.pillar === p).length >= 3);
    }
    expect(on("2027-04-22").has("/blog#legal-ai")).toBe(true);
    expect(opening.has("/blog#main")).toBe(true);
  });

  it("never lets out one that states law by itself", () => {
    const last = on("2099-01-01");
    expect(last.all.filter((a) => a.legal && !a.reviewedBy)).toEqual([]);
    expect(last.all.length).toBe(RELEASES.size);
    // Off the live site every one can be read before its day.
    expect(articlesOn({ day: OPENING_DAY, early: true }).all.length).toBe(everyArticle().length);
  });

  // A guide at /templates/lien-waiver and the form at /legal-templates/lien-waiver would answer the same search. Before
  // a guide gets its day: retitle the form ("Fill in a lien waiver online"), link the two, compare the documents, and
  // add its slug here.
  const SETTLED: readonly string[] = [];
  it("has no guide competing with the form of the same template", () => {
    const forms = new Set(TEMPLATES.map((t) => t.slug));
    expect(on("2099-01-01").in("templates").filter((a) => forms.has(a.slug) && !SETTLED.includes(a.slug)).map((a) => a.slug)).toEqual([]);
  });

  it("dates an article by the day it comes out", () => {
    for (const a of on("2099-01-01").all) {
      expect(a.date).toBe(RELEASES.get(a.slug));
      expect(a.updated >= a.date).toBe(true);
    }
  });

  it("leaves the pages that aren't articles alone", () => {
    for (const path of ["/", "/pricing", "/citation-checker", "/legal-templates/safe", "/templates", "/blog", "/library/lien-waiver.docx"]) expect(opening.has(path), path).toBe(true);
  });
});
