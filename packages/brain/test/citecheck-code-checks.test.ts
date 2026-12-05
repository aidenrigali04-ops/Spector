import type { OpinionText } from "@spector/sources";
import { describe, expect, it } from "vitest";
import {
  existenceCheck,
  metadataCheck,
  normalizeCaseName,
  pinCiteCheck,
  pinCiteUnavailable,
  quoteCheck,
} from "../src/citecheck/checks";
import type { LookupOutcome, ResolvedCase } from "../src/citecheck/lookup";
import type { FoundCitation, QuoteMatchResult, VerifyClient } from "../src/citecheck/types";
import { VerifyRejectedError, VerifyUnavailableError } from "../src/citecheck/verify-client";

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
    expect(r.outcome).toBe("fail");
    expect(r.performedBy).toBe("code");
    expect(r.reason).toBe(
      "Could not find this case in CourtListener or the Caselaw Access Project",
    );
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
    const r = metadataCheck(cite(), BROWN);
    expect(r).toMatchObject({ kind: "metadata", outcome: "pass", performedBy: "code" });
  });

  it("fails on (1955) for Brown and says the source says 1954", () => {
    const r = metadataCheck(cite({ year: "1955" }), BROWN);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toContain("The source says 1954");
  });

  it("fails on the wrong court and says what the source says", () => {
    const r = metadataCheck(cite({ court: "ca9" }), BROWN);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toContain("Supreme Court of the United States");
  });

  it("R20: fails when the source names a different case", () => {
    const rc: ResolvedCase = { ...BROWN, name: "Smith v. Jones" };
    const r = metadataCheck(cite(), rc);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe("The source names this case Smith v. Jones");
  });

  it("matches abbreviated party names and ignores the second party's tail", () => {
    const r = metadataCheck(cite({ caseName: "Brown v. Bd. of Educ." }), BROWN);
    expect(r.outcome).toBe("pass");
    const etAl = metadataCheck(cite({ caseName: "Brown v. Board" }), {
      ...BROWN,
      name: "Oliver Brown et al. v. Board of Education of Topeka, Shawnee County, Kansas, et al.",
    });
    expect(etAl.outcome).toBe("pass");
  });

  it("does not treat an unknown court as a mismatch", () => {
    const r = metadataCheck(cite(), { ...BROWN, courtId: "", courtName: "" });
    expect(r.outcome).toBe("pass");
    // The source's court is known only by name and the brief's is an id: nothing to compare.
    const named = metadataCheck(cite({ court: "ca9" }), { ...BROWN, courtId: "" });
    expect(named.outcome).toBe("pass");
  });

  it("passes on what is present when the brief gives only a year", () => {
    const r = metadataCheck(cite({ caseName: undefined, court: undefined }), BROWN);
    expect(r.outcome).toBe("pass");
  });

  it("is uncertain when nothing is comparable", () => {
    const r = metadataCheck(cite({ caseName: undefined, year: undefined, court: undefined }), BROWN);
    expect(r.outcome).toBe("uncertain");
    const unknown = metadataCheck(cite({ year: undefined, court: undefined, caseName: undefined }), {
      ...BROWN,
      year: "",
    });
    expect(unknown.outcome).toBe("uncertain");
  });
});

