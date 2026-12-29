import { describe, expect, it } from "vitest";
import { excerpt, findsWords, matchRanges, modifierAt, named, parseSearch, searchesFor, searchQuery, searchText, searchTimes, suggestSearch, withModifier, wordsIn } from "./search";

const NY = "America/New_York";
/** A Thursday. */
const now = new Date("2026-12-24T17:00:00.000Z");
const part = (key: string | null, value: string, more = {}) => ({ key, value, quoted: false, not: false, ...more });

describe("parseSearch", () => {
  it("reads words, phrases, what to leave out and modifiers, in the order they're typed", () => {
    expect(parseSearch('indemnity "net 30 days" -draft in:#vendor-nda FROM:"Rachel Torres" -from:sam has:file')).toEqual([
      part(null, "indemnity"),
      part(null, "net 30 days", { quoted: true }),
      part(null, "draft", { not: true }),
      part("in", "#vendor-nda"),
      part("from", "Rachel Torres", { quoted: true }),
      part("from", "sam", { not: true }),
      part("has", "file"),
    ]);
  });

  it("takes what it can't read for words, and leaves out what's still being typed", () => {
    expect(parseSearch("has:banana before:soon re:lease")).toEqual([part(null, "has:banana"), part(null, "before:soon"), part(null, "re:lease")]);
    expect(parseSearch('from: in:# -- — "" "unfinished phrase')).toEqual([part(null, "unfinished phrase", { quoted: true })]);
    expect(parseSearch("-has:file")).toEqual([part(null, "has:file", { not: true })]);
    expect(parseSearch("  ")).toEqual([]);
  });

  it("goes back to the same text", () => {
    for (const text of ['indemnity "net 30 days" -draft in:#vendor-nda from:"Rachel Torres" before:2026-12-04', "during:december is:thread"]) expect(searchText(parseSearch(text))).toBe(text);
  });

  it("takes no longer for what was made to be slow", () => {
    const t = performance.now();
    for (const s of ['"'.repeat(20_000), "in:".repeat(10_000), "-".repeat(20_000), 'a"'.repeat(10_000), `from:"${"x ".repeat(10_000)}`]) {
      searchQuery(parseSearch(s));
      suggestSearch(s, s.length, { channels: ["a"], people: ["b"] });
    }
    expect(performance.now() - t).toBeLessThan(1_500);
  });

  it("knows a search that only leaves things out", () => {
    expect(searchesFor(parseSearch("-draft -in:#general"))).toBe(false);
    expect(searchesFor(parseSearch("-draft in:#general"))).toBe(true);
    expect(["lease", "from:sam lease", '"the lease"', "from:sam", "-draft in:#general", "?"].map((text) => findsWords(parseSearch(text)))).toEqual([true, true, true, false, false, false]);
  });
});

describe("a filter menu", () => {
  it("writes its modifier, in place of the one there was", () => {
    expect(withModifier("lease from:sam", "from", ["Rachel Torres"])).toBe('lease from:"Rachel Torres"');
    expect(withModifier("lease from:sam -from:dana", "from", [])).toBe("lease -from:dana");
    expect(withModifier("lease has:file", "has", ["file", "link"])).toBe("lease has:file has:link");
  });

  it("holds one choice of days", () => {
    expect(withModifier("lease after:2026-01-01 before:today", "during", ["last week"])).toBe('lease during:"last week"');
  });
});

