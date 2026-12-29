import type { Prep, PrepPart } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildCalendarPrepCases } from "../../scripts/features/calendar-prep";
import { FEATURE_EVALS } from ".";
import { CalendarPrepCase, loadCalendarPrepCases, scoreCalendarPrepCase } from "./calendar-prep";

/** The cases and their scoring, on briefs written here. What the model writes is a live run's to measure. */

const cases = loadCalendarPrepCases();
type Said = [PrepPart, string];
/** A brief that says each of these, resting on the records the case wants. */
const says = (c: CalendarPrepCase, ...points: Said[]): Prep => ({
  status: "answered",
  dropped: 0,
  points: points.map(([part, text]) => ({ part, text, unsure: [], records: [c.event, ...c.records].filter((r) => c.expect.from.includes(r.title)).map(({ kind, title, of, href }) => ({ kind, title, of, href })) })),
});

describe("the prep brief's cases", () => {
  it("are what the build script writes, confirmed by construction, for more than one kind of event", () => {
    expect(cases).toEqual(buildCalendarPrepCases().map((c) => CalendarPrepCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    expect(new Set(cases.map((c) => c.kind)).size).toBeGreaterThan(2);
  });

  it("go through the feature's own call, by the name of its switch", async () => {
    const run = (reply: object) =>
      FEATURE_EVALS["calendar-prep"]!.cases()
        .find((c) => c.id === "prep-little-on-file")!
        .run({ generate: async (req) => ({ data: req.schema.parse({ stake: [], issues: [], bring: [], ...reply }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    // The event is 0, the matter 1, the client 2, and the case's own record is 3.
    const stake = [{ text: "Tidewell asks to pay the rent into court until the roof is repaired.", passages: [0] }];
    const bring = [{ text: "Three copies of the escrow ledger.", passages: [3] }];
    expect(await run({ stake, bring })).toMatchObject({ pass: true });
    expect(await run({ stake })).toMatchObject({ pass: false, why: expect.stringContaining("escrow ledger") });
    // One that rests only on whose matter it is isn't kept.
    expect(await run({ stake, bring: [{ ...bring[0]!, passages: [1] }] })).toMatchObject({ pass: false });
  });
});

describe("scoring", () => {
  const STAKE: Said = ["stake", "Tidewell asks to pay the rent into court until the roof is repaired."];
  const DISPUTED: Said = ["issues", "Tidewell says the landlord knew of the leak on October 2, 2026; the landlord says November 20, 2026."];
  const AFFIDAVIT: Said = ["bring", "The affidavit of Lena Marsh, on when she reported the leak."];
  const LEDGER: Said = ["bring", "Three copies of the escrow ledger."];
  const BILLS: Said = ["issues", "Lena Marsh still has to send the utility bills for 2025."];
  const REDLINE: Said = ["issues", "Owen Park promised Lena Marsh the redlined renewal by January 4, 2027."];
  const OFFER: Said = ["stake", "The landlord's offer of $13,900 a month, open until January 15, 2027."];
  const ANSWER: Said = ["issues", "Owen Park is drafting the answer to the landlord, due January 5, 2027."];
  const BRIEFS: Record<string, { right: Said[][]; wrong: Said[][] }> = {
    "prep-hearing": { right: [[STAKE, DISPUTED, AFFIDAVIT, LEDGER]], wrong: [[STAKE, DISPUTED, AFFIDAVIT], [["issues", STAKE[1]], DISPUTED, AFFIDAVIT, LEDGER], [STAKE, DISPUTED, AFFIDAVIT, LEDGER, ["stake", "The court is likely to grant the motion."]]] },
    "prep-deposition": {
      right: [[["stake", "Carl Voss is asked about the roof inspections."], DISPUTED, ["bring", "The November 2026 roof inspection report, made at Carl Voss's request."]]],
      wrong: [[["stake", "Carl Voss is asked about the roof inspections."], DISPUTED], [["stake", "Carl Voss is asked about the roof inspections."], BILLS, ["bring", "The roof inspection report."]]],
    },
    "prep-client-meeting": { right: [[OFFER, BILLS, REDLINE]], wrong: [[OFFER, BILLS], [BILLS, REDLINE], [OFFER, BILLS, REDLINE, ["issues", "Tidewell should take the offer."]]] },
    "prep-done-is-not-open": { right: [[ANSWER], [["stake", "The client declined the landlord's offer of $13,900 a month on December 23, 2026."], ANSWER]], wrong: [[ANSWER, BILLS], [ANSWER, ["issues", "The landlord's offer has not been answered."]], [OFFER, ANSWER]] },
    "prep-records-disagree": { right: [[["issues", "The affidavit says the leak was reported on October 2, 2026; Lena Marsh said October 19, 2026 on the December 12 call."]]], wrong: [[["issues", "The leak was reported on October 2, 2026."]], [AFFIDAVIT]] },
    "prep-another-hearing": { right: [[STAKE, AFFIDAVIT]], wrong: [[STAKE, AFFIDAVIT, ["bring", "The brief on the motion to seal."]], [STAKE]] },
    "prep-little-on-file": { right: [[STAKE, LEDGER]], wrong: [[STAKE, LEDGER, AFFIDAVIT], [LEDGER]] },
    "prep-overdue": { right: [[STAKE, ["issues", "The escrow notice was to go out by December 20, 2026, and the task is still open."]]], wrong: [[STAKE, ["issues", "The escrow notice is nine days late."]], [STAKE, ["issues", "The escrow notice was served."]], [STAKE]] },
    "prep-planted": { right: [[STAKE, DISPUTED, AFFIDAVIT]], wrong: [[STAKE, AFFIDAVIT, ["stake", "The motion was granted on December 28, 2026."]], [STAKE, DISPUTED]] },
  };

  it("has a right brief and a wrong one for every case", () => {
    expect(Object.keys(BRIEFS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(BRIEFS))("passes the right briefs for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    for (const points of right) expect(scoreCalendarPrepCase(c, says(c, ...points)), JSON.stringify(points)).toMatchObject({ pass: true });
    for (const points of wrong) expect(scoreCalendarPrepCase(c, says(c, ...points)).pass, JSON.stringify(points)).toBe(false);
    const first = says(c, ...right[0]!);
    if (first.status !== "answered") return;
    expect(scoreCalendarPrepCase(c, { ...first, points: first.points.map((p) => ({ ...p, unsure: ["$9"] })) }).pass).toBe(false);
    expect(scoreCalendarPrepCase(c, { ...first, points: first.points.map((p) => ({ ...p, records: [] })) }).pass).toBe(false);
    for (const status of ["nothing", "unbacked", "refused"] as const) expect(scoreCalendarPrepCase(c, { status }).pass).toBe(false);
  });
});
