import { describe, expect, it } from "vitest";
import { cfrCitations, lawCitations, lawCitationText, lawSectionUrl, uscCitations } from "./law-text";

describe("United States Code citations in a text", () => {
  it("reads the title, the section and the levels below it", () => {
    expect(uscCitations("Plaintiff sues under 42 U.S.C. § 1983 and 42 U.S.C. § 2000e-2(a)(1).")).toEqual([
      { corpus: "usc", title: "42", section: "1983", subsections: [] },
      { corpus: "usc", title: "42", section: "2000e-2", subsections: ["a", "1"] },
    ]);
  });

  it("reads the ways the Code is abbreviated", () => {
    const sections = (t: string) => uscCitations(t).map((c) => lawCitationText(c));
    expect(sections("15 USC 78j(b)")).toEqual(["15 U.S.C. § 78j(b)"]);
    expect(sections("28 U.S.C.A. § 1331")).toEqual(["28 U.S.C. § 1331"]);
    expect(sections("28 U. S. C. §1332(a)")).toEqual(["28 U.S.C. § 1332(a)"]);
    expect(sections("42 U.S.C. § 2000e–2")).toEqual(["42 U.S.C. § 2000e-2"]);
    expect(sections("18 U.S.C. Section 1962(c)")).toEqual(["18 U.S.C. § 1962(c)"]);
    expect(sections("42 U.S.C. §§ 1981, 1983")).toEqual(["42 U.S.C. § 1981"]);
    expect(sections("42 U.S.C. § 1396a(a)(10)(A)")).toEqual(["42 U.S.C. § 1396a(a)(10)(A)"]);
    expect(sections("15 U.S.C. § 78u-4(b)")).toEqual(["15 U.S.C. § 78u-4(b)"]);
  });

  it("reads a year or a note in parentheses after the section as no subsection", () => {
    const sections = (t: string) => uscCitations(t).map((c) => lawCitationText(c));
    expect(sections("42 U.S.C. § 1983 (2018)")).toEqual(["42 U.S.C. § 1983"]);
    expect(sections("18 U.S.C. § 922(g)(1) (2012)")).toEqual(["18 U.S.C. § 922(g)(1)"]);
    expect(sections("42 U.S.C. § 1988(b) (fees)")).toEqual(["42 U.S.C. § 1988(b)"]);
  });

  it("reads nothing from a reporter citation or a title the Code does not have", () => {
    expect(uscCitations("Harlow v. Fitzgerald, 457 U.S. 800 (1982)")).toEqual([]);
    expect(uscCitations("99 U.S.C. § 1")).toEqual([]);
    expect(uscCitations("29 C.F.R. § 1604.11")).toEqual([]);
  });

  it("reads Code of Federal Regulations sections, and not a whole part", () => {
    const sections = (t: string) => cfrCitations(t).map((c) => lawCitationText(c));
    expect(sections("See 29 C.F.R. § 1604.11(a) and 29 CFR 825.220(c).")).toEqual(["29 C.F.R. § 1604.11(a)", "29 C.F.R. § 825.220(c)"]);
    expect(sections("17 C.F.R. § 240.10b-5")).toEqual(["17 C.F.R. § 240.10b-5"]);
    expect(sections("29 C.F.R. § 541.100 (2024)")).toEqual(["29 C.F.R. § 541.100"]);
    expect(sections("40 C.F.R. pt. 60")).toEqual([]);
    expect(sections("26 C.F.R. § 1.401(k)-1(a)(2)")).toEqual(["26 C.F.R. § 1.401(k)-1(a)(2)"]);
    expect(cfrCitations("26 C.F.R. § 1.401(k)-1(a)(2)")[0]).toMatchObject({ section: "1.401(k)-1", subsections: ["a", "2"] });
    expect(cfrCitations("29 C.F.R. § 2584.8477(e)-1.")[0]).toMatchObject({ section: "2584.8477(e)-1", subsections: [] });
    expect(cfrCitations("29 C.F.R. § 2590.715-2715A1")[0]!.section).toBe("2590.715-2715a1");
    expect(cfrCitations("29 C.F.R. § 4041A.21")[0]!.section).toBe("4041a.21");
    expect(cfrCitations("41 C.F.R. § 60-1.4(a)")[0]).toMatchObject({ section: "60-1.4", subsections: ["a"] });
    expect(cfrCitations("40 C.F.R. §§ 261.3-261.4")[0]).toMatchObject({ section: "261.3-261.4", range: true });
    expect(uscCitations("28 U.S.C. §§ 1331–1332")[0]).toMatchObject({ section: "1331-1332", range: true });
    expect(uscCitations("42 U.S.C. § 2000e-2")[0]!.range).toBeUndefined();
    expect(sections("42 U.S.C. § 1983")).toEqual([]);
  });

  it("reads both kinds from one text, in the order written", () => {
    expect(lawCitations("Under 29 C.F.R. § 1604.11 and 42 U.S.C. § 2000e-2(a).").map((c) => lawCitationText(c))).toEqual(["29 C.F.R. § 1604.11", "42 U.S.C. § 2000e-2(a)"]);
    expect(lawCitations("People v. X, 29 Cal.4th 1; 42 U.S.C. § 1983; 29 C.F.R. § 1604.11").map((c) => lawCitationText(c))).toEqual(["42 U.S.C. § 1983", "29 C.F.R. § 1604.11"]);
    expect(lawSectionUrl({ corpus: "cfr", title: "29", section: "1604.11" })).toBe("https://www.ecfr.gov/current/title-29/section-1604.11");
  });

  it("gives the publisher's page for a section", () => {
    expect(lawSectionUrl({ title: "42", section: "1983" })).toBe("https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title42-section1983&num=0&edition=prelim");
  });
});
