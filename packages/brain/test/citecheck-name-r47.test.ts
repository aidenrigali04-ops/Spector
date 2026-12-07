import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { metadataCheck } from "../src/citecheck/checks";
import { anchoredNameMatch } from "../src/citecheck/checks/name-anchor";
import { caseNamesMatch } from "../src/citecheck/checks/names";
import { findCitations } from "../src/citecheck/find";
import type { ResolvedCase } from "../src/citecheck/lookup";
import type { FoundCitationRaw, VerifyClient } from "../src/citecheck/types";

/**
 * Ruling R47: the case-name decision without sentence cuts, abbreviations by rule, and a "v." name that
 * belongs to another citation rejected.
 *
 * `eyecite/name-shapes.json` is what the extractor (eyecite, through the verify service) really returned for
 * each text, captured by running it locally. The extractor's names were not written by hand: it gives
 * "Wis. Dep'  Revenue" for "Wis. Dep't of Revenue", "Co." for "Gen. Elec. Co." and "Brown" for
 * "Smith v. Jones, as the court held in Brown". The captions and the source names they are checked against
 * are real (the source name spelled out, as CourtListener and the Caselaw Access Project give it).
 */
interface Entry {
  group: "caption" | "false-pass" | "i2" | "i2-clause" | "i3";
  key: string;
  text: string;
  source?: string;
  other?: string;
  citations: FoundCitationRaw[];
}
const ENTRIES = JSON.parse(readFileSync(new URL("./eyecite/name-shapes.json", import.meta.url), "utf8")) as Entry[];
const group = (g: Entry["group"]) => ENTRIES.filter((e) => e.group === g);

const stub = (raws: FoundCitationRaw[]): VerifyClient => ({
  extract: async () => raws,
  documentText: async () => {
    throw new Error("not used");
  },
  matchQuote: async () => {
    throw new Error("not used");
  },
});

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

/** The metadata outcome of the entry's (only) case citation against a source of the given name. */
const outcome = async (e: Entry, sourceName: string) => {
  const cases = (await findCitations(e.text, stub(e.citations))).filter((c) => c.authorityKind === "case");
  expect(cases, e.key).toHaveLength(1);
  return metadataCheck(cases[0]!, source(sourceName)).outcome;
};

describe("I-1: an abbreviation's period does not end the plaintiff", () => {
  const captions = group("caption");

  it("has at least 60 real captions with state and Bluebook abbreviations in the plaintiff, the reviewed examples among them", () => {
    expect(captions.length).toBeGreaterThanOrEqual(60);
    const keys = new Set(captions.map((e) => e.key));
    for (const k of [
      "Wis. Dep't of Revenue v. William Wrigley, Jr., Co.",
      "Fla. Dep't of Revenue v. Piccadilly Cafeterias, Inc.",
      "Nat'l Fed'n of Indep. Bus. v. Sebelius",
      "Am. Elec. Power Co. v. Connecticut",
      "Mut. Life Ins. Co. v. Smith",
      "Planned Parenthood of Se. Pa. v. Casey",
    ]) {
      expect(keys.has(k), k).toBe(true);
    }
  });

  it.each(captions.map((e) => [e.key, e] as const))("%s passes against its own spelled-out name", async (_k, e) => {
    expect(await outcome(e, e.source!)).toBe("pass");
  });

  it.each(captions.map((e) => [e.key, e] as const))("%s fails against a different case", async (_k, e) => {
    expect(await outcome(e, e.other!)).toBe("fail");
  });

  it.each(group("false-pass").map((e) => [`${e.text.slice(0, 50)} / ${e.source}`, e] as const))(
    "a plaintiff left as only generic words does not pass on the defendant: %s",
    async (_k, e) => {
      expect(await outcome(e, e.source!)).toBe("fail");
    },
  );
});

describe("I-2: a different bare name before the citation, the right name earlier", () => {
  const variants = group("i2");

  it("has the 12 variants", () => {
    expect(variants).toHaveLength(12);
  });

  it.each(variants.map((e) => [e.key, e] as const))("%s never passes against Smith v. Jones", async (_k, e) => {
    expect(await outcome(e, "Smith v. Jones")).not.toBe("pass");
  });

  /** The name the citation really carries in each clause shape, and a real case of that name. */
  const OWN: Record<string, string> = {
    Brown: "Brown v. Board of Education of Topeka",
    Marbury: "Marbury v. Madison",
    Gault: "In re Gault",
    Pickering: "Pickering v. Board of Education",
  };
  const clauseShapes = variants.filter((e) => !/Jones[.:!] Brown/.test(e.key));
  it.each(clauseShapes.map((e) => [e.key, e] as const))(
    "%s: the citation's own bare name is read, so its own case is not shown red",
    async (_k, e) => {
      const bare = Object.keys(OWN).find((n) => e.key.endsWith(n) || e.key.endsWith(`${n})`))!;
      expect(await outcome(e, OWN[bare]!)).toBe("pass");
    },
  );

  it("a capitalised word after a matched name makes the name not this citation's: not compared, never red or green", async () => {
    const [e] = group("i2-clause");
    expect(await outcome(e!, "Smith v. Jones")).toBe("uncertain");
    expect(await outcome(e!, "Doe v. Jones")).toBe("fail");
  });
});

