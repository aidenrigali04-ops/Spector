import { describe, expect, it } from "vitest";
import { fold, searchFilter } from "./search";

/** The conditions in a PostgREST `or` list: split on commas outside double quotes. */
function conditions(filter: string): string[] {
  return filter.match(/(?:[^,"]|"(?:\\.|[^"\\])*")+/g) ?? [];
}
/** A double-quoted PostgREST value, unquoted. */
const unquote = (value: string) => value.slice(1, -1).replace(/\\(.)/g, "$1");

describe("fold", () => {
  it("ignores case and accents the way the database's private.fold does", () => {
    const cases: [string, string][] = [
      ["José ÁLVAREZ", "jose alvarez"],
      ["Zoë Brontë", "zoe bronte"],
      ["Nguyễn Thị Ánh", "nguyen thi anh"],
      ["Šimić-Çelik", "simic-celik"],
      ["Øyvind Æsir", "øyvind æsir"],
    ];
    for (const [text, folded] of cases) expect(fold(text)).toBe(folded);
  });

  it("folds only Latin accents: other scripts keep their letters and marks, as the database does", () => {
    const cases: [string, string][] = [
      ["Андрей Йорк", "андрей йорк"],
      ["Фёдор", "фёдор"],
      ["김민준", "김민준"],
      ["Άθηνα Παπαδοπούλου", "άθηνα παπαδοπούλου"],
      ["ガルシア", "ガルシア"],
      ["प्रिया शर्मा", "प्रिया शर्मा"],
      ["Zoë Чен", "zoe чен"],
    ];
    for (const [text, folded] of cases) expect(fold(text), text).toBe(folded);
  });
});

describe("searchFilter", () => {
  it("is null when there's nothing to search for", () => {
    expect(searchFilter("")).toBeNull();
    expect(searchFilter("   ")).toBeNull();
    expect(searchFilter("**")).toBeNull();
  });

  it("looks in the folded search text and the matter numbers", () => {
    expect(searchFilter("  José ")).toBe('search_text.ilike."*jose*",matter_numbers.ilike."*jose*"');
    expect(searchFilter("1030.003")).toContain('matter_numbers.ilike."*1030.003*"');
  });

  it("quotes and escapes what people type, so commas, parentheses, quotes and backslashes can't break the filter", () => {
    for (const typed of ["Smith, Jones & Co.", "O'Brien (NY)", 'Say "hi"', "back\\slash", "a.b:c"]) {
      const parts = conditions(searchFilter(typed)!);
      expect(parts.length, typed).toBeGreaterThanOrEqual(2);
      for (const part of parts) expect(part, typed).toMatch(/^(search_text|matter_numbers)\.ilike\."(?:\\.|[^"\\])*"$/);
      const value = unquote(parts[0]!.slice("search_text.ilike.".length));
      expect(value.replace(/\\([\\%_])/g, "$1"), typed).toBe(`*${fold(typed).trim()}*`);
    }
  });

  it("can leave out the matter numbers, for people, who have none", () => {
    expect(searchFilter("  Ilse ", { matterNumbers: false })).toBe('search_text.ilike."*ilse*"');
    expect(searchFilter("555-0150", { matterNumbers: false })).toBe('search_text.ilike."*555-0150*",search_text.ilike."*5550150*"');
  });

  it("matches % and _ as text, not as wildcards", () => {
    expect(searchFilter("50%_")).toBe('search_text.ilike."*50\\\\%\\\\_*",matter_numbers.ilike."*50\\\\%\\\\_*"');
  });

  it("finds a phone number however it's written", () => {
    expect(searchFilter("555-0142")).toContain('search_text.ilike."*5550142*"');
    expect(searchFilter("(212) 555-0142")).toContain('search_text.ilike."*2125550142*"');
    expect(searchFilter("+1 (212) 555-0142")).toContain('search_text.ilike."*2125550142*"');
    expect(searchFilter("+44 20 7946 0958")).toContain('search_text.ilike."*442079460958*"');
    expect(searchFilter("acme 2")).not.toContain('"*2*"');
  });
});
