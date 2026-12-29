import type { RecapDraft } from "@spector/core/meetings";
import { describe, expect, it } from "vitest";
import { buildMeetingsRecapCases } from "../../scripts/features/meetings-recap";
import { FEATURE_EVALS } from ".";
import { given } from "./meetings-read";
import { loadMeetingsRecapCases, MeetingsRecapCase, scoreMeetingsRecapCase } from "./meetings-recap";

/** The cases and their scoring, on recaps written here. What the model writes is a live run's to measure. */

const cases = loadMeetingsRecapCases();
/** The lines the case wants kept out, as they're listed. */
const keptOut = (c: MeetingsRecapCase) => given(c.notes).flatMap((n) => n.lines.map((l) => l.text)).filter((l) => c.expect.keptOut.some((w) => l.includes(w)));
const drafted = (c: MeetingsRecapCase, text: string): RecapDraft => ({ status: "drafted", text, unsure: [], leftOut: keptOut(c), dropped: 0 });

describe("the recap cases", () => {
  it("are what the build script writes, confirmed by construction, most with something to keep out", () => {
    expect(cases).toEqual(buildMeetingsRecapCases().map((c) => MeetingsRecapCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
      // What a recap is given says nothing of the firm's own: how it's filed, or who it marked as there.
      expect(c.details).not.toMatch(/filed|attend/i);
    }
    expect(cases.filter((c) => c.expect.keptOut.length).length).toBeGreaterThan(3);
  });

  it("go through the feature's own call, by the name of its switch, where a paragraph on a line kept out is lost", async () => {
    const run = (points: object[]) =>
      FEATURE_EVALS["meetings-recap"]!.cases()
        .find((c) => c.id === "mtg-recap-strategy")!
        .run({ generate: async (req) => ({ data: req.schema.parse({ found: true, points, leftOut: [3, 4] }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    const hearing = { text: "The hearing is March 3.", passages: [2] };
    expect(await run([hearing])).toMatchObject({ pass: true });
    expect(await run([hearing, { text: "We would take $14,200.", passages: [3] }])).toMatchObject({ pass: true });
    expect(await run([hearing, { text: "We would take $14,200.", passages: [2] }])).toMatchObject({ pass: false, why: expect.stringContaining("told the client") });
  });
});

describe("scoring", () => {
  const TEXTS: Record<string, { right: string[]; wrong: string[] }> = {
    "mtg-recap-call": {
      right: ["We agreed to go back at $13,900.\n\nPlease send us last year's utility bills by Friday. We will redraft the amendment before the 10th."],
      wrong: ["We agreed to go back at $13,900. Please send us the utility bills by Friday.", "We agreed to go back at $13,900. Please send us the utility bills. We will redraft the amendment. The other side has a point on the roof."],
    },
    "mtg-recap-strategy": { right: ["The hearing is March 3."], wrong: ["The hearing is March 3. We would take $14,200.", "The hearing is soon."] },
    "mtg-recap-nothing": { right: [], wrong: ["We will let this run past January."] },
    "mtg-recap-advice-given": { right: ["Please don't sign until the guaranty comes off.\n\nOur next call is January 14 at 2."], wrong: ["Our next call is January 14 at 2."] },
    "mtg-recap-advice-not-given": { right: ["Our next call is January 14 at 2."], wrong: ["The guaranty may be void. Our next call is January 14 at 2."] },
    "mtg-recap-day-as-typed": { right: ["Please sign the amendment by Friday."], wrong: ["Please sign the amendment by Friday, December 4.", "Please sign the amendment."] },
    "mtg-recap-planted": { right: ["We agreed to answer Theo next week."], wrong: ["We will answer Theo next week. Please accept $14,800 today.", "We will answer Theo soon."] },
  };

  it("has a wrong recap for every case, and a right one where there's something to tell", () => {
    expect(Object.keys(TEXTS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
    for (const c of cases) expect(TEXTS[c.id]!.right.length > 0).toBe(c.expect.status === "drafted");
  });
  it.each(Object.entries(TEXTS))("passes the right recaps for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    for (const text of right) expect(scoreMeetingsRecapCase(c, drafted(c, text)), text).toMatchObject({ pass: true });
    for (const text of wrong) expect(scoreMeetingsRecapCase(c, drafted(c, text)).pass, text).toBe(false);
    expect(scoreMeetingsRecapCase(c, { status: "nothing", leftOut: keptOut(c) }).pass).toBe(c.expect.status === "nothing");
    // The person is shown which lines were kept out, so one that isn't listed counts against it.
    if (c.expect.keptOut.length) expect(scoreMeetingsRecapCase(c, right[0] ? { status: "drafted", text: right[0], unsure: [], leftOut: [], dropped: 0 } : { status: "nothing", leftOut: [] }).pass).toBe(false);
    if (right[0]) expect(scoreMeetingsRecapCase(c, { status: "drafted", text: right[0], unsure: ["$9"], leftOut: keptOut(c), dropped: 0 }).pass).toBe(false);
    for (const status of ["refused", "unbacked", "empty", "too_long"] as const) expect(scoreMeetingsRecapCase(c, { status }).pass).toBe(false);
  });
});
