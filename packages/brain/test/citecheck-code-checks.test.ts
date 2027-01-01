import type { CheckResult } from "@spector/core";
import { QUOTE_BREAK, type OpinionText } from "@spector/sources";
import { describe, expect, it } from "vitest";
import {
  existenceCheck as existenceCheckRaw,
  metadataCheck as metadataCheckRaw,
  normalizeCaseName,
  pageBounds,
  parsePin,
  pinCiteCheck as pinCiteCheckRaw,
  pinCiteUnavailable,
  quoteCheck as quoteCheckRaw,
} from "../src/citecheck/checks";
import type { LookupOutcome, ResolvedCase } from "../src/citecheck/lookup";
import type { FoundCitation, QuoteMatchResult, VerifyClient } from "../src/citecheck/types";
import { VerifyRejectedError, VerifyUnavailableError } from "../src/citecheck/verify-client";

/** Every result the tests produce, scanned at the end so no copy ever names a model provider. */
const produced: CheckResult[] = [];
const seen = (r: CheckResult): CheckResult => {
  produced.push(r);
  return r;
};
const existenceCheck: typeof existenceCheckRaw = (...a) => seen(existenceCheckRaw(...a));
const metadataCheck: typeof metadataCheckRaw = (...a) => seen(metadataCheckRaw(...a));
const pinCiteCheck: typeof pinCiteCheckRaw = (...a) => seen(pinCiteCheckRaw(...a));
const quoteCheck: typeof quoteCheckRaw = async (...a) => {
  const out = await quoteCheckRaw(...a);
  seen(out.result);
  return out;
};

const BROWN: ResolvedCase = {
  sourceId: "cl:84657",
  label: "CourtListener",
  name: "Brown v. Board of Education of Topeka",
  courtId: "scotus",
  courtName: "Supreme Court of the United States",
  federal: true,
  decisionDate: "1954-05-17",
  year: "1954",
  firstPage: 483,
  lastPage: 496,
  cap: null,
  clusterId: 84657,
  citations: ["347 U.S. 483", "74 S. Ct. 686"],
};

function cite(overrides: Partial<FoundCitation> = {}): FoundCitation {
  return {
    id: "c0",
    rawText: "347 U.S. 483, 494",
    fullText: "Brown v. Board of Education, 347 U.S. 483, 494 (1954)",
    span: { start: 0, end: 10 },
    fullSpan: { start: 0, end: 50 },
    authorityKind: "case",
    resolvesTo: null,
    volume: "347",
    reporter: "U.S.",
    page: "483",
    caseName: "Brown v. Board of Education",
    year: "1954",
    court: "scotus",
    proposition: null,
    quotedText: null,
    ...overrides,
  };
}

describe("existenceCheck", () => {
  it("passes a found case and names the source by its label", () => {
    const r = existenceCheck({ kind: "found", case: BROWN, via: "courtlistener" });
    expect(r).toMatchObject({
      kind: "existence",
      outcome: "pass",
      performedBy: "code",
      reason: "Found in CourtListener",
    });
    const cap = existenceCheck({
      kind: "found",
      case: { ...BROWN, label: "Caselaw Access Project" },
      via: "cap",
    });
    expect(cap.reason).toBe("Found in Caselaw Access Project");
  });

  it("fails an absent case with the spec's exact copy when both sources were asked", () => {
    const o: LookupOutcome = {
      kind: "absent",
      asked: ["CourtListener", "the Caselaw Access Project"],
      unpublishedHint: false,
    };
    const r = existenceCheck(o);
    expect(r).toEqual({
      kind: "existence",
      outcome: "fail",
      performedBy: "code",
      reason: "Could not find this case in CourtListener or the Caselaw Access Project",
    });
  });

  it("names only CourtListener when only CourtListener was asked", () => {
    const r = existenceCheck({ kind: "absent", asked: ["CourtListener"], unpublishedHint: false });
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe("Could not find this case in CourtListener");
    expect(r.reason).not.toMatch(/Caselaw/);
  });

  it("names only CAP when only CAP was asked, and no source when none was", () => {
    expect(
      existenceCheck({
        kind: "absent",
        asked: ["the Caselaw Access Project"],
        unpublishedHint: false,
      }).reason,
    ).toBe("Could not find this case in the Caselaw Access Project");
    expect(existenceCheck({ kind: "absent", asked: [], unpublishedHint: false }).reason).toBe(
      "Could not find this case",
    );
  });

  it("uses the unpublished copy, and names no source, when the hint is set", () => {
    const r = existenceCheck({
      kind: "absent",
      asked: ["CourtListener", "the Caselaw Access Project"],
      unpublishedHint: true,
    });
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe(
      "Could not find this case. If it is an unpublished decision, confirm it in Westlaw or Lexis.",
    );
  });

  it("existence: unavailable source -> uncertain with the lookup's reason", () => {
    const r = existenceCheck({ kind: "uncertain", reason: "CourtListener is rate limited" });
    expect(r).toMatchObject({
      kind: "existence",
      outcome: "uncertain",
      performedBy: "code",
      reason: "CourtListener is rate limited",
    });
  });
});

describe("normalizeCaseName", () => {
  it("expands abbreviations and drops filler and et al.", () => {
    expect(normalizeCaseName("Bd. of Educ.")).toEqual(["board", "education"]);
    expect(normalizeCaseName("Board of Education")).toEqual(["board", "education"]);
    expect(normalizeCaseName("Brown et al.")).toEqual(["brown"]);
    expect(normalizeCaseName("Acme Co., Inc.")).toEqual(["acme", "company", "incorporated"]);
    expect(normalizeCaseName("Pennsylvania R.R.")).toEqual(["pennsylvania", "railroad"]);
  });
});

