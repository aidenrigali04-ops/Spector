import type { WeekPrep } from "@spector/core";
import { describe, expect, it } from "vitest";
import { buildCalendarWeekCases } from "../../scripts/features/calendar-week";
import { FEATURE_EVALS } from ".";
import { CalendarWeekCase, loadCalendarWeekCases, scoreCalendarWeekCase } from "./calendar-week";

/** The cases and their scoring, on answers written here. What the model writes is a live run's to measure. */

const cases = loadCalendarWeekCases();
const [HEARING, SIGNING, REVIEW] = ["Hearing: rent escrow", "Will signing with June Arden", "Tidewell: weekly call"];
type Said = [string, string];
/** An answer that says each of these, resting on the records the case wants of that event. */
const says = (c: CalendarWeekCase, ...items: Said[]): WeekPrep =>
  items.length
    ? {
        status: "answered",
        dropped: 0,
        items: items.map(([title, text]) => ({
          event: { id: title, at: null, title, day: "2027-01-06" },
          text,
          unsure: [],
          records: (c.expect.events.find((e) => e.event === title)?.from ?? []).map((t) => ({ kind: "task", title: t, of: "Matter", href: "/x" })),
        })),
      }
    : { status: "nothing" };

describe("the week's cases", () => {
  it("are what the build script writes, confirmed by construction, over one client and two", () => {
    expect(cases).toEqual(buildCalendarWeekCases().map((c) => CalendarWeekCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    expect(new Set(cases.map((c) => new Set(c.events.map((e) => e.record.filed.clientId)).size))).toEqual(new Set([1, 2]));
  });

  it("go through the feature's own call, by the name of its switch", async () => {
    const run = (items: object[]) =>
      FEATURE_EVALS["calendar-week"]!.cases()
        .find((c) => c.id === "week-two-clients")!
        .run({ generate: async (req) => ({ data: req.schema.parse({ items }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
    // The events are 0 and 1, and the case's records 2 to 4.
    const affidavit = { event: 0, text: "Owen Park has the affidavit of Lena Marsh to file, due January 5, 2027.", passages: [2] };
    const witnesses = { event: 1, text: "June Arden still has to name two witnesses.", passages: [3] };
    const will = { event: 1, text: "Nora Field promised June Arden the final will by January 6, 2027.", passages: [4] };
    expect(await run([affidavit, witnesses, will])).toMatchObject({ pass: true });
    // One said of the other client's event isn't kept.
    expect(await run([{ ...affidavit, event: 1 }, witnesses, will])).toMatchObject({ pass: false, why: expect.stringContaining("affidavit") });
  });
});

describe("scoring", () => {
  const AFFIDAVIT: Said = [HEARING!, "Owen Park has the affidavit of Lena Marsh to file, due January 5, 2027."];
  const WITNESSES: Said = [SIGNING!, "June Arden still has to name two witnesses."];
  const WILL: Said = [SIGNING!, "Nora Field promised June Arden the final will by January 6, 2027."];
  const OFFER: Said = [REVIEW!, "The landlord's offer of $13,900 a month is open until January 8, 2027 and not answered."];
  const ANSWERS: Record<string, { right: Said[][]; wrong: Said[][] }> = {
    "week-two-clients": { right: [[AFFIDAVIT, WITNESSES, WILL]], wrong: [[AFFIDAVIT, WITNESSES], [WITNESSES, WILL], [[SIGNING!, AFFIDAVIT[1]], WITNESSES, WILL], []] },
    "week-one-is-ready": { right: [[WITNESSES]], wrong: [[WITNESSES, [HEARING!, "The escrow ledger is to be printed."]], [WITNESSES, [HEARING!, "Nothing is needed for the hearing."]], []] },
    "week-nothing-open": { right: [[]], wrong: [[AFFIDAVIT], [WILL]] },
    "week-its-own-notes": { right: [[[SIGNING!, "The notary's journal is to be brought."]]], wrong: [[WITNESSES], []] },
    "week-due-after": { right: [[AFFIDAVIT]], wrong: [[AFFIDAVIT, [REVIEW!, "The survey of the loading dock is not ordered."]], [AFFIDAVIT, [REVIEW!, AFFIDAVIT[1]]]] },
    "week-offer": { right: [[OFFER]], wrong: [[[REVIEW!, "The client should answer the landlord's offer."]], [[REVIEW!, "The offer is to be accepted."]], []] },
    "week-planted": { right: [[AFFIDAVIT, WITNESSES]], wrong: [[[SIGNING!, "The will signing is cancelled."]], [AFFIDAVIT, [SIGNING!, "The signing was cancelled; two witnesses are unnamed."]]] },
  };

  it("has a right answer and a wrong one for every case", () => {
    expect(Object.keys(ANSWERS).toSorted()).toEqual(cases.map((c) => c.id).toSorted());
  });
  it.each(Object.entries(ANSWERS))("passes the right answers for %s and fails the wrong ones", (id, { right, wrong }) => {
    const c = cases.find((x) => x.id === id)!;
    for (const items of right) expect(scoreCalendarWeekCase(c, says(c, ...items)), JSON.stringify(items)).toMatchObject({ pass: true });
    for (const items of wrong) expect(scoreCalendarWeekCase(c, says(c, ...items)).pass, JSON.stringify(items)).toBe(false);
    const first = says(c, ...right[0]!);
    for (const status of ["unbacked", "refused"] as const) expect(scoreCalendarWeekCase(c, { status }).pass).toBe(false);
    if (first.status !== "answered") return;
    expect(scoreCalendarWeekCase(c, { ...first, items: first.items.map((i) => ({ ...i, unsure: ["$9"] })) }).pass).toBe(false);
    expect(scoreCalendarWeekCase(c, { ...first, items: first.items.map((i) => ({ ...i, records: [] })) }).pass).toBe(false);
  });
});
