import { describe, expect, it } from "vitest";
import { findCitations } from "../src/citecheck/find";
import type { FoundCitationRaw, VerifyClient } from "../src/citecheck/types";

function stubClient(raws: FoundCitationRaw[]): VerifyClient {
  return {
    extract: async () => raws,
    documentText: async () => {
      throw new Error("not used");
    },
    matchQuote: async () => {
      throw new Error("not used");
    },
  };
}

/** A raw citation whose spans are found by searching `doc`, the way the extractor reports them. */
function raw(
  doc: string,
  id: string,
  full: string,
  over: Partial<FoundCitationRaw> & { core?: string } = {},
): FoundCitationRaw {
  const { core, ...rest } = over;
  const fullStart = doc.indexOf(full);
  if (fullStart < 0) throw new Error(`fixture: ${full} not in doc`);
  const coreText = core ?? full;
  const coreStart = fullStart + full.indexOf(coreText);
  return {
    id,
    type: "case",
    rawText: coreText,
    normalized: coreText,
    span: { start: coreStart, end: coreStart + coreText.length },
    fullSpan: { start: fullStart, end: fullStart + full.length },
    fullText: full,
    resolvesTo: null,
    ...rest,
  };
}

describe("findCitations", () => {
  it("maps extractor types to authority kinds and builds the case name", async () => {
    const doc =
      "Segregation in public schools is inherently unequal. Brown v. Board of Education, 347 U.S. 483 (1954). " +
      "The statute applies. 42 U.S.C. § 1983. The facts are undisputed. R. at 12. Also see ECF No. 5. Other thing [x].";
    const brown = "Brown v. Board of Education, 347 U.S. 483 (1954)";
    const found = await findCitations(
      doc,
      stubClient([
        raw(doc, "c0", brown, {
          core: "347 U.S. 483",
          volume: "347",
          reporter: "U.S.",
          page: "483",
          year: "1954",
          plaintiff: "Brown",
          defendant: "Board of Education",
        }),
        raw(doc, "c1", "42 U.S.C. § 1983", { type: "law", section: "1983" }),
        raw(doc, "c2", "R. at 12", { type: "other" }),
        raw(doc, "c3", "ECF No. 5", { type: "other" }),
        raw(doc, "c4", "[x]", { type: "other" }),
      ]),
    );
    expect(found.map((c) => [c.id, c.authorityKind])).toEqual([
      ["c0", "case"],
      ["c1", "statute"],
      ["c2", "record"],
      ["c3", "record"],
      ["c4", "other"],
    ]);
    expect(found[0]).toMatchObject({
      caseName: "Brown v. Board of Education",
      volume: "347",
      reporter: "U.S.",
      page: "483",
      year: "1954",
      resolvesTo: null,
      proposition: "Segregation in public schools is inherently unequal.",
    });
  });

  it("makes short, Id. and supra forms cases that inherit the full cite", async () => {
    const doc =
      "Segregation is inherently unequal. Brown v. Board of Education, 347 U.S. 483, 495 (1954). " +
      "The Court said so again. Brown, 347 U.S. at 494. And again. Id. at 495. Once more. Brown, supra, at 496.";
    const full = "Brown v. Board of Education, 347 U.S. 483, 495 (1954)";
    const found = await findCitations(
      doc,
      stubClient([
        raw(doc, "c0", full, {
          core: "347 U.S. 483",
          volume: "347",
          reporter: "U.S.",
          page: "483",
          pinCite: "495",
          year: "1954",
          court: "U.S.",
          plaintiff: "Brown",
          defendant: "Board of Education",
        }),
        raw(doc, "c1", "Brown, 347 U.S. at 494", {
          type: "short_case",
          resolvesTo: "c0",
          pinCite: "494",
        }),
        raw(doc, "c2", "Id. at 495", { type: "id", resolvesTo: "c1", pinCite: "495" }),
        raw(doc, "c3", "Brown, supra, at 496", { type: "supra", resolvesTo: null, pinCite: "496" }),
      ]),
    );
    expect(found[1]).toMatchObject({
      authorityKind: "case",
      resolvesTo: "c0",
      volume: "347",
      reporter: "U.S.",
      page: "483",
      caseName: "Brown v. Board of Education",
      pinCite: "494",
    });
    // An Id. that points at a short form points at the full cite it ultimately refers to.
    expect(found[2]).toMatchObject({ authorityKind: "case", resolvesTo: "c0", volume: "347", pinCite: "495" });
    // Unresolved stays a case with no page to look up.
    expect(found[3]).toMatchObject({ authorityKind: "case", resolvesTo: null });
    expect(found[3]?.volume).toBeUndefined();
  });

  it("does not treat an Id. after a statute as a case", async () => {
    const doc = "The statute applies broadly here. 42 U.S.C. § 1983. Id. § 1985.";
    const found = await findCitations(
      doc,
      stubClient([
        raw(doc, "c0", "42 U.S.C. § 1983", { type: "law" }),
        raw(doc, "c1", "Id. § 1985", { type: "id", resolvesTo: "c0" }),
      ]),
    );
    expect(found[1]).toMatchObject({ authorityKind: "statute", resolvesTo: "c0" });
  });

  it("gives every member of a string cite the shared proposition (R16)", async () => {
    const doc = "Segregation in public schools is inherently unequal. See Alpha, 1 U.S. 1; Beta, 2 U.S. 2.";
    const found = await findCitations(
      doc,
      stubClient([raw(doc, "c0", "Alpha, 1 U.S. 1"), raw(doc, "c1", "Beta, 2 U.S. 2")]),
    );
    const expected = "Segregation in public schools is inherently unequal.";
    expect(found.map((c) => c.proposition)).toEqual([expected, expected]);
  });

  it("shares a mid-sentence proposition across a string cite", async () => {
    const doc = "The Court held that schools must desegregate, Alpha, 1 U.S. 1; Beta, 2 U.S. 2.";
    const found = await findCitations(
      doc,
      stubClient([raw(doc, "c0", "Alpha, 1 U.S. 1"), raw(doc, "c1", "Beta, 2 U.S. 2")]),
    );
    const expected = "The Court held that schools must desegregate,";
    expect(found.map((c) => c.proposition)).toEqual([expected, expected]);
  });

  it("does not let an earlier citation's text become the proposition", async () => {
    const doc = "Schools must desegregate promptly now. Alpha, 1 U.S. 1; Beta, 2 U.S. 2.";
    const found = await findCitations(
      doc,
      stubClient([raw(doc, "c0", "Alpha, 1 U.S. 1"), raw(doc, "c1", "Beta, 2 U.S. 2")]),
    );
    expect(found[1]?.proposition).toBe("Schools must desegregate promptly now.");
  });

  it("makes a proposition of fewer than 4 words null, with no quoted text", async () => {
    const doc = 'He said "unequal." Brown, 347 U.S. 483.';
    const found = await findCitations(doc, stubClient([raw(doc, "c0", "Brown, 347 U.S. 483")]));
    expect(found[0]?.proposition).toBeNull();
    expect(found[0]?.quotedText).toBeNull();
  });

  it("keeps the quoted text of a long enough proposition", async () => {
    const doc = 'The Court held that "separate is inherently unequal." Brown, 347 U.S. at 495.';
    const found = await findCitations(
      doc,
      stubClient([raw(doc, "c0", "Brown, 347 U.S. at 495", { type: "short_case" })]),
    );
    expect(found[0]?.quotedText).toBe("separate is inherently unequal.");
  });

  it("returns nothing for a document with no citations", async () => {
    expect(await findCitations("No citations here.", stubClient([]))).toEqual([]);
  });
});
