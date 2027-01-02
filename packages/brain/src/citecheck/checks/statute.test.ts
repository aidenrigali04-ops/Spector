import type { LawSection, LawText } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { dayInWords, hasSubsections, quotedFromSection, statuteChecks } from "./statute";

const RELEASE = { corpus: "usc", release: "119-162not155", through: "2026-12-17" };
const section = (over: Partial<LawSection> = {}): LawSection => ({
  corpus: "usc",
  title: "42",
  section: "1983",
  heading: "Civil action for deprivation of rights",
  body: "Every person who, under color of any statute, ordinance, regulation, custom, or usage, of any State, subjects any citizen to the deprivation of any rights, privileges, or immunities secured by the Constitution and laws, shall be liable to the party injured in an action at law.",
  credit: "",
  status: "",
  chapter: "CHAPTER 21—CIVIL RIGHTS",
  titleName: "THE PUBLIC HEALTH AND WELFARE",
  ...over,
});
const TITLE_VII = section({
  section: "2000e-2",
  heading: "Unlawful employment practices",
  body: "(a) Employer practices It shall be an unlawful employment practice for an employer—\n(1) to fail or refuse to hire or to discharge any individual because of such individual’s race, color, religion, sex, or national origin; or\n(2) to limit, segregate, or classify his employees.\n(b) Employment agency practices It shall be an unlawful employment practice for an employment agency to fail or refuse to refer for employment any individual.",
});
const law = (sections: LawSection[] | null): LawText => ({
  section: async () => (sections === null ? null : { release: RELEASE, sections }),
  search: async () => null,
});
const cited = (text: string, quotedText: string | null = null) => ({ rawText: text, fullText: text, quotedText });
const by = async (text: string, sections: LawSection[] | null, quoted: string | null = null) => {
  const got = await statuteChecks(cited(text, quoted), law(sections));
  return got && Object.fromEntries(got.map((r) => [r.kind, r]));
};

describe("a United States Code citation", () => {
  it("passes what code can read of a section in force, and leaves support unjudged", async () => {
    const got = (await by("42 U.S.C. § 1983", [section()]))!;
    expect(Object.keys(got)).toHaveLength(6);
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "42 U.S.C. § 1983 is in the United States Code, current through Dec 17, 2026" });
    expect(got.existence!.evidenceText).toContain("Every person who, under color of any statute");
    expect(got.metadata).toMatchObject({ outcome: "pass", reason: 'It is headed "Civil action for deprivation of rights"' });
    expect(got.pin_cite!.outcome).toBe("not_applicable");
    expect(got.quote_fidelity!.outcome).toBe("not_applicable");
    expect(got.proposition_support).toMatchObject({ outcome: "out_of_coverage" });
    expect(got.treatment).toMatchObject({ outcome: "pass" });
    expect(got.treatment!.reason).toContain("Court decisions on the section are not checked");
  });

  it("fails a section the Code does not have", async () => {
    const got = (await by("42 U.S.C. § 1983z", []))!;
    expect(got.existence).toMatchObject({ outcome: "fail", reason: "No section 1983z in Title 42 of the United States Code, current through Dec 17, 2026" });
    expect(got.treatment!.outcome).toBe("not_applicable");
  });

  it("warns that a section was repealed, and does not compare words with it", async () => {
    const got = (await by("42 U.S.C. § 1984", [section({ section: "1984", heading: "Omitted", body: "", status: "repealed" })], "any words"))!;
    expect(got.existence!.outcome).toBe("pass");
    expect(got.treatment).toMatchObject({ outcome: "warn" });
    expect(got.treatment!.reason).toContain("42 U.S.C. § 1984 was repealed");
    expect(got.quote_fidelity!.outcome).toBe("uncertain");
  });

  it("checks the levels cited below the section", async () => {
    expect((await by("42 U.S.C. § 2000e-2(a)(1)", [TITLE_VII]))!.pin_cite).toMatchObject({ outcome: "pass", reason: "The section has a subsection (a)(1)" });
    expect((await by("42 U.S.C. § 2000e-2(b)(1)", [TITLE_VII]))!.pin_cite).toMatchObject({ outcome: "fail" });
    expect((await by("42 U.S.C. § 2000e-2(z)", [TITLE_VII]))!.pin_cite).toMatchObject({ outcome: "fail" });
  });

  it("passes words the section has and fails words it does not", async () => {
    expect((await by("42 U.S.C. § 1983", [section()], "“shall be liable to the party injured”"))!.quote_fidelity!.outcome).toBe("pass");
    expect((await by("42 U.S.C. § 1983", [section()], "shall be strictly liable to the party injured"))!.quote_fidelity!.outcome).toBe("warn");
  });

  it("reads a year after the section as a year, and the first section of a range", async () => {
    expect((await by("42 U.S.C. § 1983 (2018)", [section()]))!.pin_cite!.outcome).toBe("not_applicable");
    const asked: string[] = [];
    const ranged: LawText = {
      section: async (c) => {
        asked.push(c.section);
        return { release: RELEASE, sections: c.section === "1331" ? [section({ title: "28", section: "1331", heading: "Federal question" })] : [] };
      },
      search: async () => null,
    };
    const got = (await statuteChecks(cited("28 U.S.C. §§ 1331–1332"), ranged))!;
    expect(asked).toEqual(["1331-1332", "1331"]);
    // Without "§§" a hyphen is the number's own: a made-up section must not pass as the one before the hyphen.
    expect((await statuteChecks(cited("28 U.S.C. § 1331-9"), ranged))!.find((r) => r.kind === "existence")!.outcome).toBe("fail");
    expect(got.find((r) => r.kind === "existence")).toMatchObject({ outcome: "pass", reason: "28 U.S.C. § 1331 is in the United States Code, current through Dec 17, 2026" });
  });

  it("reads a regulation the same way, and names the Code of Federal Regulations", async () => {
    const reg = section({ corpus: "cfr", title: "29", section: "1604.11", heading: "Sexual harassment.", body: "(a) Harassment on the basis of sex is a violation of section 703 of title VII.\n(b) The Commission will look at the record as a whole." });
    const got = (await by("29 C.F.R. § 1604.11(a)", [reg], "Harassment on the basis of sex is a violation"))!;
    expect(got.existence).toMatchObject({ outcome: "pass", reason: "29 C.F.R. § 1604.11 is in the Code of Federal Regulations, current through Dec 17, 2026" });
    expect(got.metadata!.reason).toBe('It is headed "Sexual harassment"');
    expect(got.pin_cite!.outcome).toBe("pass");
    expect(got.quote_fidelity!.outcome).toBe("pass");
    expect((await by("29 C.F.R. § 1604.11", [section({ corpus: "cfr", title: "29", section: "1604.11", heading: "[Reserved]", body: "", status: "reserved" })]))!.treatment!.reason).toContain("is reserved and has no text");
  });

  it("says when an amendment is printed beside the text in force", async () => {
    const got = (await by("42 U.S.C. § 1983", [section(), section({ body: "A later text." })]))!;
    expect(got.treatment).toMatchObject({ outcome: "warn" });
    expect(got.treatment!.reason).toContain("More than one text");
  });

  it("answers nothing for a citation that is not to the Code, or when the Code can't be read", async () => {
    expect(await by("Fed. R. Civ. P. 12(b)(6)", [section()])).toBeNull();
    expect(await by("42 U.S.C. § 1983", null)).toBeNull();
    expect(await statuteChecks(cited("42 U.S.C. § 1983"), { section: () => Promise.reject(new Error("down")), search: async () => null })).toBeNull();
  });
});

