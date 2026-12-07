import type { CheckResult } from "@specter/core";
import type { OpinionText } from "@specter/sources";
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
        "The brief gives the court as ca9. The source says Supreme Court of the United States",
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
      "The brief gives the year as 1955. The source says 1954. The brief gives the court as ca9. The source says Supreme Court of the United States",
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
    // A known id against an unknown source id is not compared.
    expect(metadataCheck(cite({ court: "ca9" }), { ...BROWN, courtId: "" }).outcome).toBe("pass");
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
