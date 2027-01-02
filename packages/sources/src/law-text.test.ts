import { describe, expect, it } from "vitest";
import { cfrCitations, lawCitationAtStart, lawCitations, lawCitationText, stateCitationsFound, lawSectionUrl, ruleCitations, ruleCitationsFound, uscCitations } from "./law-text";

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

  it("reads the federal court rules in the ways they are cited", () => {
    const rules = (t: string) => ruleCitations(t).map((c) => lawCitationText(c));
    expect(rules("Dismissal is proper under Fed. R. Civ. P. 12(b)(6). See Fed. R. Evid. 702; Fed. R. App. P. 4(a)(1)(A); Fed. R. Crim. P. 11(b); Fed. R. Bankr. P. 7001.")).toEqual([
      "Fed. R. Civ. P. 12(b)(6)",
      "Fed. R. Evid. 702",
      "Fed. R. App. P. 4(a)(1)(A)",
      "Fed. R. Crim. P. 11(b)",
      "Fed. R. Bankr. P. 7001",
    ]);
    expect(rules("Fed.R.Civ.P. 56(a)")).toEqual(["Fed. R. Civ. P. 56(a)"]);
    expect(rules("FRCP 26(f) and FRE 403")).toEqual(["Fed. R. Civ. P. 26(f)", "Fed. R. Evid. 403"]);
    expect(rules("Federal Rule of Civil Procedure 23(b)(3) and Federal Rule of Evidence 801(d)(2)")).toEqual(["Fed. R. Civ. P. 23(b)(3)", "Fed. R. Evid. 801(d)(2)"]);
    expect(rules("Fed. R. Civ. P. 4.1")).toEqual(["Fed. R. Civ. P. 4.1"]);
    expect(ruleCitations("Fed. R. Civ. P. 12(b)(6)")[0]).toEqual({ corpus: "frcp", title: "rules", section: "12", subsections: ["b", "6"] });
  });

  it("reads no rule from a bare \"Rule 12\", a state's rules or a year after the rule", () => {
    expect(ruleCitations("Rule 12(b)(6) requires more.")).toEqual([]);
    expect(ruleCitations("Cal. R. Ct. 8.204")).toEqual([]);
    expect(ruleCitations("Fed. R. Civ. P. 56 (2010)")[0]!.subsections).toEqual([]);
    expect(ruleCitations("Fed. R. Civ. P. 60(b)(6)(2018)")[0]!.subsections).toEqual(["b", "6"]);
    expect(ruleCitations("Fed. R. Civ. P. 71A and the Federal Rules of Evidence 2011 restyling")).toEqual([]);
  });

  it("reads a rule in capitals and after the word Rule, and a run of levels as its first", () => {
    expect(ruleCitations("FED. R. CIV. P. 12(b)(6); FRCP Rule 12").map((c) => lawCitationText(c))).toEqual(["Fed. R. Civ. P. 12(b)(6)", "Fed. R. Civ. P. 12"]);
    expect(cfrCitations("29 C.F.R. § 825.220(a)(1)-(2) and 29 C.F.R. § 1604.11(a)-(c)").map((c) => lawCitationText(c))).toEqual(["29 C.F.R. § 825.220(a)(1)", "29 C.F.R. § 1604.11(a)"]);
    expect(cfrCitations("26 C.F.R. § 1.401(k)-1(a)(2)").map((c) => lawCitationText(c))).toEqual(["26 C.F.R. § 1.401(k)-1(a)(2)"]);
  });

  it("reads the citation a text opens with, and not one further on", () => {
    expect(lawCitationAtStart("Ga. Code Ann. § 51-1-2; see also Fed. R. Civ. P. 56(a)")).toBeUndefined();
    expect(lawCitationAtStart(" 28 U.S.C. § 1331; 42 U.S.C. § 1983")).toMatchObject({ title: "28", section: "1331" });
  });

  it("says where each rule is written, and orders rules among statutes", () => {
    const text = "Under 42 U.S.C. § 1983 and Fed. R. Civ. P. 12(b)(6).";
    const [found] = ruleCitationsFound(text);
    expect(text.slice(found!.start, found!.end)).toBe("Fed. R. Civ. P. 12(b)(6)");
    expect(lawCitations(text).map((c) => lawCitationText(c))).toEqual(["42 U.S.C. § 1983", "Fed. R. Civ. P. 12(b)(6)"]);
  });

  it("reads California's codes as the Bluebook, the state's own style and the full name write them", () => {
    const ca = (t: string) => stateCitationsFound(t).map((f) => lawCitationText(f.cite));
    expect(ca("Cal. Civ. Proc. Code § 425.16(b)(1); Cal. Code Civ. Proc. § 437c(c); CAL. LAB. CODE § 1102.5(b); Cal. Gov’t Code § 12940(a)")).toEqual([
      "Cal. Civ. Proc. Code § 425.16(b)(1)",
      "Cal. Civ. Proc. Code § 437c(c)",
      "Cal. Lab. Code § 1102.5(b)",
      "Cal. Gov't Code § 12940(a)",
    ]);
    expect(ca("(Code Civ. Proc., § 425.16, subd. (b)(1).) (Pen. Code, § 187, subd. (a).) Health & Saf. Code, § 11350.")).toEqual(["Cal. Civ. Proc. Code § 425.16(b)(1)", "Cal. Penal Code § 187(a)", "Cal. Health & Safety Code § 11350"]);
    expect(ca("California Penal Code section 187 and Cal. Bus. and Prof. Code § 17200")).toEqual(["Cal. Penal Code § 187", "Cal. Bus. & Prof. Code § 17200"]);
    expect(ca("Cal. Civ. Code § 1714(a) (2020)")).toEqual(["Cal. Civ. Code § 1714(a)"]);
    const [found] = stateCitationsFound("Under Cal. Civ. Code § 52.1(b), a person may sue.");
    expect(found!.cite).toEqual({ corpus: "ca", title: "civ", section: "52.1", subsections: ["b"] });
    expect(lawCitations("42 U.S.C. § 1983 and Cal. Civ. Code § 52.1(b)").map((c) => lawCitationText(c))).toEqual(["42 U.S.C. § 1983", "Cal. Civ. Code § 52.1(b)"]);
    expect(lawSectionUrl({ corpus: "ca", title: "ccp", section: "425.16" })).toBe("https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CCP&sectionNum=425.16");
  });

  it("reads no California section from another state's code or a code named without its state", () => {
    const california = (t: string) => stateCitationsFound(t).filter((f) => f.cite.corpus === "ca");
    expect(california("Tex. Gov. Code, § 311.005. Tex. Penal Code § 19.02. Fla. Stat. § 768.28. Family Code section 3011. Civil Code, § 51. Penal Code § 187.")).toEqual([]);
    expect(california("Tex. Bus. & Com. Code, § 17.46(b); Texas Ins. Code, § 541.060; Illinois Veh. Code, § 11-501; Nevada Code Civ. Proc., § 12; Cal. Com. Code § 2-314")).toEqual([]);
    expect(stateCitationsFound("Illinois Veh. Code, § 11-501; Nevada Code Civ. Proc., § 12; Ga. Code Ann. § 51-1-2")).toEqual([]);
  });

  it("reads two-letter sections, West's spacing, a cite after a signal and a spelled-out subdivision", () => {
    const ca = (t: string) => stateCitationsFound(t).map((f) => lawCitationText(f.cite));
    expect(ca("Cal. Penal Code § 1203.1ab; Cal.Civ.Code § 1542; Cal. Govt. Code § 12940(a)")).toEqual(["Cal. Penal Code § 1203.1ab", "Cal. Civ. Code § 1542", "Cal. Gov't Code § 12940(a)"]);
    expect(ca("It is settled. Cf. Pen. Code, § 187, subdivision (a). Evid. Code, § 1101, subd. (b).")).toEqual(["Cal. Penal Code § 187(a)", "Cal. Evid. Code § 1101(b)"]);
  });

  it("reads Texas's codes, always with the state, and the Code of Criminal Procedure's articles", () => {
    const tx = (t: string) => stateCitationsFound(t).map((f) => lawCitationText(f.cite));
    expect(tx("Tex. Civ. Prac. & Rem. Code § 16.003(a); TEX. PENAL CODE ANN. § 19.02(b)(1); Tex. Code Crim. Proc. Ann. art. 42A.001; Texas Family Code section 6.001; Tex. Gov’t Code § 311.005(2)")).toEqual([
      "Tex. Civ. Prac. & Rem. Code § 16.003(a)",
      "Tex. Penal Code § 19.02(b)(1)",
      "Tex. Code Crim. Proc. art. 42A.001",
      "Tex. Fam. Code § 6.001",
      "Tex. Gov't Code § 311.005(2)",
    ]);
    expect(stateCitationsFound("Tex. Tax Code § 11.13")[0]!.cite).toEqual({ corpus: "tx", title: "tx", section: "11.13", subsections: [] });
    expect(tx("Penal Code § 19.02. Tex. R. Civ. P. 166a. Tex. Const. art. I, § 8. Family Code section 6.001. Tex. Ins. Code art. 21.21.")).toEqual([]);
    expect(tx("Tex. Penal Code § 46.02(a-1); Tex. Fam. Code § 154.125(a-1)(2); Tex. Bus. & Comm. Code § 17.50(a)")).toEqual(["Tex. Penal Code § 46.02(a-1)", "Tex. Fam. Code § 154.125(a-1)(2)", "Tex. Bus. & Com. Code § 17.50(a)"]);
    expect(lawSectionUrl({ corpus: "tx", title: "cr", section: "42a.001" })).toBe("https://statutes.capitol.texas.gov/Docs/CR/htm/CR.42A.htm#42A.001");
  });

  it("reads the Florida Statutes as the Bluebook and the state's own courts write them", () => {
    const found = (t: string) => stateCitationsFound(t);
    const fl = (t: string) => found(t).map((f) => lawCitationText(f.cite));
    expect(
      fl("Fla. Stat. § 768.28(5); Fla. Stat. Ann. § 95.11(3)(a) (West 2026); § 768.79(1), Fla. Stat. (2026); section 90.803(6), Florida Statutes; s. 57.105(1)(a), F.S.; Florida Statutes section 627.736; F.S. 316.193; see § 95.11(4)(a)1., Fla. Stat."),
    ).toEqual(["Fla. Stat. § 768.28(5)", "Fla. Stat. § 95.11(3)(a)", "Fla. Stat. § 768.79(1)", "Fla. Stat. § 90.803(6)", "Fla. Stat. § 57.105(1)(a)", "Fla. Stat. § 627.736", "Fla. Stat. § 316.193", "Fla. Stat. § 95.11(4)(a)1."]);
    // A list before the name: the first is the one read, and the citation ends at the name.
    const list = found("Under ss. 768.16-768.26, Fla. Stat., the estate sues; sections 768.13 and 768.28, Florida Statutes, do not apply.");
    expect(list.map((f) => [f.cite.section, f.cite.range])).toEqual([["768.16", true], ["768.13", true]]);
    expect(found("Fla. Stat. § 768.28(9)(a)")[0]!.cite).toEqual({ corpus: "fl", title: "fs", section: "768.28", subsections: ["9", "a"] });
    expect(lawSectionUrl({ corpus: "fl", title: "fs", section: "768.28" })).toBe("https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0700-0799/0768/Sections/0768.28.html");
    expect(lawSectionUrl({ corpus: "fl", title: "fs", section: "1001.42" })).toContain("URL=1000-1099/1001/Sections/1001.42.html");
    // Capitals, a list of levels before the name, and another body's section before Florida's.
    expect(fl("FLA. STAT. § 768.28(5) (2026); FLORIDA STATUTES § 90.803; § 768.28(6)(a), (7), Fla. Stat.; section 768.79(6) and (7), Florida Statutes")).toEqual(["Fla. Stat. § 768.28(5)", "Fla. Stat. § 90.803", "Fla. Stat. § 768.28(6)(a)", "Fla. Stat. § 768.79(6)"]);
    expect(lawCitations("29 C.F.R. § 1604.11 and § 760.10(1)(a), Fla. Stat.; Cal. Civ. Code § 1714.1 and § 768.81, Fla. Stat.").map((c) => lawCitationText(c))).toEqual(["29 C.F.R. § 1604.11", "Fla. Stat. § 760.10(1)(a)", "Cal. Civ. Code § 1714.1", "Fla. Stat. § 768.81"]);
    // A chapter, a year, another body's initials and a bare section are no citation to a section.
    expect(fl("Chapter 768, Florida Statutes. Fla. Stat. ch. 95. The 2026 Florida Statutes 2026. U.F.S. 1.2 applies. Section 768.28 bars it. Fla. R. Civ. P. 1.510. Fla. Stat. § 768.281234567x")).toEqual([]);
  });

  it("reads New York's laws as the Bluebook, the state's own courts and lawyers' initials write them", () => {
    const ny = (t: string) => stateCitationsFound(t).map((f) => lawCitationText(f.cite));
    expect(ny("N.Y. Penal Law § 125.25(1)(a) (McKinney 2020); N.Y. C.P.L.R. 3212(b); N.Y. Gen. Bus. Law § 349(h); N.Y. Fam. Ct. Act § 1012(f)(i); N.Y. U.C.C. Law § 2-314; New York Labor Law § 240(1); NY Gen. Oblig. Law § 5-701(a)(1); N.Y. PUB. HEALTH LAW § 2805-d")).toEqual([
      "N.Y. Penal Law § 125.25(1)(a)",
      "N.Y. C.P.L.R. 3212(b)",
      "N.Y. Gen. Bus. Law § 349(h)",
      "N.Y. Fam. Ct. Act § 1012(f)(i)",
      "N.Y. U.C.C. Law § 2-314",
      "N.Y. Lab. Law § 240(1)",
      "N.Y. Gen. Oblig. Law § 5-701(a)(1)",
      "N.Y. Pub. Health Law § 2805-d",
    ]);
    // The state's courts name no state, space the levels or bracket them, and write initials without a mark.
    expect(ny("Penal Law § 125.25 (1) (a). Labor Law § 240 (1) and Labor Law § 241 (6). CPLR 3211 (a) (7); CPLR § 213(2); CPL 440.10 [1] [h]; General Business Law § 349; Executive Law § 296, subd. 1 (a); EPTL 5-1.1-A; RPAPL 1501; Family Ct. Act § 1046.")).toEqual([
      "N.Y. Penal Law § 125.25(1)(a)",
      "N.Y. Lab. Law § 240(1)",
      "N.Y. Lab. Law § 241(6)",
      "N.Y. C.P.L.R. 3211(a)(7)",
      "N.Y. C.P.L.R. 213(2)",
      "N.Y. Crim. Proc. Law § 440.10(1)(h)",
      "N.Y. Gen. Bus. Law § 349",
      "N.Y. Exec. Law § 296(1)(a)",
      "N.Y. Est. Powers & Trusts Law § 5-1.1-a",
      "N.Y. Real Prop. Acts. Law § 1501",
      "N.Y. Fam. Ct. Act § 1046",
    ]);
    expect(stateCitationsFound("N.Y. Real Prop. Tax Law § 420-a")[0]!.cite).toEqual({ corpus: "ny", title: "rpt", section: "420-a", subsections: [] });
    expect(stateCitationsFound("Labor Law §§ 240-241")[0]!.cite).toEqual({ corpus: "ny", title: "lab", section: "240-241", subsections: [], range: true });
    const found = stateCitationsFound("See Labor Law § 240 (1) here.")[0]!;
    expect("See Labor Law § 240 (1) here.".slice(found.start, found.end)).toBe("Labor Law § 240 (1)");
    expect(lawSectionUrl({ corpus: "ny", title: "pbh", section: "2805-d" })).toBe("https://www.nysenate.gov/legislation/laws/PBH/2805-D");
  });

  it("reads no New York law from another state's, a law named without a section mark, or a word in parentheses", () => {
    const ny = (t: string) => stateCitationsFound(t).map((f) => lawCitationText(f.cite));
    expect(ny("Md. Code Ann., Elec. Law § 1-101. Texas Penal Law § 5. U.C.C. § 2-314. New York Tax Law 2024 changes. CPLR article 78. State Law § 5. MDL 2741. FCA § 3729.")).toEqual([]);
    expect(ny("Labor Law § 190 (NYLL) and Penal Law § 10.00 (West)")).toEqual(["N.Y. Lab. Law § 190", "N.Y. Penal Law § 10.00"]);
    expect(lawCitations("42 U.S.C. § 1983 and Civil Rights Law § 79-n(2)").map((c) => c.corpus)).toEqual(["usc", "ny"]);
    // Prose that only looks like a citation, and a sentence or a line that ends at the law's name.
    expect(ny("Under New York state law, section 8 of the lease. New York labor law, section 3 of the agreement. Served under the CPLR. 30 days later. See the CPLR\n12. Plaintiff. ECL 2020 amendments and MHL 2024 rules. Labor Law 240 workers.")).toEqual([]);
    // "or" before a citation is not Oregon; a letter ends a number; a law's name takes a pointed number or a level without a mark.
    expect(ny("Labor Law § 200 or Labor Law § 241 (6). CPLR 3211 or CPLR 3212. GOL § 5-1501B (1). NYLL § 195(3). Penal Law 120.05 and Labor Law 240(1). CPLR 2004; SCPA 2110.")).toEqual([
      "N.Y. Lab. Law § 200",
      "N.Y. Lab. Law § 241(6)",
      "N.Y. C.P.L.R. 3211",
      "N.Y. C.P.L.R. 3212",
      "N.Y. Gen. Oblig. Law § 5-1501b(1)",
      "N.Y. Lab. Law § 195(3)",
      "N.Y. Penal Law § 120.05",
      "N.Y. Lab. Law § 240(1)",
      "N.Y. C.P.L.R. 2004",
      "N.Y. Surr. Ct. Proc. Act § 2110",
    ]);
  });

  it("gives the publisher's page for a section", () => {
    expect(lawSectionUrl({ title: "42", section: "1983" })).toBe("https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title42-section1983&num=0&edition=prelim");
  });
});
