import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { metadataCheck } from "../src/citecheck/checks";
import { findCitations } from "../src/citecheck/find";
import type { ResolvedCase } from "../src/citecheck/lookup";
import type { FoundCitationRaw, VerifyClient } from "../src/citecheck/types";

/**
 * What the extractor (eyecite, through the verify service) really returned for each sentence, captured by
 * running it locally on "The rule is clear. <lead-in> Roe v. Wade, 410 U.S. 113 (1973), supports this." and
 * a few other shapes. The names were not written by hand: eyecite runs most lead-in words into the plaintiff
 * ("Compare Roe", "Following Roe", "Because  Roe") and cuts some others cleanly.
 */
interface Entry {
  leadIn: string;
  text: string;
  citations: FoundCitationRaw[];
}
const ENTRIES = JSON.parse(readFileSync(new URL("./eyecite/lead-ins.json", import.meta.url), "utf8")) as Entry[];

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

/**
 * Lead-ins added for R43. The name shown to the user (`caseName`) is still read with the lead-in lists and may
 * keep one of these words; the pass or fail decision does not use the lists, so these are asserted on the
 * check only.
 */
const CHECK_ONLY = new Set([
  "Petitioner in", "Respondent in", "Petitioners in", "Respondents in", "Appellant in", "Appellee in",
  "The Board in", "The Commission in", "The Agency in", "Cited in", "Followed in", "Vacated in", "Rev'd in",
  "Overruled in", "Distinguished in", "Quoted in", "Discussed in", "Approved in", "Adopted in",
  "Reaffirmed in", "Noting", "Similar to", "Analogous to", "Akin to",
]);

const run = async (e: Entry) => (await findCitations(e.text, stub(e.citations))).filter((c) => c.authorityKind === "case");
const single = ENTRIES.filter((e) => !["(multi)", "(other)", "(paren)"].includes(e.leadIn));
const entry = (text: string) => ENTRIES.find((e) => e.text.includes(text))!;

describe("lead-in words the extractor runs into a case name (R41a)", () => {
  it("covers at least 100 lead-in phrases, taken from the extractor itself", () => {
    expect(single.length).toBeGreaterThanOrEqual(100);
    // Real extractor output: some lead-ins are run into the plaintiff, others are not.
    const runIn = single.filter((e) => /^(?:Compare|Accord|Contra|But|Following|Under|Per|Thus|Because|Since|Like)$/.test(e.leadIn));
    expect(runIn.length).toBeGreaterThanOrEqual(10);
    for (const e of runIn) {
      expect(e.citations[0]!.plaintiff, e.leadIn).toMatch(/\bRoe$/);
      expect(e.citations[0]!.plaintiff, e.leadIn).not.toBe("Roe");
    }
  });

  it.each(single.map((e) => [e.leadIn || "(none)", e] as const))(
    "%s Roe v. Wade: the name is Roe v. Wade and the metadata check passes",
    async (_leadIn, e) => {
      const [c] = await run(e);
      if (!CHECK_ONLY.has(e.leadIn)) expect(c!.caseName).toBe("Roe v. Wade");
      expect(metadataCheck(c!, source("Roe v. Wade")).outcome).toBe("pass");
      // R43: the lead-in is never what decides it; a different case still fails, in either party.
      expect(metadataCheck(c!, source("Doe v. Wade")).outcome).toBe("fail");
      expect(metadataCheck(c!, source("Roe v. Bolton")).outcome).toBe("fail");
      // The citation's span starts at the plaintiff, not at the lead-in.
      if (!CHECK_ONLY.has(e.leadIn)) expect(e.text.slice(c!.fullSpan.start).startsWith("Roe v. Wade")).toBe(true);
    },
  );

  it("two citations in one sentence: both names are right", async () => {
    const cases: Array<[string, string[]]> = [
      ["Following Smith v. Jones", ["Smith v. Jones", "Roe v. Wade"]],
      ["Compare Roe v. Wade, 410 U.S. 113 (1973), with Dobbs", ["Roe v. Wade", "Dobbs v. Jackson Women's Health Organization"]],
      ["See Smith v. Jones", ["Smith v. Jones", "Roe v. Wade"]],
      ["Accord Smith v. Jones", ["Smith v. Jones", "Roe v. Wade"]],
      ["But see Smith v. Jones", ["Smith v. Jones", "Roe v. Wade"]],
    ];
    for (const [needle, names] of cases) {
      const found = await run(entry(needle));
      expect(found.map((c) => c.caseName), needle).toEqual(names);
      found.forEach((c, i) => expect(metadataCheck(c, source(names[i]!)).outcome, `${needle} #${i}`).toBe("pass"));
    }
  });

  it("an apostrophe cut with a comma after it: Mr. Gatti's, Inc. v. Smith", async () => {
    const [c] = await run(entry("Gatti"));
    expect(c!.caseName).toBe("Mr. Gatti's, Inc. v. Smith");
    expect(metadataCheck(c!, source("Mr. Gatti's, Inc. v. Smith")).outcome).toBe("pass");
    expect(metadataCheck(c!, source("Gatti's, Inc. v. Smith")).outcome).toBe("pass");
  });

  describe("negatives", () => {
    it("a lead-in is dropped, but a wrong name still fails: Compare Doe v. Wade against Roe v. Wade", async () => {
      const [c] = await run(entry("Compare Doe"));
      expect(c!.caseName).toBe("Doe v. Wade");
      expect(metadataCheck(c!, source("Roe v. Wade")).outcome).toBe("fail");
      expect(metadataCheck(c!, source("Doe v. Wade")).outcome).toBe("pass");
      const [d] = await run(entry("Following Doe"));
      expect(d!.caseName).toBe("Doe v. Roe");
      expect(metadataCheck(d!, source("Roe v. Wade")).outcome).toBe("fail");
    });

    it("Bank in Illinois v. Smith keeps its name: no role noun, so not an opener", async () => {
      const [c] = await run(entry("Bank in Illinois"));
      expect(c!.caseName).toBe("Bank in Illinois v. Smith");
      expect(metadataCheck(c!, source("Bank in Illinois v. Smith")).outcome).toBe("pass");
    });

    it("a one-word plaintiff is never emptied", async () => {
      const [c] = await run(entry("Compare v. Wade"));
      expect(c!.caseName).toBe("Compare v. Wade");
    });

    it("a name that begins with an -ing word, or a function word, is not left as nothing", async () => {
      const [reading] = await run(entry("Reading Co."));
      expect(reading!.caseName).toBe("Reading Co. v. Brown");
      const [sterling] = await run(entry("Sterling Drug"));
      expect(sterling!.caseName).toMatch(/Drug Inc\. v\. Smith$/);
      expect(metadataCheck(sterling!, source("Sterling Drug Inc. v. Smith")).outcome).toBe("pass");
    });
  });
});
