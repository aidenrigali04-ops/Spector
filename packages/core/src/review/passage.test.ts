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

describe("a word that a line breaks in two", () => {
  // As the page's text keeps it: a soft hyphen for the hyphen printed at the line's end.
  const page = "Stopped the medica\u00adtion after a follow\u00adup visit on claim CLM\u00ad00123 for 2019-\n2020, vitamin B\u00ad12.";

  it("is found as one word, and the page's own characters come back", () => {
    expect(slice(page, locateQuote(page, "the medication after"))).toBe("the medica\u00adtion after");
    expect(locateOccurrences(page, "Stopped the medication")).toEqual([{ start: 0, end: 23 }]);
  });

  it("is found with the hyphen it may have of its own", () => {
    expect(slice(page, locateQuote(page, "a follow-up visit"))).toBe("a follow\u00adup visit");
    expect(slice(page, locateQuote(page, "claim CLM-00123"))).toBe("claim CLM\u00ad00123");
    expect(slice(page, locateQuote(page, "for 2019-2020"))).toBe("for 2019-\n2020");
  });

  it("is found by the page's own words, also where the word is whole", () => {
    const twice = "medica\u00adtion, then medication";
    expect(locateOccurrences(twice, "medica\u00adtion")).toEqual([
      { start: 0, end: 11 },
      { start: 18, end: 28 },
    ]);
    expect(slice(page, locateQuote(page, "tion after"))).toBe("tion after");
    expect(slice(page, locateQuote(page, "\u00adtion after"))).toBe("\u00adtion after");
  });

  it("is never taken for another word: a hyphen that may be the word's own isn't left out", () => {
    for (const [printed, other] of [
      ["pre\u00adposition", "preposition"],
      ["un\u00adionized", "unionized"],
      ["Co\u00adop", "Coop"],
    ] as const) {
      const text = `The tenant ${printed} it.`;
      expect(locateQuote(text, `tenant ${other}`), other).toBeNull();
      // The hyphen is printed there, and the page's own words always find themselves.
      expect(slice(text, locateQuote(text, `tenant ${printed.replace("\u00ad", "-")}`))).toBe(`tenant ${printed}`);
      expect(slice(text, locateQuote(text, `tenant ${printed}`))).toBe(`tenant ${printed}`);
      expect(locateQuote(`The tenant ${other} it.`, `tenant ${printed}`)).toBeNull();
    }
  });

  it("broken after \"re\", is neither of the two words it may be", () => {
    for (const rest of ["signed", "leased", "covered", "SIGNED"]) {
      const start = rest === "SIGNED" ? "RE" : "re";
      for (const text of [`The clerk ${start}\u00ad${rest} it.`, `The clerk ${start}-\n${rest} it.`]) {
        expect(locateQuote(text, `clerk ${start}${rest}`)).toBeNull();
        expect(locateQuote(text, `clerk ${start}-${rest}`)).toBeNull();
      }
      const broken = `The clerk ${start}\u00ad${rest} it.`;
      expect(slice(broken, locateQuote(broken, `clerk ${start}\u00ad${rest}`))).toBe(`clerk ${start}\u00ad${rest}`);
      // In one piece on the page, each is found as itself only.
      expect(locateQuote(`The clerk ${start}-${rest} it.`, `clerk ${start}\u00ad${rest}`)).toBeNull();
      expect(slice(`The clerk ${start}-${rest} it.`, locateQuote(`The clerk ${start}-${rest} it.`, `clerk ${start}-${rest}`))).toBe(`clerk ${start}-${rest}`);
    }
    // Only where the word starts so.
    expect(slice("before\u00adhand", locateQuote("before\u00adhand", "beforehand"))).toBe("before\u00adhand");
    expect(locateQuote("a non-re\u00adsigned lease", "non-re-signed")).toBeNull();
  });

  it("keeps a hyphen printed in a word that no line breaks, and one beside a digit", () => {
    const whole = "Her well-being came first. The parties re-signed it.";
    expect(slice(whole, locateQuote(whole, "Her well-being"))).toBe("Her well-being");
    expect(locateQuote(whole, "Her wellbeing")).toBeNull();
    expect(locateQuote(whole, "resigned")).toBeNull();
    expect(locateQuote("Her wellbeing came first. They resigned.", "well-being")).toBeNull();
    expect(locateQuote("Her wellbeing came first. They resigned.", "re-signed")).toBeNull();
    expect(locateQuote(page, "vitamin B12")).toBeNull();
    expect(locateQuote(page, "CLM00123")).toBeNull();
    expect(locateQuote(page, "20192020")).toBeNull();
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
