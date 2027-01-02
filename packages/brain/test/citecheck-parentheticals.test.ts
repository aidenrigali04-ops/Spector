import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { metadataCheck } from "../src/citecheck/checks";
import { findCitations } from "../src/citecheck/find";
import type { ResolvedCase } from "../src/citecheck/lookup";
import type { FoundCitationRaw, VerifyClient } from "../src/citecheck/types";

/** What the extractor really returned for each sentence (see `eyecite/lead-ins.json`). */
interface Entry {
  leadIn: string;
  text: string;
  citations: FoundCitationRaw[];
}
const ENTRIES = (JSON.parse(readFileSync(new URL("./eyecite/lead-ins.json", import.meta.url), "utf8")) as Entry[]).filter(
  (e) => e.leadIn === "(paren)",
);
const entry = (needle: string) => ENTRIES.find((e) => e.text.includes(needle))!;

const run = async (e: Entry) => {
  const client: VerifyClient = {
    extract: async () => e.citations,
    documentText: async () => {
      throw new Error("not used");
    },
    matchQuote: async () => {
      throw new Error("not used");
    },
  };
  return (await findCitations(e.text, client)).filter((c) => c.authorityKind === "case");
};

const NDNY = "United States District Court for the Northern District of New York";
const source = (name: string, year: string, courtName: string): ResolvedCase => ({
  sourceId: "cap:1",
  label: "Caselaw Access Project",
  name,
  courtId: "",
  courtName,
  federal: true,
  decisionDate: `${year}-01-01`,
  year,
  firstPage: null,
  lastPage: null,
  cap: null,
  clusterId: null,
  citations: [],
});

describe("R44: year and court come from the citation's own parenthetical", () => {
  describe("a wrong court is caught after a (citing X) or (quoting X) parenthetical", () => {
    const D_MINN = "United States District Court for the District of Minnesota";
    const NINTH = "United States Court of Appeals for the Ninth Circuit";
    const rows: Array<[string, string, string, string]> = [
      ["(D. Minn. 1998) (quoting", "D. Minn.", D_MINN, NDNY],
      ["(D. Minn. 1998) (citing", "D. Minn.", D_MINN, NDNY],
      ["(D.C. Cir. 1998) (citing", "D.C. Cir.", "United States Court of Appeals for the District of Columbia Circuit", NINTH],
      ["(Fed. Cir. 1998) (quoting", "Fed. Cir.", "United States Court of Appeals for the Federal Circuit", NINTH],
      ["(5th Cir. 1998) (citing", "5th Cir.", "United States Court of Appeals for the Fifth Circuit", NINTH],
    ];
    it.each(rows)("%s: the court is read from the parenthetical", async (needle, _written, rightCourt, wrongCourt) => {
      const [outer, inner] = await run(entry(needle));
      expect(outer!.year).toBe("1998");
      expect(outer!.court ?? outer!.courtText).toBeTruthy();
      expect(metadataCheck(outer!, source("Doe v. Roe", "1998", rightCourt)).outcome).toBe("pass");
      const wrong = metadataCheck(outer!, source("Doe v. Roe", "1998", wrongCourt));
      expect(wrong.outcome).toBe("fail");
      expect(wrong.reason).toContain(`The source says ${wrongCourt}`);
      expect(wrong.reason).toMatch(/^The brief gives the court as \S+/);
      // A wrong year still fails everywhere.
      expect(metadataCheck(outer!, source("Doe v. Roe", "2005", rightCourt)).outcome).toBe("fail");
      // The nested citation has its own parenthetical: its own year (1803), and the outer court is not its.
      expect(inner!.year).toBe("1803");
      expect(metadataCheck(inner!, source("Smith v. Jones", "1803", "Supreme Court of the United States")).outcome).toBe("pass");
      expect(metadataCheck(inner!, source("Smith v. Jones", "1998", "Supreme Court of the United States")).outcome).toBe("fail");
    });
  });

  const SCOTUS = "Supreme Court of the United States";

  it("a pair: both names pass, each with its own year", async () => {
    const [roe, doe] = await run(entry("and Doe v. Bolton"));
    expect(roe!.year).toBe("1973");
    expect(doe!.year).toBe("1973");
    expect(metadataCheck(roe!, source("Roe v. Wade", "1973", SCOTUS)).outcome).toBe("pass");
    // The extractor gave the second the first's defendant ("Wade"); the text before it says Doe v. Bolton.
    expect(metadataCheck(doe!, source("Doe v. Bolton", "1973", SCOTUS)).outcome).toBe("pass");
    expect(metadataCheck(doe!, source("Doe v. Wade", "1973", SCOTUS)).outcome).toBe("fail");
    expect(metadataCheck(doe!, source("Roe v. Wade", "1973", SCOTUS)).outcome).toBe("fail");
  });

  it("Brown (1954) and Plessy (1896): each citation's year is its own", async () => {
    for (const needle of ["and Plessy", "overruling Plessy"]) {
      const [brown, plessy] = await run(entry(needle));
      expect([brown!.year, plessy!.year], needle).toEqual(["1954", "1896"]);
      expect(metadataCheck(brown!, source("Brown v. Board of Education", "1954", SCOTUS)).outcome).toBe("pass");
      expect(metadataCheck(plessy!, source("Plessy v. Ferguson", "1896", SCOTUS)).outcome).toBe("pass");
      expect(metadataCheck(brown!, source("Brown v. Board of Education", "1896", SCOTUS)).outcome).toBe("fail");
      expect(metadataCheck(plessy!, source("Plessy v. Ferguson", "1954", SCOTUS)).outcome).toBe("fail");
    }
  });

  it("a first citation with no parenthetical before a second with one gets no year or court", async () => {
    const [first, second] = await run(entry("Smith v. Jones, 1 U.S. 1, and Doe"));
    expect(first!.year).toBeUndefined();
    expect(first!.court).toBeUndefined();
    expect(first!.courtText).toBeUndefined();
    expect(second!.year).toBe("1991");
    // Not comparable, so not a mismatch: the name still decides.
    expect(metadataCheck(first!, source("Smith v. Jones", "1803", NDNY)).outcome).toBe("pass");
  });

  it("a parallel cite shares the parenthetical of the cite after it", async () => {
    const [first, second] = await run(entry("74 S. Ct. 686"));
    expect(first!.year).toBe("1954");
    expect(second!.year).toBe("1954");
    expect(metadataCheck(first!, source("Brown v. Board of Education", "1955", SCOTUS)).outcome).toBe("fail");
  });

  it("(en banc) and (per curiam) leave the court and year alone", async () => {
    for (const needle of ["(en banc).", "(per curiam)."]) {
      const [c] = await run(entry(needle));
      expect([c!.year, c!.court], needle).toEqual(["1998", "ca9"]);
    }
    const [banc, inner] = await run(entry("(en banc) (quoting"));
    expect([banc!.year, banc!.court]).toEqual(["1998", "ca9"]);
    expect(inner!.year).toBe("1803");
  });
});

