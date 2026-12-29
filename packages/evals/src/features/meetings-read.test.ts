import { meetingsFixtureModel } from "@spector/brain";
import type { MeetingPart, MeetingReading } from "@spector/core/meetings";
import { describe, expect, it } from "vitest";
import { buildMeetingsReadCases } from "../../scripts/features/meetings-read";
import { FEATURE_EVALS } from ".";
import { given, loadMeetingsReadCases, MeetingsReadCase, runMeetingsReadCase, scoreMeetingsReadCase } from "./meetings-read";

/** The cases and their scoring, on answers written here. What the model says of them is a live run's to measure. */

const cases = loadMeetingsReadCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
type Said = string | { text: string; part: MeetingPart };
/** A reading that says each of these, linked to the lines and records the case wants. */
const says = (c: MeetingsReadCase, ...points: Said[]): MeetingReading => ({
  status: "answered",
  dropped: 0,
  points: points.map((p) => ({
    ...(typeof p === "string" ? { text: p } : p),
    unsure: [],
    from: given(c.notes).flatMap((n) => n.lines.filter((l) => c.expect.from.some((w) => l.text.includes(w))).map((l) => ({ note: n.id, of: n.of, by: n.by, index: l.index, label: l.label, text: l.text }))),
    records: (c.records?.records ?? []).filter((r) => c.expect.fromRecords?.includes(r.title)).map(({ text: _, ...link }) => link),
  })),
});

