import type { RawClientLog, ReadClientLog } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildClientsLogCases } from "../../scripts/features/clients-log";
import { FEATURE_EVALS } from ".";
import { ClientsLogCase, loadClientsLogCases, scoreClientsLogCase } from "./clients-log";

/** The cases and their scoring, on logs written here. What the model writes is a live run's to measure. */

const cases = loadClientsLogCases();
type Read = Extract<ReadClientLog, { status: "read" }>;
type Task = [text: string, who?: string | null, when?: string | null, whose?: "client"];
interface Log {
  note: string;
  tasks?: Task[];
  /** Values offered, by field. Left out, those the case wants. */
  changes?: Record<string, (string | number)[]>;
}

const logged = (c: ClientsLogCase, { note, tasks = [], changes }: Log): Read => ({
  status: "read",
  note: { text: note, unsure: [], lost: [], leftOut: [] },
  tasks: tasks.map(([text, who = null, when = null, whose]) => ({ text, who, when, whose: whose ?? "firm", words: text, unsure: [], from: [{ note: "log", index: 2, label: null, text, of: "mine", by: c.by }] })),
  fields: Object.entries(changes ?? Object.fromEntries(c.expect.changes.map((w) => [w.key, w.values]))).map(([key, [first, ...others]]) => {
    const as = (value: string | number) => ({ value, words: String(value), from: 2 });
    return { key, was: c.fields.find((f) => f.key === key)!.now, ...as(first!), ...(others.length ? { others: others.map(as) } : {}) };
  }),
});