describe("a signal citation's own explanation is its claim (seen live, 2027-01-02)", () => {
  const TEXT =
    "A complaint must state a claim to relief that is plausible on its face. Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007). See also Roe v. Wade, 410 U.S. 113 (1973) (recognizing a constitutional right to abortion); Ashcroft v. Iqbal, 556 U.S. 662, 678 (2009) (quoting Twombly, 550 U.S. at 570).";
  // What the extractor returned for TEXT (services/verify, 2027-01-01).
  const cite = (id: string, rawText: string, fullText: string, pinCite: string | undefined, parenthetical: string | undefined): FoundCitationRaw => {
    const [volume, reporter, page] = rawText.split(/ (U\.S\.) /) as [string, string, string];
    const start = TEXT.indexOf(fullText);
    const at = TEXT.indexOf(rawText, start);
    return {
      id,
      type: "case",
      rawText,
      normalized: rawText,
      span: { start: at, end: at + rawText.length },
      fullSpan: { start, end: start + fullText.length },
      fullText,
      volume,
      reporter,
      page,
      pinCite,
      year: /\((\d{4})\)/.exec(fullText)![1],
      court: "scotus",
      plaintiff: fullText.split(" v. ")[0],
      defendant: fullText.split(" v. ")[1]!.split(",")[0],
      parenthetical,
    } as FoundCitationRaw;
  };
  const citations = [
    cite("c0", "550 U.S. 544", "Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007)", "570", undefined),
    cite("c1", "410 U.S. 113", "Roe v. Wade, 410 U.S. 113 (1973) (recognizing a constitutional right to abortion)", undefined, "recognizing a constitutional right to abortion"),
    cite("c2", "556 U.S. 662", "Ashcroft v. Iqbal, 556 U.S. 662, 678 (2009) (quoting Twombly, 550 U.S. at 570)", "678", "quoting Twombly, 550 U.S. at 570"),
  ];

  it("Roe is judged on its own explanation; Twombly keeps its sentence; a (quoting ...) note is not a claim", async () => {
    const found = await run({ leadIn: "(paren)", text: TEXT, citations });
    const claim = (name: string) => found.find((c) => c.fullText.includes(name))!.proposition;
    expect(claim("Twombly")).toBe("A complaint must state a claim to relief that is plausible on its face.");
    expect(claim("Roe")).toBe("recognizing a constitutional right to abortion");
    expect(claim("Iqbal")).toContain("A complaint must state a claim to relief that is plausible on its face.");
  });

  it("a citation right after its own sentence keeps that sentence, explanation or not", async () => {
    const text = "Abortion was once held to be a constitutional right. Roe v. Wade, 410 U.S. 113 (1973) (recognizing a constitutional right to abortion).";
    const start = text.indexOf("Roe");
    const only = { ...citations[1]!, span: { start: text.indexOf("410"), end: text.indexOf("410") + 12 }, fullSpan: { start, end: text.length - 1 } };
    const found = await run({ leadIn: "(paren)", text, citations: [only] });
    expect(found[0]!.proposition).toBe("Abortion was once held to be a constitutional right.");
  });
});