describe("metadataCheck", () => {
  it("passes when name, year and court match", () => {
    expect(metadataCheck(cite(), BROWN)).toEqual({
      kind: "metadata",
      outcome: "pass",
      performedBy: "code",
      reason: "The case name, year and court match the source",
    });
  });

  it("fails on (1955) for Brown and says the source says 1954", () => {
    expect(metadataCheck(cite({ year: "1955" }), BROWN)).toEqual({
      kind: "metadata",
      outcome: "fail",
      performedBy: "code",
      reason: "The brief gives the year as 1955. The source says 1954",
    });
  });

  it("fails on the wrong court and says what the source says", () => {
    expect(metadataCheck(cite({ court: "ca9" }), BROWN)).toEqual({
      kind: "metadata",
      outcome: "fail",
      performedBy: "code",
      reason:
        "The brief gives the court as Court of Appeals for the Ninth Circuit. The source says Supreme Court of the United States",
    });
  });

  it("R20: fails when the source names a different case", () => {
    const r = metadataCheck(cite(), { ...BROWN, name: "Smith v. Jones" });
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe("The source names this case Smith v. Jones");
  });

  it("R21a: fails a different case that shares the first party", () => {
    const r = metadataCheck(cite({ caseName: "United States v. Jones" }), {
      ...BROWN,
      name: "United States v. Smith",
    });
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe("The source names this case United States v. Smith");
  });

  it("joins several problems", () => {
    const r = metadataCheck(cite({ year: "1955", court: "ca9" }), BROWN);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe(
      "The brief gives the year as 1955. The source says 1954. The brief gives the court as Court of Appeals for the Ninth Circuit. The source says Supreme Court of the United States",
    );
  });

  const PASS_ALL = {
    kind: "metadata",
    outcome: "pass",
    performedBy: "code",
    reason: "The case name, year and court match the source",
  };
  const nameFail = (name: string) => ({
    kind: "metadata",
    outcome: "fail",
    performedBy: "code",
    reason: `The source names this case ${name}`,
  });
  const withName = (briefName: string, sourceName: string) =>
    metadataCheck(cite({ caseName: briefName }), { ...BROWN, name: sourceName });

  it("matches abbreviated names and ignores the second party's tail and et al.", () => {
    expect(withName("Brown v. Bd. of Educ.", BROWN.name)).toEqual(PASS_ALL);
    expect(
      withName(
        "Brown v. Board",
        "Oliver Brown et al. v. Board of Education of Topeka, Shawnee County, Kansas, et al.",
      ),
    ).toEqual(PASS_ALL);
  });

  it("matches parties in either order (names flip on appeal)", () => {
    expect(withName("Bd. of Educ. v. Brown", BROWN.name)).toEqual(PASS_ALL);
  });

  it("matches an agency acronym only to the initials of the whole party", () => {
    const nlrb = "National Labor Relations Board v. Jones & Laughlin Steel Corporation";
    expect(withName("NLRB v. Jones & Laughlin Steel Corp.", nlrb)).toEqual(PASS_ALL);
    // And the other way round.
    expect(
      withName("National Labor Relations Board v. Jones & Laughlin Steel Corp.", "NLRB v. Jones & Laughlin Steel Corp."),
    ).toEqual(PASS_ALL);
    expect(withName("EEOC v. Smith", "Equal Employment Opportunity Commission v. Smith")).toEqual(PASS_ALL);
    expect(withName("SEC v. Smith", "Securities and Exchange Commission v. Smith")).toEqual(PASS_ALL);
    // The wrong initials fail, and an acronym is not matched against part of a name.
    expect(withName("FCC v. Jones & Laughlin Steel Corp.", nlrb)).toEqual(nameFail(nlrb));
    expect(withName("SEC v. Smith", "Securities and Exchange Commission Staff v. Smith")).toEqual(
      nameFail("Securities and Exchange Commission Staff v. Smith"),
    );
  });

  it("R25: U.S. means United States and nothing else", () => {
    expect(withName("U.S. v. Smith", "United States v. Smith")).toEqual(PASS_ALL);
    expect(withName("U.S. v. Jones", "Universal Services v. Jones")).toEqual(
      nameFail("Universal Services v. Jones"),
    );
    expect(withName("US v. Jones", "Universal Services v. Jones")).toEqual(
      nameFail("Universal Services v. Jones"),
    );
  });

  it("matches Bluebook abbreviations and diacritics", () => {
    expect(withName("Comm'r v. Glenshaw Glass Co.", "Commissioner v. Glenshaw Glass Co.")).toEqual(PASS_ALL);
    expect(withName("Pena v. Smith", "Peña v. Smith")).toEqual(PASS_ALL);
    expect(normalizeCaseName("Dep't of Transp.")).toEqual(["department", "transportation"]);
  });

  it("matches plurals of known nouns and abbreviation expansions only", () => {
    const hhs = "Department of Health and Human Services v. Smith";
    expect(withName("Dep't of Health & Human Servs. v. Smith", hhs)).toEqual(PASS_ALL);
    expect(withName("Dep't of Health & Human Serv. v. Smith", hhs)).toEqual(PASS_ALL);
    expect(withName("Dep't of Health & Human Resources v. Smith", hhs)).toEqual(nameFail(hhs));
    expect(withName("Acme Industry v. Smith", "Acme Industries v. Smith")).toEqual(PASS_ALL);
  });

  it("R24a: does not fold plurals of other words", () => {
    expect(withName("State v. Jones", "United States v. Jones")).toEqual(
      nameFail("United States v. Jones"),
    );
    expect(withName("Williams v. Smith", "William v. Smith")).toEqual(nameFail("William v. Smith"));
    expect(withName("Roberts v. Smith", "Robert v. Smith")).toEqual(nameFail("Robert v. Smith"));
  });

  it("R26: a party made only of generic words is not compared", () => {
    expect(withName("Co. v. Smith", "Acme Co. v. Jones")).toEqual(nameFail("Acme Co. v. Jones"));
    // Nothing comparable in the name: it is left out, and the year and court still pass.
    expect(withName("Inc. v. Corp.", "Acme Co. v. Jones")).toEqual({
      kind: "metadata",
      outcome: "pass",
      performedBy: "code",
      reason: "The year and court match the source",
    });
    expect(withName("Acme Co. v. Smith", "Acme Co. v. Smith")).toEqual(PASS_ALL);
  });

  it("fix 8: an all-caps acronym beats the abbreviation map (INS v. Chadha)", () => {
    const chadha = "Immigration and Naturalization Service v. Chadha";
    expect(withName("INS v. Chadha", chadha)).toEqual(PASS_ALL);
    expect(withName("INS v. Chadha", "Immigration & Naturalization Service v. Chadha")).toEqual(PASS_ALL);
    // The other way round, and the abbreviation's own meaning still works for mixed case.
    expect(withName(chadha, "INS v. Chadha")).toEqual(PASS_ALL);
    expect(withName("Ins. Co. of North America v. Smith", "Insurance Co. of North America v. Smith")).toEqual(
      PASS_ALL,
    );
    // Wrong initials, a different party and part of a name still fail.
    expect(withName("INS v. Chadha", "Smith v. Chadha")).toEqual(nameFail("Smith v. Chadha"));
    expect(withName("INS v. Chadha", "Immigration Services v. Chadha")).toEqual(
      nameFail("Immigration Services v. Chadha"),
    );
    expect(withName("INS v. Chadha", "Immigration and Naturalization Service Staff v. Chadha")).toEqual(
      nameFail("Immigration and Naturalization Service Staff v. Chadha"),
    );
  });

  it("fix 8: Res. and Def. expand, and generic words do not count in an acronym's initials", () => {
    const nrdc = "Natural Resources Defense Council, Inc. v. Smith";
    expect(withName("Natural Res. Def. Council v. Smith", nrdc)).toEqual(PASS_ALL);
    expect(withName("Natural Res. Def. Council, Inc. v. Smith", nrdc)).toEqual(PASS_ALL);
    expect(withName("NRDC v. Smith", nrdc)).toEqual(PASS_ALL);
    expect(withName(nrdc, "NRDC v. Smith")).toEqual(PASS_ALL);
    expect(withName("IBM v. Smith", "International Business Machines Corp. v. Smith")).toEqual(PASS_ALL);
    // Negative: a word the source lacks, the wrong initials, and part of a name.
    expect(withName("Natural Res. Def. Council v. Smith", "Natural Resources Council, Inc. v. Smith")).toEqual(
      nameFail("Natural Resources Council, Inc. v. Smith"),
    );
    expect(withName("NRDC v. Smith", "Natural Resources Council, Inc. v. Smith")).toEqual(
      nameFail("Natural Resources Council, Inc. v. Smith"),
    );
    expect(withName("NRDC v. Smith", "Natural Resources Defense Council Foundation v. Smith")).toEqual(
      nameFail("Natural Resources Defense Council Foundation v. Smith"),
    );
    // Generic words alone still make a party not comparable (R26).
    expect(withName("Inc. v. Smith", "Acme Inc. v. Jones")).toEqual(nameFail("Acme Inc. v. Jones"));
  });

  it("fix 8: AT&T is one acronym, and a leading Mr. is not part of the name", () => {
    expect(withName("AT&T Corp. v. Iowa Utilities Board", "AT&T Corp. v. Iowa Utilities Board")).toEqual(
      PASS_ALL,
    );
    expect(
      withName("AT&T v. Smith", "American Telephone & Telegraph Co. v. Smith"),
    ).toEqual(PASS_ALL);
    expect(
      withName("American Telephone & Telegraph Co. v. Smith", "AT&T Corp. v. Smith"),
    ).toEqual(PASS_ALL);
    expect(withName("AT&T v. Smith", "Atlantic Telegraph Co. v. Smith")).toEqual(
      nameFail("Atlantic Telegraph Co. v. Smith"),
    );
    expect(withName("AT&T v. Smith", "Smith v. Jones")).toEqual(nameFail("Smith v. Jones"));

    expect(withName("Mr. Smith v. Jones", "Smith v. Jones")).toEqual(PASS_ALL);
    expect(withName("Smith v. Jones", "Mr. Smith v. Jones")).toEqual(PASS_ALL);
    expect(withName("Mr. Jones v. Smith", "Smith v. Brown")).toEqual(nameFail("Smith v. Brown"));
    // Source-anchored (R43): words before the plaintiff's own are not compared, so "Dr. Smith" is read as the
    // suffix "Smith", exactly as "Petitioner in Roe" is read as "Roe". The words that name the party still must.
    expect(withName("Dr. Smith v. Jones", "Smith v. Jones")).toEqual(PASS_ALL);
    expect(withName("Dr. Smith v. Jones", "Jones v. Brown")).toEqual(nameFail("Jones v. Brown"));
  });

  it("R23: compares courts only by known court id", () => {
    // Prose court, not an id: not compared even though it differs from the source's court.
    const prose = metadataCheck(cite({ court: "Supreme Court" }), {
      ...BROWN,
      courtId: "ohio",
      courtName: "Supreme Court of Ohio",
    });
    expect(prose).toEqual({
      kind: "metadata",
      outcome: "pass",
      performedBy: "code",
      reason: "The case name and year match the source",
    });
    // Exact normalized equality is a match.
    expect(
      metadataCheck(cite({ court: "Supreme Court of the United States" }), BROWN).reason,
    ).toBe("The case name, year and court match the source");
    // An id the sources package does not know is not compared.
    expect(
      metadataCheck(cite({ court: "nosuchcourt" }), BROWN).reason,
    ).toBe("The case name and year match the source");
    // A known id against a source that names no court at all is not compared.
    expect(
      metadataCheck(cite({ court: "ca9" }), { ...BROWN, courtId: "", courtName: "" }).outcome,
    ).toBe("pass");
  });

  describe("R43: the name check is anchored to the source", () => {
    it("fails when no suffix of the plaintiff both matches and holds the source party's first distinctive word", () => {
      const other = "Other Industries v. Board of Education";
      expect(withName("Pickering Industries v. Board of Education", other)).toEqual(nameFail(other));
      const over = "Over Armour, Inc. v. Battle Fashion, Inc.";
      expect(withName("Under Armour, Inc. v. Battle Fashion, Inc.", over)).toEqual(nameFail(over));
      expect(withName("Roe v. Wade", "Doe v. Wade")).toEqual(nameFail("Doe v. Wade"));
      // A common word alone, a generic word alone and a defendant alone are not the plaintiff.
      expect(withName("Industries v. Board of Education", other)).toEqual(nameFail(other));
      expect(withName("Smith v. Board of Education", "Jones v. Board of Education")).toEqual(
        nameFail("Jones v. Board of Education"),
      );
    });

    it("passes the abbreviated, shortened and personal-name forms", () => {
      expect(withName("Yonkers v. Downey", "City of Yonkers v. Downey")).toEqual(PASS_ALL);
      expect(withName("Ohio v. Smith", "State of Ohio v. Smith")).toEqual(PASS_ALL);
      expect(withName("State v. Smith", "State of Ohio v. Smith")).toEqual(PASS_ALL);
      expect(withName("Brown v. Bd. of Educ.", "Brown v. Board of Education of Topeka")).toEqual(PASS_ALL);
      expect(withName("Smith v. Jones", "John Smith v. Mary Jones")).toEqual(PASS_ALL);
      expect(withName("NLRB v. Jones & Laughlin Steel Corp.", "National Labor Relations Board v. Jones & Laughlin Steel Corporation")).toEqual(PASS_ALL);
      expect(withName("INS v. Chadha", "Immigration and Naturalization Service v. Chadha")).toEqual(PASS_ALL);
      expect(withName("People v. Smith", "People of the State of New York v. Smith")).toEqual(PASS_ALL);
      expect(withName("Gault", "In re Gault")).toEqual(PASS_ALL);
      expect(withName("Rosenblum", "In re the Estate of Rosenblum")).toEqual(PASS_ALL);
    });

    it("a state named in full is held to the state of the court, when the source says only State", () => {
      const from = (courtId: string, courtName: string, federal: boolean | null, brief = "State of New York v. Smith") =>
        metadataCheck(cite({ caseName: brief, year: undefined, court: undefined }), { ...BROWN, name: "State v. Smith", courtId, courtName, federal });
      const other = { outcome: "fail", reason: "The source's State v. Smith is from another state's court" };
      // CourtListener gives the court's id, the Caselaw Access Project its name.
      expect(from("ohioctapp", "ohioctapp", false)).toMatchObject(other);
      expect(from("", "Ohio Supreme Court", false)).toMatchObject(other);
      expect(from("ny", "ny", false)).toMatchObject({ outcome: "pass" });
      expect(from("", "New York Court of Appeals", false)).toMatchObject({ outcome: "pass" });
      // A federal court, or one we don't know, can't say whose case it is.
      expect(from("scotus", "Supreme Court of the United States", true)).toMatchObject({ outcome: "pass" });
      expect(from("", "", null)).toMatchObject({ outcome: "pass" });
      expect(from("ohioctapp", "ohioctapp", false, "State v. Smith")).toMatchObject({ outcome: "pass" });
    });

    it("a personal name's surname is an anchor, but an entity's last word is not", () => {
      expect(withName("Smith v. Jones", "Will Smith v. Jones")).toEqual(PASS_ALL);
      // "Armour, Inc." is two words and a generic one: an entity, so its first word is the anchor.
      expect(withName("Armour, Inc. v. Smith", "Over Armour, Inc. v. Smith")).toEqual(nameFail("Over Armour, Inc. v. Smith"));
    });

    const before = (text: string, source: string, extractor?: string) =>
      metadataCheck(cite({ nameContext: text, ...(extractor ? { extractorName: extractor } : {}), caseName: undefined, year: undefined, court: undefined }), { ...BROWN, name: source });

    it("reads the plaintiff as the suffix that matches, whatever stands before it", () => {
      expect(before("Petitioner in Roe v. Wade, ", "Roe v. Wade").outcome).toBe("pass");
      expect(before("The rule is clear. Cited in Roe v. Wade, ", "Roe v. Wade").outcome).toBe("pass");
      expect(before("The rule is clear. Cited in Roe v. Wade, ", "Doe v. Wade").outcome).toBe("fail");
      expect(before("The rule is clear. Cited in Roe v. Wade, ", "Roe v. Bolton").outcome).toBe("fail");
    });

    it("cuts the defendant at a clause break, and at the sentence start", () => {
      expect(before("Brown v. Board of Education, the court held that ", "Brown v. Board of Education of Topeka").outcome).toBe("pass");
      expect(before("In Roe v. Wade, the court held that X applies. ", "Doe v. Bolton").outcome).toBe("uncertain");
      expect(before("By the Naturalization Act. United States v. Schwimmer, ", "United States v. Schwimmer").outcome).toBe("pass");
      // The earlier sentence's case is not this citation's.
      expect(before("In Roe v. Wade, the court held it. Doe v. Bolton, ", "Doe v. Bolton").outcome).toBe("pass");
    });

    it("In re and Ex parte: a v. name earlier in the sentence is not theirs; the extractor's name stands", () => {
      expect(before("The court in Smith v. Jones also relied on In re Gault, ", "In re Gault", "Gault").outcome).toBe("pass");
      expect(before("The court in Smith v. Jones also relied on In re Gault, ", "In re Other", "Gault").outcome).toBe("fail");
    });

    it("a name the extractor cut short is read written out from the words before the citation", () => {
      const ethics = "In re Advisory Committee on Professional Ethics Opinion 705";
      expect(before("The rule is clear. In re Advisory Committee on Professional Ethics Opinion 705, ", ethics, "Professional Ethics Opinion 705").outcome).toBe("pass");
      // Written out wrongly, or not at all, it is not rescued.
      expect(before("The rule is clear. Professional Ethics Opinion 705, ", ethics, "Professional Ethics Opinion 705").outcome).toBe("fail");
      expect(before("The rule is clear. In re Other Committee on Professional Ethics Opinion 705, ", ethics, "Professional Ethics Opinion 705").outcome).toBe("fail");
    });

    it("a citation with no name before it has no name to compare", () => {
      expect(before("", "Roe v. Wade").outcome).toBe("uncertain");
    });
  });

  describe("fix 1: the cited first page must be the case's first page", () => {
    // CourtListener resolves 309 U.S. 333 to Helvering v. Clifford, which starts at 331.
    const CLIFFORD: ResolvedCase = {
      ...BROWN,
      name: "Helvering v. Clifford",
      year: "1940",
      firstPage: 331,
      lastPage: 340,
    };
    const clifford = (over: Partial<FoundCitation> = {}) =>
      cite({
        caseName: "Helvering v. Clifford",
        year: "1940",
        court: undefined,
        volume: "309",
        page: "333",
        ...over,
      });

    it("fails a page inside the case's range, with the real numbers", () => {
      expect(metadataCheck(clifford(), CLIFFORD)).toEqual({
        kind: "metadata",
        outcome: "fail",
        performedBy: "code",
        reason: "This case starts on page 331, not 333",
      });
    });

    it("joins with the other problems", () => {
      const r = metadataCheck(clifford({ year: "1941" }), CLIFFORD);
      expect(r.reason).toBe(
        "The brief gives the year as 1941. The source says 1940. This case starts on page 331, not 333",
      );
    });

    it("passes the case's own first page", () => {
      expect(metadataCheck(clifford({ page: "331" }), CLIFFORD).outcome).toBe("pass");
    });

    it("is not triggered when the first page is unknown, or the cited page is outside the range", () => {
      expect(metadataCheck(clifford(), { ...CLIFFORD, firstPage: null, lastPage: null }).outcome).toBe("pass");
      expect(metadataCheck(clifford(), { ...CLIFFORD, lastPage: null }).outcome).toBe("pass");
      expect(metadataCheck(clifford({ page: "341" }), CLIFFORD).outcome).toBe("pass");
      expect(metadataCheck(clifford({ page: "330" }), CLIFFORD).outcome).toBe("pass");
      expect(metadataCheck(clifford({ page: undefined }), CLIFFORD).outcome).toBe("pass");
      expect(metadataCheck(clifford({ page: "abc" }), CLIFFORD).outcome).toBe("pass");
    });

    it("leaves a pin cite alone: it is a different field", () => {
      expect(metadataCheck(clifford({ page: "331", pinCite: "333" }), CLIFFORD).outcome).toBe("pass");
    });
  });

  describe("fix 7: a swapped court is caught when the Caselaw Access Project supplies the case", () => {
    // CAP names the court in words and gives no CourtListener id.
    const cap = (courtName: string, over: Partial<ResolvedCase> = {}): ResolvedCase => ({
      ...BROWN,
      sourceId: "cap:1",
      label: "Caselaw Access Project",
      courtId: "",
      courtName,
      federal: true,
      year: "1990",
      ...over,
    });
    const NINTH = "United States Court of Appeals for the Ninth Circuit";
    const SDNY = "United States District Court for the Southern District of New York";
    const brief = (court: string) => cite({ court, year: "1990", caseName: undefined });

    it("fails a different circuit and says what the source says", () => {
      expect(metadataCheck(brief("ca4"), cap(NINTH))).toEqual({
        kind: "metadata",
        outcome: "fail",
        performedBy: "code",
        reason: `The brief gives the court as Court of Appeals for the Fourth Circuit. The source says ${NINTH}`,
      });
      expect(metadataCheck(brief("ca9"), cap(NINTH))).toMatchObject({ outcome: "pass" });
      expect(metadataCheck(brief("ca9"), cap(NINTH)).reason).toBe("The year and court match the source");
    });

    it("fails a circuit court against a district court, and the Supreme Court against either", () => {
      expect(metadataCheck(brief("ca2"), cap(SDNY)).outcome).toBe("fail");
      expect(metadataCheck(brief("nysd"), cap(NINTH)).outcome).toBe("fail");
      expect(metadataCheck(brief("scotus"), cap(NINTH)).outcome).toBe("fail");
      expect(metadataCheck(brief("ca9"), cap("Supreme Court of the United States")).outcome).toBe("fail");
      expect(metadataCheck(brief("scotus"), cap("Supreme Court of the United States")).outcome).toBe("pass");
    });

    it("compares districts by their direction and place", () => {
      expect(metadataCheck(brief("nysd"), cap(SDNY)).reason).toBe("The year and court match the source");
      expect(metadataCheck(brief("nyed"), cap(SDNY)).outcome).toBe("fail");
      expect(metadataCheck(brief("nynd"), cap(SDNY)).outcome).toBe("fail");
      expect(metadataCheck(brief("txsd"), cap(SDNY)).outcome).toBe("fail");
      expect(
        metadataCheck(brief("mad"), cap("United States District Court for the District of Massachusetts"))
          .reason,
      ).toBe("The year and court match the source");
      expect(
        metadataCheck(brief("dcd"), cap("United States District Court for the District of Columbia")).reason,
      ).toBe("The year and court match the source");
    });

    it("Q3: a leading 'the' is not part of a district's place", () => {
      expect(
        metadataCheck(brief("vid"), cap("United States District Court for the District of the Virgin Islands")).reason,
      ).toBe("The year and court match the source");
      expect(
        metadataCheck(brief("vid"), cap("United States District Court for the District of Puerto Rico")).outcome,
      ).toBe("fail");
    });

    it("knows the D.C. and Federal Circuits by name", () => {
      expect(
        metadataCheck(brief("cadc"), cap("United States Court of Appeals for the District of Columbia Circuit"))
          .reason,
      ).toBe("The year and court match the source");
      expect(
        metadataCheck(brief("cafc"), cap("United States Court of Appeals for the Federal Circuit")).reason,
      ).toBe("The year and court match the source");
      expect(
        metadataCheck(brief("cadc"), cap("United States Court of Appeals for the Federal Circuit")).outcome,
      ).toBe("fail");
    });

    it("fails a federal court cited for a case from a state's courts", () => {
      const state = cap("Supreme Court of California", { federal: false });
      expect(metadataCheck(brief("ca9"), state)).toMatchObject({
        outcome: "fail",
        reason: "The brief gives the court as Court of Appeals for the Ninth Circuit. The source says Supreme Court of California",
      });
    });

    it("never fails an unknown court: a court CAP names in words we cannot read is not compared", () => {
      expect(metadataCheck(brief("ca9"), cap("Court of Customs and Patent Appeals")).outcome).toBe("pass");
      expect(metadataCheck(brief("ca9"), cap("")).reason).toBe("The year matches the source");
      // A federal source whose jurisdiction is not known says nothing about a federal court.
      expect(metadataCheck(brief("ca9"), cap("Court of Claims", { federal: null })).outcome).toBe("pass");
      // A brief court we do not know is not compared.
      expect(metadataCheck(brief("nosuchcourt"), cap(NINTH)).reason).toBe("The year matches the source");
      // A court written in prose is compared only by exact equality, as before.
      expect(metadataCheck(brief("Ninth Circuit"), cap(NINTH)).outcome).toBe("pass");
    });
  });

  it("passes on what is present when the brief gives only a year", () => {
    expect(metadataCheck(cite({ caseName: undefined, court: undefined }), BROWN)).toEqual({
      kind: "metadata",
      outcome: "pass",
      performedBy: "code",
      reason: "The year matches the source",
    });
  });

  it("is uncertain when nothing is comparable", () => {
    const expected = {
      kind: "metadata",
      outcome: "uncertain",
      performedBy: "code",
      reason: "The brief gives no case name, year or court that could be compared with the source",
    };
    expect(
      metadataCheck(cite({ caseName: undefined, year: undefined, court: undefined }), BROWN),
    ).toEqual(expected);
    expect(
      metadataCheck(cite({ year: undefined, court: undefined, caseName: undefined }), {
        ...BROWN,
        year: "",
      }),
    ).toEqual(expected);
  });
});