describe("the words a search looks for", () => {
  it("are found from their start, in the plural or the singular, and numbers whole", () => {
    expect(searchQuery(parseSearch("agreements"))).toBe("(('agreements':* | 'agreement':*))");
    expect(searchQuery(parseSearch("party"))).toBe("(('party':* | 'parties':*))");
    expect(searchQuery(parseSearch("Lease 30"))).toBe("('lease':*) & ('30')");
    expect(searchQuery(parseSearch("clauses businesses analysis status"))).toBe("(('clauses':* | 'clause':*)) & (('businesses':* | 'business':*)) & ('analysis':*) & ('status':*)");
  });

  it("stand side by side when they're typed as one, or in a phrase", () => {
    expect(searchQuery(parseSearch("non-compete 5.1 24-cv-1187"))).toBe("('non' <-> 'compete':*) & ('5' <-> '1') & ('24' <-> 'cv' <-> '1187')");
    expect(searchQuery(parseSearch('"Net 30 days" -"first draft"'))).toBe("('net' <-> '30' <-> 'days') & !('first' <-> 'draft')");
  });

  it("have no case, accents or apostrophes, and can't break the query", () => {
    expect(searchQuery(parseSearch("O'Brien"))).toBe("('obrien':*)");
    expect(searchQuery(parseSearch("José’s"))).toBe("('joses':* | 'jose':*)".replace(/^(.*)$/, "($1)"));
    expect(searchQuery(parseSearch("a&b|c!(d) '\\:*"))).toBe("('a' <-> 'b' <-> 'c' <-> 'd')");
    expect(searchQuery(parseSearch("in:#general"))).toBeNull();
  });

  it("are marked where they stand", () => {
    const marked = (text: string, q: string) => matchRanges(text, parseSearch(q)).map(([a, b]) => text.slice(a, b));
    expect(marked("The Agreement, and two agreements", "agreements")).toEqual(["Agreement", "agreements"]);
    expect(marked("A non-compete in 5.1(b); a noncompete", "non-compete 5.1")).toEqual(["non-compete", "5.1"]);
    expect(marked("Net 30 days, not net 300 days", '"net 30 days"')).toEqual(["Net 30 days"]);
    expect(marked("José O’Brien’s lease", "jose o'brien -lease")).toEqual(["José", "O’Brien’s"]);
    expect(marked("one two two", "one two \"two two\"")).toEqual(["one", "two two"]);
    expect(wordsIn("nda_v2.docx")).toEqual([{ word: "nda", from: 0, to: 3 }, { word: "v2", from: 4, to: 6 }, { word: "docx", from: 7, to: 11 }]);
  });

  it("are shown with the words around them", () => {
    const parts = parseSearch("exhibit");
    expect(excerpt("See the\n\nexhibit  list", parts)).toEqual({ text: "See the exhibit list", marks: [[8, 15]] });
    const long = `${"Before it there is a good deal of talk. ".repeat(20)}The exhibit is here. ${"And more after it. ".repeat(20)}`;
    const e = excerpt(long, parts, 120);
    expect(e.text.length).toBeLessThanOrEqual(122);
    expect(e.text).toMatch(/^…\S.*\S…$/);
    expect(e.marks.map(([a, b]) => e.text.slice(a, b))).toEqual(["exhibit"]);
    expect(excerpt(long, parseSearch("in:#general"), 120)).toMatchObject({ text: expect.stringMatching(/^Before it there/), marks: [] });
  });
});

describe("whom and where", () => {
  const people = ["Sam Reyes", "Samantha Okafor", "Dana Okafor", "José Álvarez"];
  const who = (value: string) => named(value, people, (p) => p);
  it("are found by any word of their name, and everyone it could be counts", () => {
    expect(who("sam")).toEqual(["Sam Reyes", "Samantha Okafor"]);
    expect(who("@okafor")).toEqual(["Samantha Okafor", "Dana Okafor"]);
    expect(who("jose alv")).toEqual(["José Álvarez"]);
    expect(who("reyes sam")).toEqual([]);
    expect(who("@")).toEqual([]);
  });

  it("are the one with that very name when there is one", () => {
    expect(named("#lease", ["lease-renewal", "lease"], (c) => c)).toEqual(["lease"]);
    expect(named("#renewal", ["lease-renewal", "lease"], (c) => c)).toEqual(["lease-renewal"]);
  });
});

