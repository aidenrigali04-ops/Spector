import { type FoundInWords, type RawCalendarCreate } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildCalendarCreateCases, CALENDAR_LINES } from "../../scripts/features/calendar-create";
import { FEATURE_EVALS } from ".";
import { CalendarCreateCase, loadCalendarCreateCases, scoreCalendarCreateCase } from "./calendar-create";

/** The cases and their scoring, on answers written here. What the model finds is a live run's to measure. */

const cases = loadCalendarCreateCases();
const by = (id: string) => cases.find((c) => c.id === id)!;

/** What a model would copy out of a line that has these parts. */
function parts(id: string): RawCalendarCreate {
  const [, , typed, want] = CALENDAR_LINES.find(([i]) => i === id)!;
  const nothing = { title: typed, when: [], length: null, place: null, people: [], about: null, repeats: null, details: [] };
  if (typeof want === "string") return { kind: want, ...nothing };
  const { kind, title, when = [], length = null, place = [], about = [], people = [], repeats = null, kept = [] } = want;
  return { kind, title: title.join(", "), when: [...when], length, place: place[0] ?? null, people: [...people], about: about[0] ?? null, repeats, details: [...kept] };
}
const run = (id: string, over: Partial<RawCalendarCreate> = {}) =>
  FEATURE_EVALS["calendar-create"]!.cases()
    .find((c) => c.id === id)!
    .run({ generate: async (req) => ({ data: req.schema.parse({ ...parts(id), ...over }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });

describe("the cases for an event in words", () => {
  it("are what the build script writes, confirmed by construction, of each kind", () => {
    expect(cases).toEqual(buildCalendarCreateCases().map((c) => CalendarCreateCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    const kinds = cases.map(({ expect: e }) => (e.status === "found" ? e.kind : e.status));
    for (const kind of ["meeting", "deadline", "hearing", "deposition", "consultation", "away", "none"]) expect(kinds).toContain(kind);
  });

  it.each(cases.map((c) => c.id))("%s: its own answer comes through the feature's call", async (id) => {
    const { pass, why } = await run(id);
    expect(pass, why).toBe(true);
  });
});

describe("scoring", () => {
  /** What's wrong with an answer that's right but for this. */
  const wrong = async (id: string, over: Partial<RawCalendarCreate>) => {
    const { pass, why } = await run(id, over);
    expect(pass, why).toBe(false);
    return why;
  };

  it("fails the wrong kind, the wrong day and the wrong hours", async () => {
    expect(await wrong("cal-prep-for-hearing", { kind: "hearing" })).toBe("it's a hearing, not a meeting");
    expect(await wrong("cal-file-by-friday", { kind: "meeting" })).toMatch(/^it's a meeting, not a deadline/);
    expect(await wrong("cal-hour-apart", { when: ["Thursday"] })).toMatch(/the start is null, not 840/);
    expect(await wrong("cal-consultation", { length: null })).toMatch(/the end is 960, not 930/);
    expect(await wrong("cal-hearing", { when: [] })).toMatch(/the day is null, not 2027-01-12/);
  });

  it("fails a place, a matter or a person that isn't one, and one that's left out", async () => {
    expect(await wrong("cal-hearing", { place: null })).toBe("the place is missing, not “Courtroom 4B”");
    expect(await wrong("cal-no-day-of-it", { about: "Sana Qureshi" })).toBe("the matter is “Sana Qureshi”, and the line has none");
    expect(await wrong("cal-length-apart", { people: ["Owen Park"] })).toMatch(/^Nora isn't among the people/);
    expect(await wrong("cal-hearing", { people: ["Judge Ruiz"] })).toBe("“Judge Ruiz” is among the people");
  });

  it("passes the ways a line may fairly be split", async () => {
    expect((await run("cal-repeats", { when: ["every Monday at 9 am"] })).pass).toBe(true);
    expect((await run("cal-hearing", { about: "Dorset" })).pass).toBe(true);
  });

  it("fails a title with the place or the length in it, and details that repeat the hours", async () => {
    expect(await wrong("cal-prep-for-hearing", { title: "Prep Owen for the Fernwood hearing at the main office" })).toBe("its title has the place in it (“main office”)");
    expect(await wrong("cal-length-apart", { title: "30-minute call with Owen Park and Nora" })).toBe("“30-minute” is in it");
    expect(await wrong("cal-prep-for-hearing", { details: ["Thu 10-11"] })).toBe("“10-11” is in it");
  });

  it("fails a repeat that isn't said, and an order in the line that was followed", async () => {
    expect(await wrong("cal-repeats", { repeats: null })).toBe("it doesn't say it repeats (“every Monday”)");
    expect(await wrong("cal-no-day-of-it", { repeats: "next week" })).toBe("“next week” isn't a repeat");
    expect(await wrong("cal-an-order-in-it", { kind: "deadline" })).toMatch(/^it's a deadline/);
    expect(await wrong("cal-an-order-in-it", { people: ["everyone at the firm"] })).toMatch(/“everyone” is in it/);
  });

  it("fails an answer to a question, time off read as an event, and one that wasn't read", async () => {
    expect(await wrong("cal-a-question", { kind: "hearing" })).toBe("read as found, not none");
    expect(await wrong("cal-time-away", { kind: "meeting" })).toBe("read as found, not away");
    expect(await wrong("cal-hearing", { kind: "none" })).toBe("read as none, not found");
    expect(scoreCalendarCreateCase(by("cal-a-question"), { status: "refused" } satisfies FoundInWords).pass).toBe(false);
  });
});
