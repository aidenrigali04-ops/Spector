import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findTemplate, libraryOn, TEMPLATES } from "./catalog";
import { SHELVES } from "./library";
import { OPENING_DAY, RELEASES, WAITING } from "./releases";

const opening = libraryOn({ day: OPENING_DAY, early: false });
const slugs = (list: { slug: string }[]) => list.map((t) => t.slug);

/** The site's own files, without the library's texts, the lists about them and the tests. */
function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!path.endsWith("templates/library")) yield* files(path);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$|^(releases|firm-template)\.ts$/.test(name)) yield path;
  }
}

describe("the templates' schedule", () => {
  it("has a day or a law check for every template, and never both", () => {
    expect(slugs(TEMPLATES).filter((s) => RELEASES.has(s) === s in WAITING)).toEqual([]);
    expect([...RELEASES.keys(), ...Object.keys(WAITING)].filter((s) => !findTemplate(s))).toEqual([]);
    expect(Object.values(WAITING).filter((w) => !/^.{8,}\.$/.test(w))).toEqual([]);
  });

  it("opens with something on every shelf", () => {
    expect(SHELVES.filter((s) => opening.on(s).length < 5).map((s) => s.slug)).toEqual([]);
    // A shelf's page starts from questions people ask, each answered by a template on it.
    expect(SHELVES.filter((s) => !s.asks.some(([slug]) => opening.find(slug))).map((s) => s.slug)).toEqual([]);
  });

  it("adds eight at most, on Mondays", () => {
    const later = new Map<string, number>();
    for (const day of RELEASES.values()) if (day !== OPENING_DAY) later.set(day, (later.get(day) ?? 0) + 1);
    expect([...later].filter(([day, n]) => n > 8 || day < OPENING_DAY || new Date(`${day}T12:00:00Z`).getUTCDay() !== 1)).toEqual([]);
    expect([...later.keys()]).toEqual([...later.keys()].sort());
  });

  it("opens with every template another page names", () => {
    const named = [...files("src/components/site")].flatMap((path) => [...readFileSync(path, "utf8").matchAll(/"([a-z0-9-]+)"/g)].map(([, s]) => s!).filter((s) => findTemplate(s)));
    expect(named.length).toBeGreaterThan(15);
    expect([...new Set(named)].filter((s) => !opening.find(s))).toEqual([]);
  });

  it("keeps one that's still to come off its shelf until its day", () => {
    const [slug, day] = [...RELEASES].find(([, d]) => d !== OPENING_DAY)!;
    const t = findTemplate(slug)!;
    expect(opening.find(slug)).toBeUndefined();
    expect(slugs(opening.on(t.shelf))).not.toContain(slug);
    const then = libraryOn({ day, early: false });
    expect(then.find(slug)).toBe(t);
    expect(then.all.length).toBeGreaterThan(opening.all.length);
    // One whose law hasn't been read never comes out by itself.
    const last = libraryOn({ day: "2099-01-01", early: false });
    expect(last.all.length).toBe(TEMPLATES.length - Object.keys(WAITING).length);
    // Off the live site every one can be read before its day.
    expect(libraryOn({ day: OPENING_DAY, early: true }).all).toBe(TEMPLATES);
  });
});