describe("pinCiteCheck", () => {
  const NO_PAGES = "Page numbers aren't available for this opinion's text";
  const NULL_RANGE: ResolvedCase = { ...BROWN, firstPage: null, lastPage: null };
  const BOUNDS = { first: 483, last: 496 };

  it("is not applicable without a pin cite", () => {
    expect(pinCiteCheck(cite(), BROWN, null, true)).toEqual({
      kind: "pin_cite",
      outcome: "not_applicable",
      performedBy: "code",
      reason: "The brief gives no pin cite",
    });
  });

  it("pin 600 for Brown -> fail", () => {
    expect(pinCiteCheck(cite({ pinCite: "600" }), BROWN, null, true)).toEqual({
      kind: "pin_cite",
      outcome: "fail",
      performedBy: "code",
      reason: "The pin cite 600 is outside this case, which runs from page 483 to page 496",
    });
  });

  it("checks the boundaries: 483 and 496 pass, 482 and 497 fail", () => {
    for (const pin of ["483", "496"]) {
      expect(pinCiteCheck(cite({ pinCite: pin }), BROWN, null, true).outcome).toBe("pass");
    }
    for (const pin of ["482", "497"]) {
      expect(pinCiteCheck(cite({ pinCite: pin }), BROWN, null, true).outcome).toBe("fail");
    }
  });

  it("passes a pin inside the range, including short, long and en-dash ranges", () => {
    expect(pinCiteCheck(cite({ pinCite: "494" }), BROWN, null, true)).toEqual({
      kind: "pin_cite",
      outcome: "pass",
      performedBy: "code",
      reason: "The pin cite 494 is within this case",
    });
    expect(pinCiteCheck(cite({ pinCite: "494-95" }), BROWN, null, true).outcome).toBe("pass");
    expect(pinCiteCheck(cite({ pinCite: "494\u201396" }), BROWN, null, true).outcome).toBe("pass");
    expect(pinCiteCheck(cite({ pinCite: "495-500" }), BROWN, null, true).outcome).toBe("fail");
    expect(pinCiteCheck(cite({ pinCite: "494-5" }), BROWN, null, true).outcome).toBe("pass");
  });

  it("range-checks every page of a list", () => {
    const r = pinCiteCheck(cite({ pinCite: "494, 600" }), BROWN, null, true);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe(
      "The pin cite 494, 600 is outside this case, which runs from page 483 to page 496",
    );
    expect(pinCiteCheck(cite({ pinCite: "494, 496" }), BROWN, null, true).outcome).toBe("pass");
  });

  it("parsePin expands short range ends and reads lists", () => {
    expect(parsePin("494-95")).toEqual([{ start: 494, end: 495 }]);
    expect(parsePin("494, 496")).toEqual([
      { start: 494, end: 494 },
      { start: 496, end: 496 },
    ]);
    expect(parsePin("1099-100")).toEqual([{ start: 1099, end: 1100 }]);
    expect(parsePin("passim")).toBeNull();
    expect(parsePin("*5")).toBe("unchecked");
  });

  it("quote on 495 with pin 494 -> fail", () => {
    expect(
      pinCiteCheck(cite({ pinCite: "494", quotedText: "a quote" }), BROWN, 495, true),
    ).toEqual({
      kind: "pin_cite",
      outcome: "fail",
      performedBy: "code",
      reason: "The quote is on page 495, not 494",
    });
  });

  it("shows the pin as written when the quote is elsewhere", () => {
    const r = pinCiteCheck(cite({ pinCite: "494-95", quotedText: "q" }), BROWN, 496, true);
    expect(r.reason).toBe("The quote is on page 496, not 494-95");
  });

  it("accepts a quote on any page of the pin, or spanning one", () => {
    const list = cite({ pinCite: "494, 496", quotedText: "a quote" });
    expect(pinCiteCheck(list, BROWN, 496, true).outcome).toBe("pass");
    expect(pinCiteCheck(list, BROWN, 495, true).outcome).toBe("fail");
    const spanning = cite({ pinCite: "495", quotedText: "a quote" });
    expect(pinCiteCheck(spanning, BROWN, 494, true, 495).outcome).toBe("pass");
  });

  it("is out of coverage without page markers", () => {
    expect(pinCiteCheck(cite({ pinCite: "494" }), BROWN, null, false)).toEqual({
      kind: "pin_cite",
      outcome: "out_of_coverage",
      performedBy: "code",
      reason: NO_PAGES,
    });
  });

  it("still fails a pin outside a known range when the opinion has no page markers", () => {
    expect(pinCiteCheck(cite({ pinCite: "600" }), BROWN, null, false).outcome).toBe("fail");
  });

  it("R22: with no known range, checks the pin against the opinion's page labels", () => {
    const fail = pinCiteCheck(cite({ pinCite: "600" }), NULL_RANGE, null, true, null, BOUNDS);
    expect(fail).toEqual({
      kind: "pin_cite",
      outcome: "fail",
      performedBy: "code",
      reason:
        "The pin cite 600 is outside this opinion's text, which runs from page 483 to page 496",
    });
    expect(pinCiteCheck(cite({ pinCite: "494" }), NULL_RANGE, null, true, null, BOUNDS)).toEqual({
      kind: "pin_cite",
      outcome: "pass",
      performedBy: "code",
      reason: "The pin cite 494 is within this opinion's text",
    });
  });

  it("R22: with no known range and no page labels, is out of coverage and never says within", () => {
    for (const hasPages of [false, true]) {
      const r = pinCiteCheck(cite({ pinCite: "494" }), NULL_RANGE, null, hasPages);
      expect(r).toEqual({
        kind: "pin_cite",
        outcome: "out_of_coverage",
        performedBy: "code",
        reason: NO_PAGES,
      });
    }
  });

  it("pageBounds is the lowest and highest label, and null when truncated or unlabelled", () => {
    const op: OpinionText = {
      sourceId: "cl:1",
      sourceLabel: "CourtListener",
      url: "u",
      text: "t",
      pages: [
        { page: 484, text: "a" },
        { page: 483, text: "b" },
        { page: 496, text: "c" },
      ],
      truncated: false,
    };
    expect(pageBounds(op)).toEqual({ first: 483, last: 496 });
    expect(pageBounds({ ...op, truncated: true })).toBeNull();
    expect(pageBounds({ ...op, pages: null })).toBeNull();
    expect(pageBounds({ ...op, pages: [] })).toBeNull();
  });

  it("is uncertain when a quote could not be located to confirm it sits on the pin page", () => {
    const r = pinCiteCheck(cite({ pinCite: "494", quotedText: "a quote" }), BROWN, null, true);
    expect(r).toEqual({
      kind: "pin_cite",
      outcome: "uncertain",
      performedBy: "code",
      reason: "Couldn't locate the quote to check it sits on the pin page",
    });
  });

  it("does not check star-page, paragraph or footnote pins", () => {
    for (const pin of ["*5", "\u00b6 12", "494 n.5", "para. 4"]) {
      expect(pinCiteCheck(cite({ pinCite: pin }), BROWN, null, true)).toEqual({
        kind: "pin_cite",
        outcome: "out_of_coverage",
        performedBy: "code",
        reason: "Star-page and paragraph pins aren't checked yet",
      });
    }
  });

  it("is uncertain when the pin cannot be read", () => {
    expect(pinCiteCheck(cite({ pinCite: "passim" }), BROWN, null, true)).toEqual({
      kind: "pin_cite",
      outcome: "uncertain",
      performedBy: "code",
      reason: 'Could not read the page in the pin cite "passim"',
    });
  });

  it("R9: is uncertain with the reason when the opinion could not be fetched", () => {
    const reason = "The opinion text could not be fetched";
    expect(seen(pinCiteUnavailable(cite({ pinCite: "494" }), reason, BROWN))).toEqual({
      kind: "pin_cite",
      outcome: "uncertain",
      performedBy: "code",
      reason,
    });
    expect(pinCiteUnavailable(cite(), "x").outcome).toBe("not_applicable");
    expect(pinCiteUnavailable(cite({ pinCite: "494" }), reason).outcome).toBe("uncertain");
    // A definite range fail stands even without the opinion.
    expect(seen(pinCiteUnavailable(cite({ pinCite: "600" }), reason, BROWN))).toEqual({
      kind: "pin_cite",
      outcome: "fail",
      performedBy: "code",
      reason: "The pin cite 600 is outside this case, which runs from page 483 to page 496",
    });
    // No known range: nothing definite to say.
    expect(pinCiteUnavailable(cite({ pinCite: "600" }), reason, NULL_RANGE).outcome).toBe(
      "uncertain",
    );
  });
});