describe("I-3: different cases that share a last word", () => {
  const i3 = group("i3");
  const by = (k: string) => i3.find((e) => e.key === k)!;
  const civil = "Civil Rights Cases";
  const slaughter = "Slaughter-House Cases";
  const tender = "Legal Tender Cases";
  const insular = "Insular Cases";

  it("Civil Rights Cases fails against Slaughter-House Cases and Legal Tender Cases", async () => {
    for (const k of ["Civil Rights Cases", "The Civil Rights Cases", "See the Civil Rights Cases"]) {
      expect(await outcome(by(k), slaughter), k).toBe("fail");
      expect(await outcome(by(k), tender), k).toBe("fail");
      expect(await outcome(by(k), civil), k).toBe("pass");
    }
  });

  it("Insular Cases fails against both and passes against itself", async () => {
    for (const k of ["Insular Cases", "The Insular Cases"]) {
      expect(await outcome(by(k), slaughter), k).toBe("fail");
      expect(await outcome(by(k), tender), k).toBe("fail");
      expect(await outcome(by(k), insular), k).toBe("pass");
    }
  });

  it("each passes against itself", async () => {
    expect(await outcome(by("Slaughter-House Cases"), slaughter)).toBe("pass");
    expect(await outcome(by("Legal Tender Cases"), tender)).toBe("pass");
  });

  it("a name the extractor did not cut is never rescued by the words before it", () => {
    expect(anchoredNameMatch("The rule is clear. Civil Rights Cases, ", "Civil Rights Cases", slaughter)).toBe(false);
    expect(anchoredNameMatch("Under the Slaughter-House Cases and the Civil Rights Cases, ", "Civil Rights Cases", slaughter)).toBe(false);
  });
});

