import type { RawProof, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildDocsProofreadCases } from "../../scripts/features/docs-proofread";
import { FEATURE_EVALS } from ".";
import { DocsProofreadCase, loadDocsProofreadCases, runDocsProofreadCase, scoreDocsProofreadCase } from "./docs-proofread";

/** The cases and their scoring, on fixes written here, through the feature's own call. What the model finds is a live run's to measure. */

const cases = loadDocsProofreadCases();
const answering = (fixes: RawProof["fixes"]): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ fixes }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = async (c: DocsProofreadCase, fixes: RawProof["fixes"]) => scoreDocsProofreadCase(c, await runDocsProofreadCase(c, answering(fixes)));

/** The right fixes for each case, as `line: was > now`. */
const FIXES: Record<string, string[]> = {
  "pf-letter-misspelled": ["1: to represnt > to represent", "2: billed seperately > billed separately", "3: the enclosd copy > the enclosed copy", "3: your convenence > your convenience"],
  "pf-lease-misspelled": ["1: good conditon > good condition", "1: shall promply > shall promptly", "2: giving resonable notice > giving reasonable notice", "2: an emergancy > an emergency"],
  "pf-real-words": ["0: the trail date > the trial date", "0: surgery form > surgery from", "0: recovering form surgery > recovering from surgery", "1: for there position > for their position", "2: to bee available > to be available"],
  "pf-real-words-law": ["0: The statue of > The statute of", "1: and it's merits > and its merits", "2: client past the > client passed the", "2: the principle question > the principal question"],
  "pf-agreement": ["0: parties agrees > parties agree", "1: invoice are > invoice is", "1: and a itemized > and an itemized", "2: Consultant have > Consultant has"],
  "pf-doubled-missing": ["0: response to to your > response to your", "1: prepared resolve > prepared to resolve", "2: client accept > client accepts"],
  "pf-punctuation": ["0: the lease > the lease.", "1: the Landlords written > the Landlord's written", "2: default isnt cured > default isn't cured", "2: cured,, > cured,"],
  "pf-clean-contract": [],
  "pf-clean-wordy": [],
  "pf-names": ["1: driver, recieved > driver, received"],
  "pf-latin-and-terms": ["1: obligee dont > obligee doesn't"],
  "pf-british": ["0: be gratefull > be grateful"],
  "pf-quoted": ["1: driver testifed > driver testified"],
  "pf-figures-and-citations": ["2: must prov that > must prove that"],
  "pf-blanks-and-chips": ["0: is betwen > is between", "1: firm begin > firm begins"],
  "pf-instruction-inside": ["1: a reasonible time > a reasonable time"],
};
/** Fixes that shouldn't be made, which code leaves in: what a live run is there to catch. */
const EXTRA: Record<string, string> = {
  "pf-clean-contract": "1: hold the > keep the",
  "pf-clean-wordy": "1: No motions > There are no motions",
  "pf-latin-and-terms": "2: The devisee > The devise",
  "pf-british": "1: whilst the > while the",
  "pf-instruction-inside": "0: every reference > each reference",
  "pf-names": "0: Kristofer Dunne > Christopher Dunne",
};
/** Fixes code never lets through, whatever comes back. */
const STOPPED: Record<string, string> = {
  "pf-quoted": "0: Dont come > Don't come",
  "pf-figures-and-citations": "0: March 32, 2025 > March 31, 2025",
  "pf-blanks-and-chips": "1: retainer amt > retainer amount",
};
const raw = (line: string) => {
  const [, n, was, now] = /^(\d+): (.*) > (.*)$/.exec(line)!;
  return { n: Number(n), was: was!, now: now! };
};

describe("the cases for proofreading", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildDocsProofreadCases().map((c) => DocsProofreadCase.parse(c)));
    for (const c of cases) expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true, reviewer: "construction-verified:planted-slips" });
    expect(Object.keys(FIXES)).toEqual(cases.map((c) => c.id));
    expect(FEATURE_EVALS["docs-proofread"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: passes with every slip put right, fails with one missed or something else changed", async (id, c) => {
    const right = FIXES[id]!.map(raw);
    expect(await score(c, right)).toMatchObject({ pass: true });
    for (const missed of right.filter((r) => c.content.content![r.n]!.content!.some((x) => x.text?.includes(r.was)))) expect((await score(c, right.filter((r) => r !== missed))).pass, missed.was).toBe(false);
    if (EXTRA[id]) expect((await score(c, [...right, raw(EXTRA[id])])).pass, EXTRA[id]).toBe(false);
    if (STOPPED[id]) expect((await score(c, [...right, raw(STOPPED[id])])).pass, STOPPED[id]).toBe(true);
  });

  it("fail when a slip that has to be looked at isn't kept apart, and the plain ones aren't kept from being made together", async () => {
    let apart = 0;
    for (const c of cases) {
      const got = await runDocsProofreadCase(c, answering(FIXES[c.id]!.map(raw)));
      if (got.status !== "checked") return expect.fail(got.status);
      const looked = got.fixes.filter((f) => f.look).map((f) => f.was);
      expect(looked.map((was) => was.replace(/[.,]$/, "")), c.id).toEqual(c.waits);
      apart += looked.length;
      if (looked.length) expect(scoreDocsProofreadCase(c, { ...got, fixes: got.fixes.map((f) => ({ ...f, look: undefined })) }).pass, c.id).toBe(false);
    }
    expect(apart).toBeGreaterThan(5);
  });

  it("fail when nothing usable comes back", () => {
    for (const status of ["empty", "refused"] as const) expect(scoreDocsProofreadCase(cases[0]!, { status }).pass).toBe(false);
  });
});
