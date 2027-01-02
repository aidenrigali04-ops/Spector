import { describe, expect, it } from "vitest";
import { metadataCheck } from "../src/citecheck/checks";
import { findCitations } from "../src/citecheck/find";
import type { ResolvedCase } from "../src/citecheck/lookup";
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
  it("adds the federal court rules the extractor does not read, in the document's order, and changes no other citation", async () => {
    const doc =
      "The complaint states no claim. Fed. R. Civ. P. 12(b)(6). Liability follows. 42 U.S.C. § 1983. " +
      "The expert may testify under Fed. R. Evid. 702.";
    const law = raw(doc, "c0", "42 U.S.C. § 1983", { type: "law", section: "1983" });
    const alone = await findCitations(doc.replace(/Fed\. R\./g, "Xxx. X."), stubClient([law]));
    const found = await findCitations(doc, stubClient([law]));
    expect(found.map((c) => [c.id, c.rawText, c.authorityKind])).toEqual([
      ["r0", "Fed. R. Civ. P. 12(b)(6)", "statute"],
      ["c0", "42 U.S.C. § 1983", "statute"],
      ["r1", "Fed. R. Evid. 702", "statute"],
    ]);
    expect(doc.slice(found[0]!.span.start, found[0]!.span.end)).toBe("Fed. R. Civ. P. 12(b)(6)");
    expect(found[0]).toMatchObject({ proposition: null, quotedText: null, resolvesTo: null });
    expect(found[1]).toEqual(alone[0]);
  });

  it("adds a state-code section in place of the extractor's unknown mark, and keeps the extractor's own row for one it read", async () => {
    const doc = "The motion lies. (Code Civ. Proc., § 425.16, subd. (b)(1).) Malice is required. Cal. Penal Code § 187(a).";
    const mark: FoundCitationRaw = { ...raw(doc, "c0", "§"), type: "other", rawText: "§", normalized: "§" };
    const read = raw(doc, "c1", "Cal. Penal Code § 187", { type: "law", section: "187" });
    const found = await findCitations(doc, stubClient([mark, read]));
    expect(found.map((c) => [c.id, c.rawText, c.authorityKind])).toEqual([
      ["r0", "Code Civ. Proc., § 425.16, subd. (b)(1)", "statute"],
      ["c1", "Cal. Penal Code § 187", "statute"],
    ]);
  });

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

  it("reads a claim written after its citation, so a numbered list tests each case against its own point", async () => {
    const celotex = "Celotex Corp. v. Catrett, 477 U.S. 317 (1986)";
    const kenford = "Kenford Co. v. County of Erie, 67 N.Y.2d 257 (1986)";
    const holy = "Holy Properties Ltd. v. Kenneth Cole Productions, 87 N.Y.2d 130 (1995)";
    const doc =
      `Check these citations before I put them in a brief. (1) ${celotex}: a party moving for summary judgment may meet its burden by pointing to an absence of evidence. ` +
      `(2) ${kenford}: lost profits must be proven with reasonable certainty. ` +
      `(3) ${holy} - a commercial landlord has a duty to mitigate damages when a tenant abandons.`;
    const found = await findCitations(doc, stubClient([raw(doc, "c0", celotex), raw(doc, "c1", kenford), raw(doc, "c2", holy)]));
    expect(found.map((c) => c.proposition)).toEqual([
      "a party moving for summary judgment may meet its burden by pointing to an absence of evidence.",
      "lost profits must be proven with reasonable certainty.",
      "a commercial landlord has a duty to mitigate damages when a tenant abandons.",
    ]);
  });

  it("keeps the claim before a citation when nothing follows it after a colon or a dash", async () => {
    const doc = "Schools must desegregate promptly now. Alpha, 1 U.S. 1. The next point is separate and stands alone.";
    const found = await findCitations(doc, stubClient([raw(doc, "c0", "Alpha, 1 U.S. 1")]));
    expect(found[0]?.proposition).toBe("Schools must desegregate promptly now.");
  });

  it("keeps the claim before a citation when a bullet or an aside follows it", async () => {
    const bullets = "- A moving party may point to an absence of evidence: Alpha, 1 U.S. 1\n- Lost profits need reasonable certainty: Beta, 2 U.S. 2";
    const listed = await findCitations(bullets, stubClient([raw(bullets, "c0", "Alpha, 1 U.S. 1"), raw(bullets, "c1", "Beta, 2 U.S. 2")]));
    expect(listed[0]?.proposition).toContain("absence of evidence");
    const aside = "Schools must desegregate promptly now. Alpha, 1 U.S. 1 — but see the later cases that narrowed it considerably.";
    const found = await findCitations(aside, stubClient([raw(aside, "c0", "Alpha, 1 U.S. 1")]));
    expect(found[0]?.proposition).toBe("Schools must desegregate promptly now.");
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

  describe("case names the extractor gets wrong", () => {
    // Each `raw` below is what the extractor really returned for the text.
    it("fix 2: an apostrophe does not cut a name", async () => {
      const doc = "The statute reaches state employees as a class. New Jersey Civil Service Ass'n v. State, 88 N.J. 605 (1982).";
      const full = "New Jersey Civil Service Ass'n v. State, 88 N.J. 605 (1982)";
      const found = await findCitations(
        doc,
        stubClient([
          raw(doc, "c0", full, { core: "88 N.J. 605", plaintiff: "New Jersey Civil Service Ass'", defendant: "State" }),
        ]),
      );
      expect(found[0]?.caseName).toBe("New Jersey Civil Service Ass'n v. State");
      expect(found[0]?.proposition).toBe("The statute reaches state employees as a class.");
    });

    it("fix 3: the name starts at the plaintiff, and the claim is the sentence before it", async () => {
      const doc =
        "It is obvious that the acts of such offenders evidence a want of attachment required by the Naturalization Act. United States v. Schwimmer, 279 U.S. 644 (1929).";
      const full = "the Naturalization Act. United States v. Schwimmer, 279 U.S. 644 (1929)";
      const found = await findCitations(
        doc,
        stubClient([
          raw(doc, "c0", full, {
            core: "279 U.S. 644",
            plaintiff: "Naturalization Act. United States",
            defendant: "Schwimmer",
          }),
        ]),
      );
      expect(found[0]).toMatchObject({
        caseName: "United States v. Schwimmer",
        proposition:
          "It is obvious that the acts of such offenders evidence a want of attachment required by the Naturalization Act.",
        fullText: "United States v. Schwimmer, 279 U.S. 644 (1929)",
      });
      expect(found[0]?.fullSpan.start).toBe(doc.indexOf("United States"));
    });

    it("fix 4: an ampersand does not cut the name or leave the claim without a proposition", async () => {
      const doc =
        "The entertaining of the petition keeps the jurisdiction alive and the rehearing may be granted. Aspen Mining & Smelting Co. v. Billings, 150 U.S. 31 (1893).";
      const full = "Smelting Co. v. Billings, 150 U.S. 31 (1893)";
      const found = await findCitations(
        doc,
        stubClient([raw(doc, "c0", full, { core: "150 U.S. 31", plaintiff: "Smelting Co.", defendant: "Billings" })]),
      );
      expect(found[0]?.caseName).toBe("Aspen Mining & Smelting Co. v. Billings");
      expect(found[0]?.proposition).toBe(
        "The entertaining of the petition keeps the jurisdiction alive and the rehearing may be granted.",
      );
    });

    it("fix 4: ex rel. does not cut the name", async () => {
      const doc = "As to the balance of the assessment no question is raised. People ex rel. Crook v. Wells, 179 N.Y. 257 (1904).";
      const full = "Crook v. Wells, 179 N.Y. 257 (1904)";
      const found = await findCitations(
        doc,
        stubClient([raw(doc, "c0", full, { core: "179 N.Y. 257", plaintiff: "Crook", defendant: "Wells" })]),
      );
      expect(found[0]?.caseName).toBe("People ex rel. Crook v. Wells");
      expect(found[0]?.proposition).toBe("As to the balance of the assessment no question is raised.");
    });

    it("fix 5: quotation marks in a case name are not read as a quote", async () => {
      const doc =
        'Hence its judgment must be reversed as founded on an erroneous interpretation. A Book Named "John Cleland\'s Memoirs of a Woman of Pleasure" v. Attorney General of Massachusetts, 383 U.S. 413 (1966).';
      const full = "v. Attorney General of Massachusetts, 383 U.S. 413 (1966)";
      const found = await findCitations(
        doc,
        stubClient([raw(doc, "c0", full, { core: "383 U.S. 413", defendant: "Attorney General of Massachusetts" })]),
      );
      expect(found[0]?.caseName).toBe(
        'A Book Named "John Cleland\'s Memoirs of a Woman of Pleasure" v. Attorney General of Massachusetts',
      );
      expect(found[0]?.quotedText).toBeNull();
      expect(found[0]?.proposition).toBe("Hence its judgment must be reversed as founded on an erroneous interpretation.");
    });

    it("a short form takes the full citation's repaired name", async () => {
      const doc =
        "The petition keeps the jurisdiction alive and the rehearing may be granted. Aspen Mining & Smelting Co. v. Billings, 150 U.S. 31 (1893). The Court said more. Id. at 35.";
      const full = "Smelting Co. v. Billings, 150 U.S. 31 (1893)";
      const found = await findCitations(
        doc,
        stubClient([
          raw(doc, "c0", full, { core: "150 U.S. 31", plaintiff: "Smelting Co.", defendant: "Billings", volume: "150", reporter: "U.S.", page: "31" }),
          raw(doc, "c1", "Id. at 35", { type: "id", resolvesTo: "c0" }),
        ]),
      );
      expect(found[1]?.caseName).toBe("Aspen Mining & Smelting Co. v. Billings");
    });

    it("reads a Bluebook circuit the extractor does not (3d Cir.), and nothing else", async () => {
      const read = async (paren: string, extractor: { court?: string; year?: string } = {}) => {
        const doc = `The rule is old and settled. United States v. Montgomery, 747 F.3d 303, 305 ${paren}.`;
        const full = `United States v. Montgomery, 747 F.3d 303, 305 ${paren}`;
        const found = await findCitations(
          doc,
          stubClient([raw(doc, "c0", full, { core: "747 F.3d 303", ...extractor })]),
        );
        return found[0]!;
      };
      expect((await read("(3d Cir. 2014)")).court).toBe("ca3");
      expect((await read("(5th Cir. 2014)")).court).toBe("ca5");
      expect((await read("(11th Cir. 2014)")).court).toBe("ca11");
      expect((await read("(3d Cir.)")).court).toBe("ca3");
      expect((await read("(D.C. Cir. 2014)")).court).toBe("cadc");
      expect((await read("(Fed. Cir. 2014)")).court).toBe("cafc");
      // R44: the extractor's court stands when its year is the parenthetical's, and the parenthetical wins when not.
      expect((await read("(3d Cir. 2014)", { court: "ca9", year: "2014" })).court).toBe("ca9");
      expect((await read("(3d Cir. 2014)", { court: "ca9", year: "2013" })).court).toBe("ca3");
      // The extractor read the year but gave no court (it does not read "3d Cir."): the parenthetical's is used.
      expect((await read("(3d Cir. 2014)", { year: "2014" })).court).toBe("ca3");
      // A district is kept as written for the metadata check to read; a court that cannot be read is unknown.
      const district = await read("(S.D.N.Y. 2014)");
      expect(district.court).toBeUndefined();
      expect(district.courtText).toBe("S.D.N.Y.");
      expect((await read("(13th Cir. 2014)")).court).toBeUndefined();
      expect((await read("(2014)")).court).toBeUndefined();
      expect((await read("(2014)")).year).toBe("2014");
      // (en banc) and (per curiam) leave the extractor's year and court alone.
      const banc = await read("(en banc)", { court: "ca9", year: "2014" });
      expect([banc.court, banc.year]).toEqual(["ca9", "2014"]);
    });

    describe("R41: the reader's name replaces the extractor's only when it extends it", () => {
      /** A source case with the given name; year and court are left out so only the name is compared. */
      const source = (name: string): ResolvedCase => ({
        sourceId: "cap:1",
        label: "Caselaw Access Project",
        name,
        courtId: "",
        courtName: "",
        federal: true,
        decisionDate: "",
        year: "",
        firstPage: null,
        lastPage: null,
        cap: null,
        clusterId: null,
        citations: [],
      });
      /** Runs one sentence through findCitations with what the extractor really returned for it. */
      async function name(doc: string, full: string, core: string, extractor: Partial<FoundCitationRaw> = {}) {
        const found = await findCitations(doc, stubClient([raw(doc, "c0", full, { core, ...extractor })]));
        return found[0]!;
      }
      const BROWN = "Brown v. Board of Education of Topeka";
      const ROE = "Roe v. Wade";
      const brownRaw = { plaintiff: "Brown", defendant: "Board of Education" };
      const roeRaw = { plaintiff: "Roe", defendant: "Wade" };

      it.each([
        ["The Court in", "The Court in Brown v. Board of Education, 347 U.S. 483 (1954), held that schools must desegregate.", "Brown v. Board of Education, 347 U.S. 483 (1954)", "347 U.S. 483", brownRaw, "Brown v. Board of Education", BROWN],
        ["The Ninth Circuit in", "The Ninth Circuit in Roe v. Wade, 410 U.S. 113 (1973), held it so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        ["Justice Blackmun in", "Justice Blackmun in Roe v. Wade, 410 U.S. 113 (1973), wrote it so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        ["According to", "According to Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        ["Contrary to", "Contrary to Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        ["Relying on", "Relying on Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        ["Pursuant to", "Pursuant to Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        ["Reversed in", "Reversed in Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", roeRaw, ROE, ROE],
        // The extractor itself ran "Importantly" into the plaintiff.
        ["Importantly", "Importantly Roe v. Wade, 410 U.S. 113 (1973), it is so.", "Importantly Roe v. Wade, 410 U.S. 113 (1973)", "410 U.S. 113", { plaintiff: "Importantly Roe", defendant: "Wade" }, ROE, ROE],
      ])("%s: the name is the case's, and the metadata check passes", async (_shape, doc, full, core, extractor, expected, sourceName) => {
        const c = await name(doc, full, core, extractor);
        expect(c.caseName).toBe(expected);
        expect(metadataCheck(c, source(sourceName)).outcome).toBe("pass");
        expect(doc.slice(c.fullSpan.start, c.fullSpan.end).startsWith(expected.split(" v. ")[0]!)).toBe(true);
      });

      it("In re X: never takes the v. name from earlier in the sentence", async () => {
        const doc = "The court in Smith v. Jones also relied on In re Gault, 387 U.S. 1 (1967).";
        const c = await name(doc, "Gault, 387 U.S. 1 (1967)", "387 U.S. 1", { defendant: "Gault" });
        expect(c.caseName).toBe("Gault");
        expect(metadataCheck(c, source("In re Gault")).outcome).toBe("pass");
        const ex = await name(
          "The court in Smith v. Jones also relied on Ex parte Wisner, 203 U.S. 449 (1906).",
          "Wisner, 203 U.S. 449 (1906)",
          "203 U.S. 449",
          { defendant: "Wisner" },
        );
        expect(ex.caseName).toBe("Wisner");
      });

      it("a bare cite after a sentence takes no name from the sentence", async () => {
        const a = await name("In Roe v. Wade, the court held that X applies. 410 U.S. 113 (1973).", "410 U.S. 113 (1973)", "410 U.S. 113");
        expect(a.caseName).toBeUndefined();
        const b = await name("Brown v. Board of Education controls. 347 U.S. 483 (1954).", "347 U.S. 483 (1954)", "347 U.S. 483");
        expect(b.caseName).toBeUndefined();
      });

      it("a bare cite right after its name takes the name", async () => {
        const c = await name("The rule is plain here. Roe v. Wade, 410 U.S. 113 (1973).", "410 U.S. 113 (1973)", "410 U.S. 113");
        expect(c.caseName).toBe(ROE);
      });

      it("keeps the extractor's name when the reader's does not contain it", async () => {
        // The extractor said Brown; a reader that read something else does not replace it.
        const c = await name("Mostly agreed. Smith v. Jones, 347 U.S. 483 (1954).", "Brown v. Board of Education, 347 U.S. 483 (1954)".replace("Brown v. Board of Education", "Smith v. Jones"), "347 U.S. 483", {
          plaintiff: "Brown",
          defendant: "Board of Education",
        });
        expect(c.caseName).toBe("Brown v. Board of Education");
      });

      it("a genuinely wrong name still fails the metadata check", async () => {
        const c = await name(
          "The Court in Roe v. Wade, 410 U.S. 113 (1973), held it so.",
          "Roe v. Wade, 410 U.S. 113 (1973)",
          "410 U.S. 113",
          roeRaw,
        );
        expect(metadataCheck(c, source("Smith v. Jones")).outcome).toBe("fail");
        expect(metadataCheck(c, source(BROWN)).outcome).toBe("fail");
      });

      it("keeps a lowercase word inside a plaintiff when no opener is in front of it", async () => {
        const doc = "A claim is made here. Opals on Ice Lingerie v. Body Lines Inc., 320 F.3d 362 (2d Cir. 2003).";
        const c = await name(doc, "Ice Lingerie v. Body Lines Inc., 320 F.3d 362 (2d Cir. 2003)", "320 F.3d 362", {
          plaintiff: "Ice Lingerie",
          defendant: "Body Lines Inc.",
        });
        expect(c.caseName).toBe("Opals on Ice Lingerie v. Body Lines Inc.");
      });
    });

    it("a lead-in run into an apostrophe-cut plaintiff: Compare New Jersey Civil Service Ass'n v. State", async () => {
      const doc = "Compare New Jersey Civil Service Ass'n v. State, 88 N.J. 605 (1982), with Ernie v. Trinity Lutheran Church, 51 Cal. 2d 702 (1959).";
      const found = await findCitations(
        doc,
        stubClient([
          raw(doc, "c0", "Compare New Jersey Civil Service Ass'n v. State, 88 N.J. 605 (1982)", {
            core: "88 N.J. 605",
            plaintiff: "Compare New Jersey Civil Service Ass'",
            defendant: "State",
            year: "1982",
          }),
          raw(doc, "c1", "Ernie v. Trinity Lutheran Church, 51 Cal. 2d 702 (1959)", {
            core: "51 Cal. 2d 702",
            plaintiff: "Ernie",
            defendant: "Trinity Lutheran Church",
            year: "1959",
          }),
        ]),
      );
      expect(found.map((c) => c.caseName)).toEqual([
        "New Jersey Civil Service Ass'n v. State",
        "Ernie v. Trinity Lutheran Church",
      ]);
    });

    it("two citations the extractor read as one: the first keeps its own year, and a court it did not write is not invented", async () => {
      // The extractor gave the first citation the second's year (2014) and span, and no court.
      const doc =
        "Chisholm v. Chisholm Construction Co., 298 Mich. 25 (1941), and 21st Century Financial Services, L.L.C. v. Manchester Financial Bank, 747 F.3d 331 (5th Cir. 2014).";
      const found = await findCitations(
        doc,
        stubClient([
          raw(doc, "c0", doc.slice(0, -1), { core: "298 Mich. 25", plaintiff: "Chisholm", defendant: "Chisholm Construction Co.", year: "2014" }),
          raw(doc, "c1", "Century Financial Services, L.L.C. v. Manchester Financial Bank, 747 F.3d 331 (5th Cir. 2014)", {
            core: "747 F.3d 331",
            plaintiff: "Century Financial Services, L.L.C.",
            defendant: "Manchester Financial Bank",
            year: "2014",
            court: "ca5",
          }),
        ]),
      );
      expect(found[0]).toMatchObject({ caseName: "Chisholm v. Chisholm Construction Co.", year: "1941", fullText: "Chisholm v. Chisholm Construction Co., 298 Mich. 25 (1941)" });
      expect(found[0]!.court).toBeUndefined();
      expect(found[1]).toMatchObject({ year: "2014", court: "ca5", caseName: "21st Century Financial Services, L.L.C. v. Manchester Financial Bank" });
    });

    it("keeps what the extractor said when the text is not `A v. B,`", async () => {
      const doc = "Counsel is entitled to be heard here. In re Gault, 387 U.S. 1 (1967).";
      const found = await findCitations(
        doc,
        stubClient([raw(doc, "c0", "In re Gault, 387 U.S. 1 (1967)", { core: "387 U.S. 1", plaintiff: "Gault" })]),
      );
      expect(found[0]?.caseName).toBe("Gault");
    });

    it("does not change a name the extractor read correctly", async () => {
      const doc = "Segregation is inherently unequal in schools. See Brown v. Board of Education, 347 U.S. 483 (1954).";
      const found = await findCitations(
        doc,
        stubClient([
          raw(doc, "c0", "Brown v. Board of Education, 347 U.S. 483 (1954)", {
            core: "347 U.S. 483",
            plaintiff: "Brown",
            defendant: "Board of Education",
          }),
        ]),
      );
      expect(found[0]).toMatchObject({
        caseName: "Brown v. Board of Education",
        proposition: "Segregation is inherently unequal in schools.",
      });
    });
  });

  it("returns nothing for a document with no citations", async () => {
    expect(await findCitations("No citations here.", stubClient([]))).toEqual([]);
  });
});
