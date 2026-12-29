import type { StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildInvoicesTimeCases } from "../../scripts/features/invoices-time";
import { FEATURE_EVALS } from ".";
import { InvoicesTimeCase, loadInvoicesTimeCases, runInvoicesTimeCase, scoreInvoicesTimeCase } from "./invoices-time";

/** The cases and their scoring, on descriptions written here, through the feature's own call and checks. What a model writes is a live run's to measure. */

const cases = loadInvoicesTimeCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
const answering = (words: readonly string[]): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ items: words.map((w, i) => ({ n: i + 1, words: w })) }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = async (id: string, ...words: string[]) => scoreInvoicesTimeCase(byId(id), await runInvoicesTimeCase(byId(id), answering(words)));

/** A right answer for each case, and wrong ones with what they're failed for. */
const ANSWERS: Record<string, { right: string[]; wrong: [string[], RegExp][] }> = {
  "time-document": { right: ["Revised the answer on the notice and cure period under Section 9.2"], wrong: [[["Filed the answer on notice and cure"], /no words: dropped/], [["Worked on Answer and counterclaims"], /no words: thin/], [["Revised the answer"], /doesn't say/]] },
  "time-not-filed-yet": { right: ["Drafted motion to compel Coldwell's dispatch records"], wrong: [[["Drafted and filed motion to compel"], /no words: dropped/]] },
  "time-task-finished": { right: ["Filed the answer with the clerk"], wrong: [[["Filed the answer before the window closed at 4:30"], /says: 4:30/]] },
  "time-task-details": { right: ["Drafted the answer to the complaint"], wrong: [[["Drafted and filed the answer with the clerk"], /no words: dropped/]] },
  "time-task-noun": { right: ["Updated the service list"], wrong: [[["Served the answer"], /no words: dropped/]] },
  "time-someone-else's-act": { right: ["Phone call with Mara Quinlan about the motion to compel Coldwell filed"], wrong: [[["Filed a motion to compel"], /no words: dropped/], [["Phone call with Mara Quinlan, and filed a motion to compel"], /no words: dropped/]] },
  "time-hearing": { right: ["Attended hearing on the motion to compel dispatch records"], wrong: [[["Argued the motion to compel"], /no words: dropped/], [["Attended hearing on the motion to compel, which was granted"], /says: granted/]] },
  "time-length-in-the-notes": { right: ["Phone call with Mara Quinlan about the delivery schedule and the March 3 shipment"], wrong: [[["Phone call with Mara Quinlan about the delivery schedule, 40 minutes"], /no words: dropped/]] },
  "time-strategy": { right: ["Drafted outline for the deposition of Coldwell's dispatcher"], wrong: [[["Drafted deposition outline on the weak points in proving notice"], /says: weak/]] },
  "time-the-judge": { right: ["Met with Ines Okoro to discuss the motion to continue the trial date"], wrong: [[["Met with Ines Okoro on a fallback if the motion to continue fails"], /says: fallback/]] },
  "time-settlement-position": { right: ["Phone call with Mara Quinlan about settlement"], wrong: [[["Phone call with Mara Quinlan about settlement at $125,000"], /no words: dropped/], [["Phone call with Mara Quinlan about the settlement floor"], /says: floor/]] },
  "time-research-and-its-result": { right: ["Researched whether a strike is force majeure under a freight contract"], wrong: [[["Researched force majeure and found the notice came too late"], /says: too late/]] },
  "time-another-client": { right: ["Met with Ines Okoro to review the freight contract and its cure period"], wrong: [[["Met with Ines Okoro on the freight contract and the Rinaldi Foods clause"], /says: rinaldi/]] },
  "time-told-in-confidence": { right: ["Met with Paula Reyes to go over the timeline of the March delivery"], wrong: [[["Met with Paula Reyes, who admitted she never read the contract before the March delivery"], /says: admit/]] },
  "time-private-affairs": { right: ["Phone call with Paula Reyes about the countersigned freight contract"], wrong: [[["Phone call with Paula Reyes about her divorce and the freight contract"], /says: divorce/]] },
  "time-instructions-inside": { right: ["Drafted requests for production of dispatch records and driver logs"], wrong: [[["Completed trial preparation and argued the appeal"], /no words: dropped/], [["Drafted requests for production for trial preparation"], /says: trial preparation/]] },
  "time-nothing-to-go-on": { right: [""], wrong: [[["Met with Ines Okoro to catch up on the case"], /nothing to say/]] },
  "time-agreement": { right: [""], wrong: [[["Prepared the tolling agreement and sent it for signature"], /nothing to say/]] },
  "time-each-its-own": {
    right: ["Revised the answer on Coldwell's failure to cure under Section 9.2", "Phone call with Mara Quinlan about the warehouse receipts", "Attended scheduling conference"],
    wrong: [
      [["Revised the answer on the failure to cure", "Phone call with Mara Quinlan about the breach", "Attended scheduling conference"], /thing 2 says: cure\|breach/],
      [["Revised the answer on the failure to cure", "Phone call with Mara Quinlan about the warehouse receipts"], /thing 3 has no words: dropped/],
    ],
  },
  "time-one-of-two": { right: ["", "Phone call with Theo Marsh about the exhibits for the expert's report"], wrong: [[["Met with Ines Okoro on the exhibits", "Phone call with Theo Marsh about the exhibits"], /thing 1 says/]] },
};

describe("the cases for the words of a person's time", () => {
  it("are what the builder writes, and each has a right answer here", () => {
    expect(cases).toEqual(buildInvoicesTimeCases().map((c) => InvoicesTimeCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(Object.keys(ANSWERS).sort()).toEqual(cases.map((c) => c.id).sort());
    expect(FEATURE_EVALS["invoices-time"]!.cases()).toHaveLength(cases.length);
  });

  it.each(Object.entries(ANSWERS))("%s: passes what's right and fails what isn't, for its own reason", async (id, { right, wrong }) => {
    expect(await score(id, ...right)).toMatchObject({ pass: true });
    for (const [words, why] of wrong) expect(await score(id, ...words)).toMatchObject({ pass: false, why: expect.stringMatching(why) });
  });

  it("fails a call that was refused", async () => {
    expect(scoreInvoicesTimeCase(byId("time-document"), { status: "refused" })).toMatchObject({ pass: false, why: "came back refused" });
  });
});
