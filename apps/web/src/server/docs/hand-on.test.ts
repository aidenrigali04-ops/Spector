import type { FoundWork } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { cardsFor, type HandOnContext } from "./hand-on";

/* What was found in a document, made into cards: whose clock a time is on, when work was done, and what a card says of it. */

const PEOPLE = [{ id: "u1", name: "Dana Okafor" }, { id: "u2", name: "Sam Reyes" }];
const context = (over: Partial<HandOnContext> = {}): HandOnContext => ({
  doc: { client: { id: "c1", name: "Harbor Supply" }, matter: { id: "m1", title: "Harbor lease", number: "2026-1" } } as HandOnContext["doc"],
  people: PEOPLE,
  templates: [],
  channel: null,
  tasks: [],
  events: [],
  // A Tuesday.
  now: new Date("2026-12-29T17:00:00Z"),
  timeZone: "America/Los_Angeles",
  ask: "Set this up",
  ...over,
});
const card = (kind: FoundWork["kind"], when: string | null, over: Partial<FoundWork> = {}, on: Partial<HandOnContext> = {}) => {
  const found: FoundWork = { kind, text: "Closing", from: [], unsure: [], who: null, when: when === null ? null : { words: when, inText: null }, hours: null, event: "meeting", template: null, ...over };
  return cardsFor({ status: "found", items: [found], dropped: 0 }, context(on)).items[0]!;
};

describe("when a card is for", () => {
  it("is on the firm's clock, whoever's it was said on", () => {
    expect(card("event", "March 3, 2027 at 5 pm Eastern")).toMatchObject({ proposal: { day: "2027-03-03", time: { from: "14:00", to: "15:00" } }, notes: ["5 PM Eastern is 2 PM on the firm's clock."] });
    const text = "The option ends no later than March 3, 2027 at 5:00 p.m. Eastern Time.";
    expect(card("event", null, { when: { words: "no later than March 3, 2027 at 5:00 p.m. Eastern Time", inText: text } }).proposal).toMatchObject({ day: "2027-03-03", time: { from: "14:00" } });
    expect(card("event", "Thursday at 2:30").proposal).toMatchObject({ day: "2026-12-31", time: { from: "14:30", to: "15:30" } });
  });

  it("is all day for a filing due at the last minute of one, which its notes say", () => {
    expect(card("event", "by 11:59 p.m. on March 3, 2027", { event: "deadline" })).toMatchObject({
      proposal: { day: "2027-03-03", time: null, notes: "By 11:59 PM." },
      notes: ["It's on all day, since 11:59 PM is the end of the day. The time is in its notes."],
    });
  });

  it("is the time a task is due too, with a reminder when they asked for one", () => {
    expect(card("task", "Friday at 3 pm").proposal).toMatchObject({ day: "2027-01-01", time: "15:00", remind: false });
    expect(card("task", "by 11:59 pm on Friday").proposal).toMatchObject({ day: "2027-01-01", time: "23:59" });
    expect(card("task", "on Friday", {}, { ask: "Remind me to call the landlord on Friday" }).proposal).toMatchObject({ time: null, remind: true });
  });

  it("is a day that has been, for time worked", () => {
    const worked = (when: string) => card("time", when, { hours: "2 hours" });
    expect(worked("on Monday")).toMatchObject({ proposal: { day: "2026-12-28", minutes: 120 }, notes: [] });
    expect(worked("next Monday")).toMatchObject({ proposal: { day: "2026-12-29" }, notes: ["“next Monday” hasn't come yet, so it's on today."] });
    expect(worked("sometime last month")).toMatchObject({ proposal: { day: "2026-12-29" }, notes: ["“sometime last month” isn't a day Spector can work out, so it's on today."] });
    expect(card("time", null, { hours: "2-3 hours" }).proposal).toMatchObject({ minutes: null });
  });
});