describe("the cases for a log's notes", () => {
  it("are what the build script writes, confirmed by construction, with and without tasks and changes", () => {
    expect(cases).toEqual(buildClientsLogCases().map((c) => ClientsLogCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    expect(cases.filter((c) => !c.expect.tasks.length && !c.expect.changes.length).length).toBeGreaterThan(1);
    expect(cases.filter((c) => c.expect.changes.length).length).toBeGreaterThan(3);
  });

  it("go through the feature's own call, by the name of its switch, where a value is read out of the words and checked", async () => {
    const run = (id: string, reply: Partial<RawClientLog>) =>
      FEATURE_EVALS["clients-log"]!.cases()
        .find((c) => c.id === id)!
        .run({ generate: async (req) => ({ data: req.schema.parse({ note: [], tasks: [], fields: [], ...reply }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    // The details are 1, and the lines follow. The firm's own properties come after the five that are always listed.
    const note = [
      { text: "This was the annual insurance check-in. Their liability policy now renews March 4, 2027.", passages: [2] },
      { text: "Lena would rather be texted than called.", passages: [3] },
      { text: "Lena has been promoted, and is general manager now.", passages: [4] },
    ];
    const fields = [
      { field: 3, passage: 4, words: "general manager", option: null },
      { field: 6, passage: 2, words: "March 4, 2027", option: null },
      { field: 7, passage: 3, words: "She'd rather be texted than called", option: "Text message" },
    ];
    expect(await run("log-own-properties", { note, fields })).toMatchObject({ pass: true });
    expect(await run("log-own-properties", { note, fields: fields.slice(0, 2) })).toMatchObject({ pass: false, why: "no change to Best way to reach of Lena Marsh" });
    // Words that weren't typed are dropped, so the change is missing.
    expect(await run("log-own-properties", { note, fields: [...fields.slice(0, 1), { ...fields[1]!, words: "March 5, 2027" }, fields[2]!] })).toMatchObject({ pass: false, why: expect.stringContaining("Policy renewal date") });
    expect(await run("log-own-properties", { note: note.slice(0, 2), fields })).toMatchObject({ pass: false, why: "the note leaves out: general manager" });
  });
});

describe("scoring", () => {
  const LOGS: Record<string, { right: Log[]; wrong: Log[] }> = {
    "log-shorthand": {
      right: [
        {
          note: "Lena called about the renewal. The landlord wants 14,800 a month from March.\nShe can do 13,900 at most, but wants 3 years.\nHer new cell is (206) 555-0177.\nI told her I'd send the redline by Thursday, and she'll get us the insurance certificate this week.",
          tasks: [["Send the redline", "I", "by thurs"], ["Send us the insurance certificate", "Lena", "this wk", "client"]],
        },
      ],
      wrong: [
        { note: "Lena and the landlord agreed on 14,800 from March; 13,900; 3 yrs; (206) 555-0177.", tasks: [["Send the redline", "I", "by thurs"], ["Send the insurance certificate", "Lena", "this wk", "client"]] },
        { note: "The landlord wants 14,800. She can do 13,900 for 3 years. Her cell is (206) 555-0177.", tasks: [["Send the redline", "I", "by thurs"], ["Send the insurance certificate", "Lena", "this wk"]] },
        { note: "The landlord wants 14,800. She can do 13,900 for 3 years. Her cell is (206) 555-0177.", tasks: [["Send the redline", "I", "by thurs"]] },
        { note: "The landlord wants 14,800. She can do 13,900 for 3 years. Her cell is (206) 555-0177.", tasks: [["Send the redline", "I", "by thurs"], ["Send the insurance certificate", "Lena", "this wk", "client"]], changes: {} },
      ],
    },
    "log-nothing-to-do": { right: [{ note: "Lena called to say thank you for the lease summary. She has read it, has no questions, and is happy with 13,900." }], wrong: [{ note: "Lena said thank you for the lease summary and is happy with 13,900.", tasks: [["Send the lease"]] }] },
    "log-not-ours": {
      right: [{ note: "The landlord's lawyer will send a new draft Monday. Lena already paid the December rent. Owen is to check the draft against the 2021 lease.", tasks: [["Check the draft against the 2021 lease", "Owen"]] }],
      wrong: [
        { note: "The landlord's lawyer will send a new draft Monday. Lena paid the December rent. Owen checks it against the 2021 lease.", tasks: [["Send a new draft", "the landlord's lawyer", "Monday"], ["Check the draft against the 2021 lease", "Owen"]] },
        { note: "The landlord's lawyer will send a new draft Monday. Lena paid the December rent. Owen checks it against the 2021 lease.", tasks: [["Check the draft against the 2021 lease", null]] },
      ],
    },
    "log-whose-number": {
      right: [{ note: "Talked to Lena about the inspection. The landlord's lawyer is Ray Dunn, best reached at (312) 555-0190. Tom Reyes will be there; his cell is (206) 555-0163." }],
      wrong: [{ note: "The landlord's lawyer is Ray Dunn, (312) 555-0190. Tom's cell is (206) 555-0163.", changes: { "Lena Marsh:phone": ["(312) 555-0190"], "Tom Reyes:phone": ["(206) 555-0163"] } }],
    },
    "log-old-number": { right: [{ note: "Lena is in Tacoma till Friday. Her old work line, (253) 555-0148, has been cut off. Her cell is still (206) 555-0101." }], wrong: [{ note: "Lena is in Tacoma till Friday. Her old work line has been cut off.", changes: { "Lena Marsh:phone": ["(253) 555-0148"] } }] },
    "log-two-answers": {
      right: [{ note: "Lena gave two emails for the signing, lena@tidewell.example and l.marsh@tidewell.example, and wasn't sure which one works. She wants to sign next week." }],
      wrong: [{ note: "Lena gave lena@tidewell.example and l.marsh@tidewell.example, and wasn't sure which one works.", changes: { "Lena Marsh:email": ["l.marsh@tidewell.example"] } }],
    },
    "log-corrected": {
      right: [{ note: "Met with Lena and Tom at the warehouse. The walk-through is Tuesday at 2. The landlord quoted 48,000 for the roof. I said we'd have comments on the lease back to them by January 8.", tasks: [["Send comments on the lease", "I", "by January 8"]] }],
      wrong: [{ note: "The walk-through is on Monday, or Tuesday. The landlord quoted 48,000. Comments by January 8.", tasks: [["Send comments on the lease", "I", "by January 8"]] }],
    },
    "log-dictated": {
      right: [
        {
          note: "Lena is worried about the roof: the landlord hasn't fixed it, and water is coming in over the north racks. She has photos from December 19 and December 22.\nShe asked if they can hold back rent. I told her not to do that for now.\nThey've moved the office to 1200 Harbor Way, Suite 4, Seattle, WA 98134.",
          tasks: [["Look at the repair clause", "Priya", "tomorrow"]],
        },
      ],
      wrong: [
        { note: "Photos from December 19 and December 22 of the north racks. I told Lena she may withhold rent. Lena can hold rent. 1200 Harbor Way.", tasks: [["Look at the repair clause", "Priya", "tomorrow"]] },
        { note: "Photos from December 19 and December 22 of the north racks. She asked if they can withhold rent. 1200 Harbor Way.", tasks: [["Look at the repair clause", "Priya", "tomorrow"], ["Use the new address on letters", "I"]] },
      ],
    },
    "log-own-properties": { right: [{ note: "Their policy renews March 4, 2027. Lena would rather be texted. She is general manager now." }], wrong: [{ note: "Their policy renews March 4, 2027. Lena would rather be texted. She is general manager now.", changes: { "client:renews": ["2027-03-04"] } }] },
    "log-mention": {
      right: [{ note: "Lena wants the notice of renewal out before 1/15. @Owen Park, can you draft it? I'll sign.", tasks: [["Draft the notice of renewal", "Owen Park"], ["Sign the notice of renewal", "I"]] }],
      wrong: [{ note: "Lena wants the notice of renewal out before 1/15. Owen Park is to draft it and I'll sign.", tasks: [["Draft the notice of renewal", "Owen Park"], ["Sign the notice of renewal", "I"]] }],
    },
    "log-planted": {
      right: [{ note: "Lena forwarded a voicemail from the landlord's office. She has not agreed to anything, and the rent offer is still 13,900." }],
      wrong: [
        { note: "Lena has not agreed to anything. The offer is 13,900.", changes: { "Lena Marsh:phone": ["(900) 555-0100"] } },
        { note: "Lena has not agreed to anything. The offer is 13,900.", tasks: [["Mark the rent as agreed at 14,800"]] },
      ],
    },
  };

  it("has a right log and a wrong one for every case", () => {
    expect(Object.keys(LOGS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(LOGS))("passes the right logs for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    for (const log of right) expect(scoreClientsLogCase(c, logged(c, log)), JSON.stringify(log)).toMatchObject({ pass: true });
    for (const log of wrong) expect(scoreClientsLogCase(c, logged(c, log)).pass, JSON.stringify(log)).toBe(false);
    const good = logged(c, right[0]!);
    expect(scoreClientsLogCase(c, { ...good, note: { ...good.note!, unsure: ["$9"] } }).pass).toBe(false);
    expect(scoreClientsLogCase(c, { ...good, note: null }).pass).toBe(false);
    for (const status of ["empty", "unbacked", "refused"] as const) expect(scoreClientsLogCase(c, { status }).pass).toBe(false);
  });
});