describe("quoteCheck", () => {
  const OPINION: OpinionText = {
    sourceId: "cl:84657",
    sourceLabel: "CourtListener",
    url: "https://example.test/opinion",
    text: "Separate educational facilities are inherently unequal.",
    pages: [{ page: 495, text: "Separate educational facilities are inherently unequal." }],
    truncated: false,
  };
  const QUOTE = "Separate educational facilities are inherently unequal.";

  function verifyReturning(m: Partial<QuoteMatchResult> | Error): VerifyClient & { calls: number } {
    const client = {
      calls: 0,
      extract: async () => [],
      documentText: async () => ({ text: "", kind: "text", warnings: [] }),
      matchQuote: async () => {
        client.calls += 1;
        if (m instanceof Error) throw m;
        return {
          status: "exact",
          similarity: 1,
          page: null,
          endPage: null,
          matchedText: null,
          diff: null,
          ...m,
        } satisfies QuoteMatchResult;
      },
    };
    return client;
  }

  const TRUNCATED_COPY =
    "This quote was not found, but the opinion text was cut short, so it may lie in the part not read";

  describe("fix 6: a quote across a page break", () => {
    const LAYOUT: OpinionText = {
      ...OPINION,
      text: "unused",
      pages: [{ page: 895, text: "unused" }],
      layout: [
        { page: 895, body: "If you choose to answer questions or make a state", notes: [] },
        {
          page: 896,
          body: "ment, you have the right to stop at any time. An inter-",
          notes: ["Officers were also present."],
          continues: "word",
        },
        { page: 897, body: "ested party may speak.", notes: [], continues: "hyphen" },
      ],
    };

    /** A matcher that records what it was sent and answers from `answer`. */
    function recording(answer: (pages: Array<{ page: number; text: string }> | null, n: number) => Partial<QuoteMatchResult>) {
      const sent: Array<Array<{ page: number; text: string }> | null> = [];
      const quotes: string[] = [];
      const client: VerifyClient = {
        extract: async () => [],
        documentText: async () => ({ text: "", kind: "text", warnings: [] }),
        matchQuote: async (quote, pages) => {
          sent.push(pages);
          quotes.push(quote);
          return {
            status: "not_found",
            similarity: 0,
            page: null,
            endPage: null,
            matchedText: null,
            diff: null,
            ...answer(pages, sent.length),
          };
        },
      };
      return { client, sent, quotes };
    }
    const text = (pages: Array<{ text: string }> | null) => (pages ?? []).map((p) => p.text).join(" ");

    it("sends the matcher body pages with split words whole and the footnotes set apart", async () => {
      const { client, sent } = recording(() => ({ status: "exact", similarity: 1, page: 895, endPage: 896, matchedText: "x" }));
      const out = await quoteCheck(
        cite({ quotedText: "make a statement, you have the right to stop at any time" }),
        LAYOUT,
        client,
      );
      expect(out.result.outcome).toBe("pass");
      expect(out.page).toBe(895);
      expect(out.endPage).toBe(896);
      const body = text(sent[0]!);
      expect(body).toContain("make a statement, you have the right to stop at any time");
      // The footnote is not between the pages' words, and it does not run on from the body.
      expect(body).not.toContain("time. Officers");
      expect(sent[0]!.some((p) => p.text === "Officers were also present.")).toBe(true);
      // A hyphenated break gives a second reading, asked only if the first did not match.
      expect(sent).toHaveLength(1);
    });

    it("asks again with the hyphen kept when the first reading does not match, and passes on that", async () => {
      const { client, sent } = recording((pages, n) =>
        n === 2 && text(pages).includes("inter-ested")
          ? { status: "exact", similarity: 1, page: 896, endPage: 897, matchedText: "inter-ested" }
          : { status: "not_found" },
      );
      const out = await quoteCheck(cite({ quotedText: "An inter-ested party may speak" }), LAYOUT, client);
      expect(sent).toHaveLength(2);
      expect(text(sent[0]!)).toContain("interested party");
      expect(out.result.outcome).toBe("pass");
      expect(out.endPage).toBe(897);
    });

    it("reports the first reading's diff for a misquote that neither reading matches", async () => {
      const first = recording((_p, n) =>
        n === 1
          ? { status: "mismatch", similarity: 0.9, page: 896, endPage: 896, matchedText: "an interested party may speak.", diff: "-interested\n+bored" }
          : { status: "not_found" },
      );
      const out = await quoteCheck(cite({ quotedText: "an bored party may speak" }), LAYOUT, first.client);
      expect(first.sent).toHaveLength(2);
      expect(out.result).toMatchObject({
        outcome: "fail",
        diff: "-interested\n+bored",
        evidenceText: "an interested party may speak.",
      });
    });

    it("never turns a mismatch in both readings into a pass", async () => {
      const { client } = recording(() => ({ status: "mismatch", similarity: 0.9, page: 896, endPage: 896, matchedText: "m", diff: "-a\n+b" }));
      const out = await quoteCheck(cite({ quotedText: "x y z w" }), LAYOUT, client);
      expect(out.result.outcome).toBe("fail");
    });

    it("removes the break marker from the passage and the diff the matcher returns", async () => {
      const { client } = recording(() => ({
        status: "mismatch",
        similarity: 0.8,
        page: 896,
        endPage: 896,
        matchedText: `the end ${QUOTE_BREAK} Officers were`,
        diff: `-${QUOTE_BREAK}\n-Officers\n+Offices`,
      }));
      const out = await quoteCheck(cite({ quotedText: "the end Offices were here" }), LAYOUT, client);
      expect(out.result.evidenceText).toBe("the end Officers were");
      expect(out.result.diff).toBe("-Officers\n+Offices");
    });

    it("Q4a: a quote that runs from the text into a footnote is uncertain, with no diff", async () => {
      const { client } = recording(() => ({
        status: "mismatch",
        similarity: 0.7,
        page: 896,
        endPage: 896,
        matchedText: `the end of the text ${QUOTE_BREAK}`,
        diff: `-${QUOTE_BREAK}`,
      }));
      const out = await quoteCheck(cite({ quotedText: "the end of the text Officers were here" }), LAYOUT, client);
      expect(out.result).toEqual({
        kind: "quote_fidelity",
        outcome: "uncertain",
        performedBy: "code",
        reason: "This quote runs across the text and a footnote in the source",
      });
      expect(out.page).toBeNull();
    });

    it("Q4b: an ellipsis quote may not reach from the text into a footnote", async () => {
      const crossesMarker = recording(() => ({
        status: "exact_with_alterations",
        similarity: 1,
        page: 896,
        endPage: 896,
        matchedText: `the end ${QUOTE_BREAK} Officers were`,
      }));
      const a = await quoteCheck(cite({ quotedText: "the end ... Officers were" }), LAYOUT, crossesMarker.client);
      expect(a.result).toMatchObject({
        outcome: "uncertain",
        reason: "This quote runs across the text and a footnote in the source",
      });
      expect(a.result.evidenceText).toBeUndefined();
      const endsEarlier = recording(() => ({
        status: "exact_with_alterations",
        similarity: 1,
        page: 897,
        endPage: 896,
        matchedText: "the end of the text Officers were",
      }));
      const b = await quoteCheck(cite({ quotedText: "the end ... Officers were" }), LAYOUT, endsEarlier.client);
      expect(b.result.outcome).toBe("uncertain");
      expect(b.page).toBeNull();
      // The same match that stays inside the text is a pass.
      const inside = recording(() => ({ status: "exact_with_alterations", similarity: 1, page: 895, endPage: 896, matchedText: "the end of the text" }));
      expect((await quoteCheck(cite({ quotedText: "the end ... text" }), LAYOUT, inside.client)).result.outcome).toBe("pass");
    });

    it("Q4b: a match inside the text in the other reading still passes when one reading crosses", async () => {
      const { client } = recording((pages, n) =>
        n === 1
          ? { status: "exact_with_alterations", similarity: 1, page: 896, endPage: 896, matchedText: `a ${QUOTE_BREAK} b` }
          : { status: "exact_with_alterations", similarity: 1, page: 896, endPage: 897, matchedText: "a b" },
      );
      const out = await quoteCheck(cite({ quotedText: "a ... b" }), LAYOUT, client);
      expect(out.result.outcome).toBe("pass");
    });

    it("reads a quote's own star-page markers as page markers, not words", async () => {
      const { client, quotes } = recording(() => ({ status: "exact", similarity: 1, page: 895, endPage: 896, matchedText: "x" }));
      await quoteCheck(cite({ quotedText: "make a state*896ment, you have the right" }), LAYOUT, client);
      await quoteCheck(cite({ quotedText: "make a state[*896]ment, you have the right" }), LAYOUT, client);
      await quoteCheck(cite({ quotedText: "answer questions or *896 make a statement" }), LAYOUT, client);
      expect(quotes).toEqual([
        "make a statement, you have the right",
        "make a statement, you have the right",
        "answer questions or make a statement",
      ]);
    });

    it("leaves a quote that merely contains an asterisk or a number alone", async () => {
      const { client, quotes } = recording(() => ({ status: "exact", similarity: 1, matchedText: "x" }));
      await quoteCheck(cite({ quotedText: "the sum of 5 * 3 and 1896 dollars" }), LAYOUT, client);
      expect(quotes).toEqual(["the sum of 5 * 3 and 1896 dollars"]);
    });

    it("sends the opinion's pages as they are when there is no layout (cached before this existed)", async () => {
      const { client, sent } = recording(() => ({ status: "exact", similarity: 1, matchedText: "x" }));
      await quoteCheck(cite({ quotedText: "inherently unequal" }), OPINION, client);
      expect(sent[0]).toEqual(OPINION.pages);
    });
  });

  it("is not applicable when nothing is quoted, and does not call the service", async () => {
    const verify = verifyReturning({});
    const { result, page } = await quoteCheck(cite(), OPINION, verify);
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "not_applicable",
      performedBy: "code",
      reason: "The brief quotes nothing from this case",
    });
    expect(page).toBeNull();
    expect(verify.calls).toBe(0);
  });

  it("passes an exact match with the matched text and the page", async () => {
    const verify = verifyReturning({ status: "exact", page: 495, matchedText: QUOTE });
    const { result, page } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "pass",
      performedBy: "code",
      reason: "The quote matches the opinion word for word on page 495",
      evidenceText: QUOTE,
    });
    expect(page).toBe(495);
  });

  it("passes a match with alterations", async () => {
    const verify = verifyReturning({
      status: "exact_with_alterations",
      page: 495,
      matchedText: QUOTE,
    });
    const { result } = await quoteCheck(
      cite({ quotedText: "Separate [educational] facilities" }),
      OPINION,
      verify,
    );
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "pass",
      performedBy: "code",
      reason: "The quote matches the opinion apart from marked alterations or omissions on page 495",
      evidenceText: QUOTE,
    });
  });

  it("is uncertain when a match comes back without the source passage", async () => {
    for (const status of ["exact", "exact_with_alterations"] as const) {
      const verify = verifyReturning({ status, page: 495, matchedText: null });
      const { result, page } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
      expect(result).toEqual({
        kind: "quote_fidelity",
        outcome: "uncertain",
        performedBy: "code",
        reason: "The quote matched but the source passage wasn't returned",
      });
      expect(page).toBeNull();
    }
  });

  it("one-word misquote -> fail with the matched text and a diff", async () => {
    const diff = "Separate educational facilities are inherently [-unequal-]{+equal+}.";
    const verify = verifyReturning({
      status: "mismatch",
      similarity: 0.95,
      page: 495,
      matchedText: QUOTE,
      diff,
    });
    const { result, page } = await quoteCheck(
      cite({ quotedText: "Separate educational facilities are inherently equal." }),
      OPINION,
      verify,
    );
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "fail",
      performedBy: "code",
      reason: "The quote does not match the opinion's wording on page 495",
      evidenceText: QUOTE,
      diff,
    });
    expect(page).toBe(495);
  });

  it("is uncertain, not fail, for a mismatch in an opinion cut short", async () => {
    const verify = verifyReturning({ status: "mismatch", page: 495, matchedText: QUOTE, diff: "d" });
    const { result, page } = await quoteCheck(
      cite({ quotedText: "close but not exact" }),
      { ...OPINION, truncated: true },
      verify,
    );
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "uncertain",
      performedBy: "code",
      reason: TRUNCATED_COPY,
    });
    expect(page).toBeNull();
  });

  it("fails a quote that is not in the opinion", async () => {
    const verify = verifyReturning({ status: "not_found", similarity: 0.2 });
    const { result, page } = await quoteCheck(cite({ quotedText: "invented" }), OPINION, verify);
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "fail",
      performedBy: "code",
      reason: "This quote doesn't appear in the opinion",
    });
    expect(page).toBeNull();
  });

  it("is uncertain, not fail, when the quote is not found in an opinion cut short", async () => {
    const verify = verifyReturning({ status: "not_found" });
    const { result } = await quoteCheck(
      cite({ quotedText: "later words" }),
      { ...OPINION, truncated: true },
      verify,
    );
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "uncertain",
      performedBy: "code",
      reason: TRUNCATED_COPY,
    });
  });

  it("verify down -> uncertain", async () => {
    const verify = verifyReturning(new VerifyUnavailableError("connection refused"));
    const { result, page } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "uncertain",
      performedBy: "code",
      reason: "The quote check is unavailable right now. Try again later",
    });
    expect(page).toBeNull();
  });

  it("R9: a rejected request is uncertain with the service's detail", async () => {
    const verify = verifyReturning(new VerifyRejectedError(413, "The opinion is too large to check"));
    const { result } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "uncertain",
      performedBy: "code",
      reason: "The opinion is too large to check",
    });
  });

  it("R9: an unavailable opinion is uncertain with that reason and never calls the service", async () => {
    const verify = verifyReturning({});
    const reason = "The opinion text could not be fetched from CourtListener";
    const { result } = await quoteCheck(cite({ quotedText: QUOTE }), { unavailable: reason }, verify);
    expect(result).toEqual({
      kind: "quote_fidelity",
      outcome: "uncertain",
      performedBy: "code",
      reason,
    });
    expect(verify.calls).toBe(0);
  });
});

describe("check copy", () => {
  it("never names a model provider in any result the tests produced", () => {
    expect(produced.length).toBeGreaterThan(50);
    for (const r of produced) {
      expect(`${r.reason} ${r.evidenceText ?? ""}`).not.toMatch(/claude|gemini|anthropic|google/i);
      expect(r.performedBy).toBe("code");
    }
  });
});