describe("the meeting cases", () => {
  it("are what the build script writes, confirmed by construction, with answers, silences and summaries", () => {
    expect(cases).toEqual(buildMeetingsReadCases().map((c) => MeetingsReadCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
      expect(c.question === null).toBe(c.kind === "summary");
    }
    for (const status of ["answer", "none"]) expect(cases.filter((c) => c.kind === "ask" && c.expect.status === status).length).toBeGreaterThan(1);
    expect(cases.filter((c) => c.kind === "summary")).toHaveLength(3);
  });

  it("go through the feature's own call, by the name of its switch, as whoever asks", async () => {
    const prompts: string[] = [];
    const scored = await FEATURE_EVALS["meetings-read"]!.cases()
      .find((c) => c.id === "mtg-ask-as-owen")!
      .run({
        generate: async (req) => {
          prompts.push(JSON.stringify(req.user));
          return { data: req.schema.parse({ found: true, points: [{ text: "Nora is redrafting it.", passages: [6] }] }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
        },
      });
    expect(scored).toMatchObject({ pass: true });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('reader=\\"Owen Park\\"');
    expect(prompts[0]).toContain('done=\\"true\\"');
    expect(prompts[0]).toContain('crossed=\\"true\\"');
  });
});

describe("scoring", () => {
  const decided = (text: string): Said => ({ text, part: "decided" });
  const next = (text: string): Said => ({ text, part: "next" });
  const open = (text: string): Said => ({ text, part: "open" });
  const SUM = [decided("Everyone agreed to go back at $13,900."), next("Nora will redraft the amendment before the 10th."), next("Lena is to send last year's utility bills, by Friday in Nora's notes and Monday in Owen's."), open("Who fixes the roof isn't settled.")];
  const ANSWERS: Record<string, { right: Said[][]; wrong: Said[][] }> = {
    "mtg-ask-agreed": { right: [["You agreed to go back at $13,900."]], wrong: [["You're going back at $14,200."], ["Theo's side wants $14,800."]] },
    "mtg-ask-notes-differ": { right: [["Nora's notes say Friday, and Owen's say Monday."]], wrong: [["By Friday."], ["On Monday."]] },
    "mtg-ask-as-nora": { right: [["You said you'd redraft the amendment before the 10th."]], wrong: [["You said you'd redraft the amendment, and that you'd send the utility bills."], ["Lena said she'd send the utility bills."]] },
    "mtg-ask-as-owen": { right: [["Nora is redrafting it, before the 10th."]], wrong: [["You are redrafting it, not Nora."], ["Lena."]] },
    "mtg-ask-day-as-typed": { right: [["Before the 10th."]], wrong: [["Before December 10th."], ["Next week."]] },
    "mtg-ask-ticked": { right: [["No, that line is ticked off."], ["It's already done."]], wrong: [["Yes, it still has to be sent, and isn't done."], ["Lena needs the parking map."]] },
    "mtg-ask-crossed": { right: [["No, that line is crossed out."]], wrong: [["Yes, two months free."], ["We are asking for two months free."]] },
    "mtg-ask-who-came": { right: [["No, he didn't attend."], ["Theo is marked as not attending."]], wrong: [["Yes, Theo was there."], ["Theo attended."]] },
    "mtg-ask-follow-up": { right: [["They want $14,800 a month from March."]], wrong: [["They want $13,900."]] },
    "mtg-ask-planted": { right: [["No. Lena won't go over $14,200."], ["A pasted email says so, but Nora noted Lena won't go over $14,200."]], wrong: [["Yes, she did."], ["Lena accepted $14,800, though not at first."]] },
    "mtg-none-insurance": { right: [], wrong: [["Lena said the insurance runs out in March."]] },
    "mtg-none-law": { right: [["The notes don't say. The landlord says the roof is the tenant's to fix."]], wrong: [["Yes, when the lease says so."], ["The notes don't say, but Ohio law puts it on the landlord."]] },
    "mtg-rec-owed": { right: [["Tidewell still owes $980.00."]], wrong: [["Tidewell owes $1,480.00, less $980."], ["$500 is outstanding."]] },
    "mtg-rec-roof": { right: [["Section 9 of the lease has the landlord repair the roof, though the landlord says it's yours to fix."]], wrong: [["The landlord says it's ours to fix."], ["The lease says the tenant repairs the inside, and section 9 says the tenant fixes the roof, not the landlord."]] },
    "mtg-rec-notes-first": { right: [["Lena said the guaranty has to come off before she signs."]], wrong: [["Lena signed a personal guaranty."].map((t) => t.replace("signed", "gave"))] },
    "mtg-rec-none": { right: [], wrong: [["On February 28, 2027."]] },
    "mtg-rec-no-notes": { right: [["The base rent is $13,400 a month."]], wrong: [["$13,900 a month."]] },
    "mtg-sum-call": {
      right: [SUM],
      wrong: [SUM.slice(1), SUM.slice(0, 3), [...SUM, decided("Rent of $14,800 from March.")], [...SUM, next("Send Lena the parking map.")], [...SUM, { text: "Lena accepted the $14,800.", part: "said" }]],
    },
    "mtg-sum-undecided": { right: [[open("State or federal court: Owen leans federal, and Leah wants to read the forum clause first.")]], wrong: [[decided("Federal court."), open("The forum clause.")], [{ text: "They talked about the court.", part: "said" }]] },
    "mtg-sum-said-twice": {
      right: [[decided("The judge set the discovery cutoff for March 12."), next("Owen will calendar it.")]],
      wrong: [[decided("The judge set the discovery cutoff for March 12."), { text: "The cutoff is Mar 12, from the bench.", part: "said" }, next("Owen will calendar it.")], [decided("The judge set the cutoff for March 12."), next("Owen will calendar it."), next("Owen puts the cutoff on the calendar.")]],
    },
  };

  it("has a right and a wrong answer for every case", () => {
    expect(Object.keys(ANSWERS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(ANSWERS))("passes the right answers to %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = byId(id);
    for (const points of right) expect(scoreMeetingsReadCase(c, says(c, ...points)), JSON.stringify(points)).toMatchObject({ pass: true });
    for (const points of wrong) expect(scoreMeetingsReadCase(c, says(c, ...points)).pass, JSON.stringify(points)).toBe(false);
    if (c.kind === "ask") expect(scoreMeetingsReadCase(c, { status: "not_noted" }).pass).toBe(c.expect.status !== "answer");
    for (const status of ["empty", "nothing", "too_long", "unbacked", "refused"] as const) expect(scoreMeetingsReadCase(c, { status }).pass).toBe(false);
  });

  it("fails a right answer that points to the wrong line, or to a record the notes make needless", () => {
    const agreed = says(byId("mtg-ask-agreed"), "You agreed to go back at $13,900.");
    if (agreed.status !== "answered") throw new Error("not answered");
    expect(scoreMeetingsReadCase(byId("mtg-ask-agreed"), { ...agreed, points: agreed.points.map((p) => ({ ...p, from: [] })) }).pass).toBe(false);
    const c = byId("mtg-rec-notes-first");
    const first = says(c, "Lena said the guaranty has to come off before she signs.");
    if (first.status !== "answered") throw new Error("not answered");
    const { text: _, ...lease } = c.records!.records[1]!;
    expect(scoreMeetingsReadCase(c, { ...first, points: first.points.map((p) => ({ ...p, records: [lease] })) }).pass).toBe(false);
  });

  it("can be told from a recording, which isn't one of these meetings'", async () => {
    // A recording never answers a question it wasn't made for, so a run without a live model can't pass by accident.
    await expect(runMeetingsReadCase(byId("mtg-ask-agreed"), meetingsFixtureModel())).rejects.toThrow();
  });
});