describe("days", () => {
  const times = (text: string, at = now) => {
    const { since, until } = searchTimes(parseSearch(text), at, NY);
    return [since, until].map((t) => t && t.replace(":00:00.000Z", ""));
  };
  it("are the firm's, and before and after leave out the one they name", () => {
    expect(times("on:2026-12-04")).toEqual(["2026-12-04T05", "2026-12-05T05"]);
    expect(times("before:12/4/2026")).toEqual([null, "2026-12-04T05"]);
    expect(times("after:2026-07-04")).toEqual(["2026-07-05T04", null]);
    expect(times("after:2026-12-01 before:2026-12-24")).toEqual(["2026-12-02T05", "2026-12-24T05"]);
    // Still the 23rd in New York.
    expect(times("on:today", new Date("2026-12-24T03:00:00Z"))).toEqual(["2026-12-23T05", "2026-12-24T05"]);
  });

  it("can be a week, a month or a year, by name", () => {
    expect(times("during:december")).toEqual(["2026-12-01T05", "2027-01-01T05"]);
    expect(times('during:"dec 2025"')).toEqual(["2025-12-01T05", "2026-01-01T05"]);
    expect(times("during:2025")).toEqual(["2025-01-01T05", "2026-01-01T05"]);
    expect(times("during:2026-07")).toEqual(["2026-07-01T04", "2026-08-01T04"]);
    expect(times("during:last-week")).toEqual(["2026-12-13T05", "2026-12-20T05"]);
    expect(times("during:week")).toEqual(["2026-12-20T05", "2026-12-27T05"]);
    expect(times("before:last-month", new Date("2026-01-15T12:00:00Z"))).toEqual([null, "2025-12-01T05"]);
  });

  it("without a year are the latest there has been", () => {
    expect(times("on:thursday")).toEqual(["2026-12-24T05", "2026-12-25T05"]);
    expect(times("on:friday")).toEqual(["2026-12-18T05", "2026-12-19T05"]);
    expect(times('on:"dec 25"')).toEqual(["2025-12-25T05", "2025-12-26T05"]);
    expect(times("on:2/29")).toEqual(["2024-02-29T05", "2024-03-01T05"]);
    expect(times("during:january", new Date("2026-01-15T12:00:00Z"))).toEqual(["2026-01-01T05", "2026-02-01T05"]);
  });

  it("that aren't are words", () => {
    for (const text of ["on:2/30", "before:2026-13", "after:someday", "during:ju"]) expect(parseSearch(text)[0]!.key).toBeNull();
  });
});

describe("suggestions", () => {
  const known = { channels: ["firm-general", "vendor-nda"], people: ["Rachel Torres", "Sam Reyes"] };
  const at = (text: string, caret = text.length) => suggestSearch(text, caret, known);
  it("offer the modifiers, then what goes after one", () => {
    expect(at("").map((s) => s.label)).toEqual(["in:", "from:", "to:", "has:", "is:", "before:", "after:", "on:", "during:"]);
    expect(at("lease fr")).toEqual([{ label: "from:", hint: "who wrote it", text: "lease from:", caret: 11 }]);
    expect(at("in:nda")).toEqual([{ label: "#vendor-nda", text: "in:#vendor-nda ", caret: 15 }]);
    expect(at("in:@").map((s) => s.label)).toEqual(["Rachel Torres", "Sam Reyes"]);
    expect(at("from:rach")[0]).toMatchObject({ text: 'from:"Rachel Torres" ' });
    expect(at('-from:"rach')[0]).toMatchObject({ text: '-from:"Rachel Torres" ' });
    expect(at("has:").map((s) => s.label)).toEqual(["link", "file", "pin", "reaction", "task"]);
    expect(at("during:last").map((s) => s.text)).toEqual(['during:"last week" ', 'during:"last month" ', 'during:"last year" ']);
    expect(at("from:m").map((s) => s.label)).toEqual(["me"]);
  });

  it("go where the caret is, and leave the rest alone", () => {
    expect(at("in:ven lease", 6)[0]).toEqual({ label: "#vendor-nda", text: "in:#vendor-nda lease", caret: 15 });
    expect(at('from:"rachel tor" lease', 12)[0]).toMatchObject({ text: 'from:"Rachel Torres" lease' });
    expect(at('from:"rach lease', 10)[0]).toMatchObject({ text: 'from:"Rachel Torres" lease' });
    expect(at('"net 30" from:sa')[0]).toMatchObject({ text: '"net 30" from:"Sam Reyes" ' });
    expect(at('"net 30 fr')).toEqual([]);
  });

  it("know which modifier the caret is in", () => {
    const text = 'lease from:"rachel tor" before:';
    expect([3, 9, 11, 20, text.length].map((caret) => modifierAt(text, caret))).toEqual([null, null, "from", "from", "before"]);
    expect(modifierAt("-IN:gen", 7)).toBe("in");
    expect(modifierAt("in:#general ", 12)).toBeNull();
  });

  it("have nothing to add to a plain word", () => {
    expect(at("indemnity")).toEqual([]);
    expect(at("-dra")).toEqual([]);
  });
});

describe("an emoji", () => {
  it("isn't a word, so a search for one alone looks for nothing", () => {
    expect(wordsIn("❤️ done👍🏽 1️⃣")).toEqual([
      { word: "done", from: 3, to: 7 },
      { word: "1\uFE0F\u20E3", from: 12, to: 15 },
    ]);
    expect(parseSearch("❤️")).toEqual([]);
    expect(searchQuery(parseSearch("❤️ lease"))).toBe("('lease':*)");
  });
});