describe("words quoted from a section", () => {
  const body = section().body;
  it("match whatever the quotation marks, dashes, case or spacing", () => {
    expect(quotedFromSection("Every person who,  under color of any statute", body)).toBe(true);
    expect(quotedFromSection("“EVERY PERSON WHO, under color of any statute.”", body)).toBe(true);
  });
  it("allow words left out at an ellipsis, in order only", () => {
    expect(quotedFromSection("Every person who . . . subjects any citizen … shall be liable", body)).toBe(true);
    expect(quotedFromSection("shall be liable ... Every person who", body)).toBe(false);
  });
  it("allow a bracketed alteration", () => {
    expect(quotedFromSection("subjects [a] citizen to the deprivation of any rights", body)).toBe(true);
  });
  it("match nested quotation marks and words that cross two provisions", () => {
    expect(quotedFromSection("\"The term 'person' includes one or more individuals\"", "The term “person” includes one or more individuals, governments, and agencies.")).toBe(true);
    expect(quotedFromSection("for an employer—(1) to fail or refuse to hire", TITLE_VII.body)).toBe(true);
  });
  it("answer at once for many alterations that never match", () => {
    const text = "a x ".repeat(80_000);
    const began = Date.now();
    expect(quotedFromSection(`${"a [x] ".repeat(12)}zq`, text)).toBe(false);
    expect(Date.now() - began).toBeLessThan(2000);
  });
  it("fail a changed word and an empty quotation", () => {
    expect(quotedFromSection("subjects any resident to the deprivation", body)).toBe(false);
    expect(quotedFromSection("…", body)).toBe(false);
  });
});

describe("helpers", () => {
  it("find each level after the one before", () => {
    expect(hasSubsections(TITLE_VII.body, ["a", "2"])).toBe(true);
    expect(hasSubsections(TITLE_VII.body, ["b", "2"])).toBe(false);
  });
  it("write a day in words", () => {
    expect(dayInWords("2026-12-17")).toBe("Dec 17, 2026");
    expect(dayInWords("soon")).toBe("soon");
  });
});
