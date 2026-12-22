import { describe, expect, it } from "vitest";
import { locateOccurrences, locateQuote, passageContext } from "./passage";

const slice = (text: string, at: { start: number; end: number } | null) => (at ? text.slice(at.start, at.end) : null);

describe("locateOccurrences", () => {
  it("finds the same quote twice on one page, each with its own offsets", () => {
    const page = "Pain is 7 of 10 today.\nPlan: rest.\nAt follow-up, pain is 7 of 10 again. Pain is 7 of 10 at discharge.";
    const found = locateOccurrences(page, "Pain is 7 of 10");
    expect(found).toHaveLength(2); // the lower-case one is different text
    expect(found.map((f) => page.slice(f.start, f.end))).toEqual(["Pain is 7 of 10", "Pain is 7 of 10"]);
    expect(found[0]!.start).toBe(0);
    expect(found[1]!.start).toBe(page.lastIndexOf("Pain is 7 of 10"));
  });

  it("matches across a line break, and gives the page's own characters back", () => {
    const page = "Patient reports lumbar\n   pain since the collision.";
    expect(slice(page, locateQuote(page, "lumbar pain since"))).toBe("lumbar\n   pain since");
  });

  it("matches an accented name however each side wrote it", () => {
    const decomposed = "Seen by Dr. José Núñez on 3 March.";
    const composedName = "Dr. José Núñez";
    const at = locateQuote(decomposed, composedName)!;
    // The offsets are in the page's text, combining marks included.
    expect(decomposed.slice(at.start, at.end)).toBe("Dr. José Núñez");
    expect(slice("Seen by Dr. José Núñez.", locateQuote("Seen by Dr. José Núñez.", "Dr. José Núñez"))).toBe(composedName);
    // An unaccented name is a different name.
    expect(locateQuote(decomposed, "Dr. Jose Nunez")).toBeNull();
  });

  it("a page header that repeats is one occurrence per page, and a quote that isn't there is nowhere", () => {
    const header = "Riverside Clinic · Patient 4471";
    const page = `${header}\nVisit note. Riverside Clinic is closed Sundays.`;
    expect(locateOccurrences(page, header)).toEqual([{ start: 0, end: header.length }]);
    expect(locateOccurrences(page, "Lakeside Clinic")).toEqual([]);
    expect(locateOccurrences(page, "   ")).toEqual([]);
  });

  it("treats the quote's punctuation as text, never as a pattern", () => {
    const page = "Cost (est.) $1,200.00 [see p. 4]";
    expect(slice(page, locateQuote(page, "(est.) $1,200.00 [see p. 4]"))).toBe("(est.) $1,200.00 [see p. 4]");
    expect(locateQuote(page, "Cost .est.")).toBeNull();
  });
});

describe("a script that composes without combining marks", () => {
  it("still finds the words as written", () => {
    const page = "\u1112\u1161\u11ab \u1100\u1173\u11af and again \u1112\u1161\u11ab";
    expect(locateOccurrences(page, "\u1112\u1161\u11ab")).toEqual([
      { start: 0, end: 3 },
      { start: page.length - 3, end: page.length },
    ]);
  });
});

describe("passageContext", () => {
  it("gives a few words either side, on one line", () => {
    const page = `${"x".repeat(100)} before the\nquote HERE IT IS and after it ${"y".repeat(100)}`;
    const at = locateQuote(page, "HERE IT IS")!;
    const c = passageContext(page, at, 20);
    expect(c.quote).toBe("HERE IT IS");
    expect(c.before.startsWith("…")).toBe(true);
    expect(c.before.endsWith("quote ")).toBe(true);
    expect(c.after.endsWith("…")).toBe(true);
    expect(c.before).not.toContain("\n");
  });

  it("never cuts inside a word", () => {
    const page = "Section 4. Rent. The tenant pays. Signed for the landlord by the agent. Section 9. Renewal term applies.";
    const at = locateQuote(page, "The tenant pays.")!;
    const c = passageContext(page, at, 12);
    expect(c.before).toBe("…4. Rent. ");
    expect(c.after).toBe(" Signed for…");
  });
});
