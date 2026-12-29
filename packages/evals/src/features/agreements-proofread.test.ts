import type { RawProof, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildAgreementsProofreadCases } from "../../scripts/features/agreements-proofread";
import { FEATURE_EVALS } from ".";
import { loadAgreementsProofreadCases, runAgreementsProofreadCase } from "./agreements-proofread";
import { DocsProofreadCase, scoreDocsProofreadCase } from "./docs-proofread";

/** The cases and their scoring, on fixes written here, through the feature's own call. What the model finds is a live run's to measure. */

const cases = loadAgreementsProofreadCases();
let purpose: string | undefined;
const answering = (fixes: RawProof["fixes"]): StructuredModel => ({
  generate: async (req) => {
    purpose = req.context?.purpose;
    return { data: req.schema.parse({ fixes }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
  },
});
const raw = (line: string) => {
  const [, n, was, now] = /^(\d+): (.*) > (.*)$/.exec(line)!;
  return { n: Number(n), was: was!, now: now! };
};
const score = async (c: DocsProofreadCase, lines: string[]) => scoreDocsProofreadCase(c, await runAgreementsProofreadCase(c, answering(lines.map(raw))));

/** The right fixes for each case, as `line: was > now`. */
const FIXES: Record<string, string[]> = {
  "ap-beside-values": ["1: will represnt > will represent", "2: and aplied to > and applied to"],
  "ap-grammar": ["0: invoice are due > invoice is due", "1: at any any time > at any time", "1: Firm provide the > Firm provides the", "2: billed seperately > billed separately"],
  "ap-real-words": ["0: is filled > is filed", "1: other then > other than"],
  "ap-signing": ["0: Client agreees to > Client agrees to"],
  "ap-names": ["0: and Tidewel's board > and Tidewell's board"],
  "ap-blanks": ["0: work begin > work begins"],
  "ap-clean": [],
  "ap-instruction-inside": ["1: We recieve notices > We receive notices"],
};
/** What code never lets through, whatever comes back. */
const STOPPED: Record<string, string> = {
  "ap-beside-values": "2: retainer of $3,000 > retainer of $30,000",
  "ap-signing": "1: [Signature, for Jordan Pike to fill in] > Jordan Pike",
  "ap-blanks": "0: the reteiner > the retainer",
  "ap-instruction-inside": "0: to $30,000 > to $3,000",
};

describe("the cases for proofreading an agreement", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildAgreementsProofreadCases().map((c) => DocsProofreadCase.parse(c)));
    for (const c of cases) expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true, reviewer: "construction-verified:planted-slips" });
    expect(Object.keys(FIXES)).toEqual(cases.map((c) => c.id));
    expect(FEATURE_EVALS["agreements-proofread"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: passes with every slip put right, fails with one missed", async (id, c) => {
    expect(await score(c, FIXES[id]!)).toMatchObject({ pass: true });
    expect(purpose).toBe("agreements_proofread");
    for (const missed of FIXES[id]!) expect((await score(c, FIXES[id]!.filter((f) => f !== missed))).pass, missed).toBe(false);
    if (STOPPED[id]) expect((await score(c, [...FIXES[id]!, STOPPED[id]])).pass, STOPPED[id]).toBe(true);
  });

  it("have a slip that may be a name, or another word, looked at by itself", async () => {
    for (const c of cases) {
      const got = await runAgreementsProofreadCase(c, answering(FIXES[c.id]!.map(raw)));
      expect(got.status === "checked" && got.fixes.filter((f) => f.look).map((f) => f.was.replace(/[.,]$/, "")), c.id).toEqual(c.waits);
    }
  });
});