describe("pinCiteCheck", () => {
  it("is not applicable without a pin cite", () => {
    expect(pinCiteCheck(cite(), BROWN, null, true)).toMatchObject({
      kind: "pin_cite",
      outcome: "not_applicable",
      performedBy: "code",
    });
  });

  it("pin 600 for Brown -> fail", () => {
    const r = pinCiteCheck(cite({ pinCite: "600" }), BROWN, null, true);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toContain("483");
    expect(r.reason).toContain("496");
  });

  it("passes a pin inside the range, including a short range", () => {
    expect(pinCiteCheck(cite({ pinCite: "494" }), BROWN, null, true).outcome).toBe("pass");
    expect(pinCiteCheck(cite({ pinCite: "494-95" }), BROWN, null, true).outcome).toBe("pass");
    expect(pinCiteCheck(cite({ pinCite: "495-500" }), BROWN, null, true).outcome).toBe("fail");
  });

  it("quote on 495 with pin 494 -> fail", () => {
    const r = pinCiteCheck(cite({ pinCite: "494", quotedText: "a quote" }), BROWN, 495, true);
    expect(r.outcome).toBe("fail");
    expect(r.reason).toBe("The quote is on page 495, not 494");
  });

  it("accepts a quote that spans the pin page", () => {
    const c = cite({ pinCite: "495", quotedText: "a quote" });
    expect(pinCiteCheck(c, BROWN, 494, true, 495).outcome).toBe("pass");
  });

  it("is out of coverage without page markers", () => {
    const r = pinCiteCheck(cite({ pinCite: "494" }), BROWN, null, false);
    expect(r.outcome).toBe("out_of_coverage");
    expect(r.reason).toBe("Page numbers aren't available for this opinion's text");
  });

  it("is uncertain when the pin cannot be read", () => {
    expect(pinCiteCheck(cite({ pinCite: "passim" }), BROWN, null, true).outcome).toBe("uncertain");
  });

  it("R9: is uncertain with the reason when the opinion could not be fetched", () => {
    const r = pinCiteUnavailable(cite({ pinCite: "494" }), "The opinion text could not be fetched");
    expect(r).toMatchObject({
      kind: "pin_cite",
      outcome: "uncertain",
      performedBy: "code",
      reason: "The opinion text could not be fetched",
    });
    expect(pinCiteUnavailable(cite(), "x").outcome).toBe("not_applicable");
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

  it("is not applicable when nothing is quoted, and does not call the service", async () => {
    const verify = verifyReturning({});
    const { result, page } = await quoteCheck(cite(), OPINION, verify);
    expect(result).toMatchObject({ kind: "quote_fidelity", outcome: "not_applicable" });
    expect(page).toBeNull();
    expect(verify.calls).toBe(0);
  });

  it("passes an exact match with the matched text and the page", async () => {
    const verify = verifyReturning({ status: "exact", page: 495, matchedText: QUOTE });
    const { result, page } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
    expect(result).toMatchObject({
      outcome: "pass",
      performedBy: "code",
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
    const { result } = await quoteCheck(cite({ quotedText: "Separate [educational] facilities" }), OPINION, verify);
    expect(result.outcome).toBe("pass");
    expect(result.evidenceText).toBe(QUOTE);
  });

  it("one-word misquote -> fail with the matched text and a diff", async () => {
    const verify = verifyReturning({
      status: "mismatch",
      similarity: 0.95,
      page: 495,
      matchedText: QUOTE,
      diff: "Separate educational facilities are inherently [-unequal-]{+equal+}.",
    });
    const { result, page } = await quoteCheck(
      cite({ quotedText: "Separate educational facilities are inherently equal." }),
      OPINION,
      verify,
    );
    expect(result.outcome).toBe("fail");
    expect(result.evidenceText).toBe(QUOTE);
    expect(result.diff).toContain("{+equal+}");
    expect(page).toBe(495);
  });

  it("fails a quote that is not in the opinion", async () => {
    const verify = verifyReturning({ status: "not_found", similarity: 0.2 });
    const { result, page } = await quoteCheck(cite({ quotedText: "invented" }), OPINION, verify);
    expect(result.outcome).toBe("fail");
    expect(result.reason).toBe("This quote doesn't appear in the opinion");
    expect(page).toBeNull();
  });

  it("is uncertain, not fail, when the opinion text was cut short", async () => {
    const verify = verifyReturning({ status: "not_found" });
    const { result } = await quoteCheck(
      cite({ quotedText: "later words" }),
      { ...OPINION, truncated: true },
      verify,
    );
    expect(result.outcome).toBe("uncertain");
  });

  it("verify down -> uncertain", async () => {
    const verify = verifyReturning(new VerifyUnavailableError("connection refused"));
    const { result, page } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
    expect(result.outcome).toBe("uncertain");
    expect(result.performedBy).toBe("code");
    expect(page).toBeNull();
  });

  it("R9: a rejected request is uncertain with the service's detail", async () => {
    const verify = verifyReturning(new VerifyRejectedError(413, "The opinion is too large to check"));
    const { result } = await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verify);
    expect(result).toMatchObject({
      outcome: "uncertain",
      reason: "The opinion is too large to check",
    });
  });

  it("R9: an unavailable opinion is uncertain with that reason and never calls the service", async () => {
    const verify = verifyReturning({});
    const { result } = await quoteCheck(
      cite({ quotedText: QUOTE }),
      { unavailable: "The opinion text could not be fetched from CourtListener" },
      verify,
    );
    expect(result).toMatchObject({
      outcome: "uncertain",
      reason: "The opinion text could not be fetched from CourtListener",
    });
    expect(verify.calls).toBe(0);
  });

  it("never names a model provider in any copy", async () => {
    const outcomes = [
      await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verifyReturning(new VerifyUnavailableError("x"))),
      await quoteCheck(cite({ quotedText: QUOTE }), OPINION, verifyReturning({ status: "not_found" })),
    ];
    for (const o of outcomes) expect(o.result.reason).not.toMatch(/claude|gemini|anthropic|google/i);
  });
});