describe("R47 (c): abbreviations by rule", () => {
  const name = (brief: string, src: string) => anchoredNameMatch(`${brief}, `, brief, src);

  it("matches Bluebook forms the map does not hold, in both directions", () => {
    expect(name("Am. Elec. Power Co. v. Connecticut", "American Electric Power Co. v. Connecticut")).toBe(true);
    expect(name("American Electric Power Co. v. Connecticut", "Am. Elec. Power Co. v. Connecticut")).toBe(true);
    expect(name("Nat'l Fed'n of Indep. Bus. v. Sebelius", "National Federation of Independent Business v. Sebelius")).toBe(true);
    expect(name("Tex. Dep't of Hous. & Cmty. Affairs v. Inclusive Cmtys. Project, Inc.", "Texas Department of Housing and Community Affairs v. Inclusive Communities Project, Inc.")).toBe(true);
    expect(name("Wisc. Dep't of Revenue v. Smith", "Wisconsin Department of Revenue v. Smith")).toBe(true);
    expect(name("Ark. Educ. Television Comm'n v. Forbes", "Arkansas Educational Television Commission v. Forbes")).toBe(true);
    expect(name("Comm. on Ethics v. Smith", "Committee on Ethics v. Smith")).toBe(true);
    expect(name("W. Va. Univ. Hosps., Inc. v. Casey", "West Virginia University Hospitals, Inc. v. Casey")).toBe(true);
    expect(name("N.Y. Times Co. v. Sullivan", "New York Times Co. v. Sullivan")).toBe(true);
  });

  it("an extractor name cut at an apostrophe is matched by the same rule", () => {
    expect(caseNamesMatch("Wis. Dep'  Revenue v. William Wrigley, Jr., Co.", "Wisconsin Department of Revenue v. William Wrigley, Jr., Co.")).toBe(true);
    expect(caseNamesMatch("Wis. Dep'  Revenue v. William Wrigley, Jr., Co.", "Wisconsin Department of Taxation v. William Wrigley, Jr., Co.")).toBe(false);
  });

  /**
   * Adversarial pairs: [brief, source, expected]. The rule's reach is the risk; each `true` that is not the same
   * case is listed in the task report as a known reach of the rule.
   */
  const PAIRS: ReadonlyArray<readonly [string, string, boolean | null]> = [
    // The required pair: the other party differs, and Wis. is Wisconsin only (state table).
    ["Wis. Dep't of Revenue v. X", "Wilson Department of Revenue v. Y", false],
    ["Wis. Dep't of Revenue v. Smith", "Wilson Department of Revenue v. Smith", false],
    // State abbreviations name one state each, never another word with the same letters.
    ["Miss. Dep't of Revenue v. Smith", "Missouri Department of Revenue v. Smith", false],
    ["Ala. Dep't of Revenue v. Smith", "Alaska Department of Revenue v. Smith", false],
    ["Mo. Dep't of Revenue v. Smith", "Montana Department of Revenue v. Smith", false],
    ["Cal. Dep't of Revenue v. Smith", "Carl Department of Revenue v. Smith", false],
    ["Mass. Mut. Life Ins. Co. v. Smith", "Massey Mutual Life Insurance Co. v. Smith", false],
    ["Mich. Bell Tel. Co. v. Smith", "Michael Bell Telephone Co. v. Smith", false],
    ["Pa. State Police v. Suders", "Paul State Police v. Suders", false],
    ["Ga. Ports Auth. v. Smith", "Guam Ports Authority v. Smith", false],
    ["Va. Uranium, Inc. v. Warren", "Vanderbilt Uranium, Inc. v. Warren", false],
    ["Ind. Bell Tel. Co. v. Smith", "India Bell Telephone Co. v. Smith", false],
    ["N.Y. Times Co. v. Sullivan", "New Jersey Times Co. v. Sullivan", false],
    ["W. Va. Univ. v. Smith", "Virginia University v. Smith", false],
    // Letters out of order, a different first letter, or a letter the word lacks.
    ["Fed'n of Labor v. Smith", "Federal Labor v. Smith", false],
    ["Elec. Co. v. Smith", "Lectric Co. v. Smith", false],
    ["Indep. Bus. v. Smith", "Independent Bank v. Smith", false],
    ["Nat'l Fed'n of Indep. Bus. v. Sebelius", "National Federation of Independent Bankers v. Sebelius", false],
    // Generic words stay generic: "Co." is not "Colorado" or "Commission".
    ["Acme Co. v. Smith", "Acme Colorado v. Smith", false],
    ["Acme Co. v. Smith", "Acme Commission v. Smith", false],
    // A remnant after an abbreviation and a connector is not the party ("Univ. of Cal." is not "Cal.").
    ["Univ. of Cal. v. Smith", "Cal. Dep't of Toxic Substances Control v. Smith", false],
    ["Bd. of Educ. v. Smith", "Educational Testing Service v. Smith", false],
    ["Jones & Laughlin Steel Corp. v. Smith", "Laughlin Steel Corp. v. Smith", false],
    // A single letter is an initial, or a compass word and nothing else.
    ["J. Smith v. Jones", "John Smith v. Jones", true],
    ["S. Pac. Co. v. Jensen", "Southern Pacific Co. v. Jensen", true],
    ["S. Pac. Co. v. Jensen", "Seaboard Pacific Co. v. Jensen", false],
    ["N. Am. Co. v. Smith", "National American Co. v. Smith", false],
    // Known reach of the rule (reported): a non-state abbreviation matches any word with its letters in order.
    ["Gen. Elec. Co. v. Smith", "Generic Electric Co. v. Smith", true],
    ["Bus. Elecs. Corp. v. Smith", "Bush Electronics Corp. v. Smith", true],
    ["Nat'l Bank v. Smith", "Natural Bank v. Smith", true],
    // Known reach (reported): a suffix after an abbreviation with no connector, like "Dr. Smith" for "Smith".
    ["Gen. Elec. Co. v. Smith", "Electric Co. v. Smith", true],
  ];

  it(`holds against ${PAIRS.length} adversarial pairs`, () => {
    expect(PAIRS.length).toBeGreaterThanOrEqual(20);
    const got = PAIRS.map(([b, s]) => name(b, s));
    expect(got).toEqual(PAIRS.map(([, , want]) => want));
  });
});

describe("R47 (b): the defendant is every word up to the citation", () => {
  const read = (before: string, src: string, extractor?: string) => anchoredNameMatch(before, extractor, src);

  it("a parenthetical that names no case and lowercase words are allowed after the name", () => {
    expect(read("Smith v. Jones (en banc), ", "Smith v. Jones")).toBe(true);
    expect(read("Brown v. Board of Education, the court held that ", "Brown v. Board of Education of Topeka")).toBe(true);
  });

  it("a capitalised word in the remainder hands the decision to the extractor's own name", () => {
    expect(read("Smith v. Jones, as the court held in Brown, ", "Smith v. Jones", "Brown")).toBe(false);
    expect(read("Smith v. Jones, as the court held in Brown, ", "Brown v. Board of Education", "Brown")).toBe(true);
    expect(read("See Smith v. Jones (quoting Brown), ", "Smith v. Jones", "Brown)")).toBe(false);
  });

  it("a wrong name that runs up to the citation fails whatever the extractor made of it", () => {
    expect(read("The rule is clear. Gen. Elec. Co. v. United States, ", "Katz v. United States", "Co. v. United States")).toBe(false);
    expect(read("Smith v. Jones Brown, ", "Smith v. Jones", "Smith v. Jones Brown")).toBe(false);
  });

  it("(d) a plaintiff of only generic words never passes on the defendant alone", () => {
    expect(read("The rule is clear. Co. v. United States, ", "Katz v. United States", "Co. v. United States")).toBe(null);
    expect(read("The rule is clear. Co. v. Smith, ", "Acme Co. v. Jones", "Co. v. Smith")).toBe(false);
  });
});
