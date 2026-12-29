import { describe, expect, it } from "vitest";
import { eventInWords, guestsMeant, matterMeant, saysAnEvent, slotInWords, whenInWords, type MatterNames, type WordsContext, type WordsFound } from "./in-words";

// A Tuesday, 10:30 in New York.
const now = new Date("2026-12-29T15:30:00Z");
const zone = "America/New_York";
const when = (words: string | null, length: string | null = null) => whenInWords(words, length, now, zone);
const at = (h: number, m = 0) => h * 60 + m;

describe("saysAnEvent", () => {
  it.each(["Call Sam Thu 10-11", "Closing January 8", "Dinner 7pm", "Lunch at 12:30", "Reply brief due 1/15", "Prep Sam for the Bellhaven hearing", "Review tomorrow"])("offers to read “%s”", (title) => {
    expect(saysAnEvent(title)).toBe(true);
  });
  it.each(["", "Thursday", "Team lunch", "Weekly partner meeting", "May filing", `Call ${"a b ".repeat(200)}Thursday`])("leaves “%s” alone", (title) => {
    expect(saysAnEvent(title)).toBe(false);
  });
});

describe("whenInWords", () => {
  it.each([
    ["Thu 10-11", "2026-12-31", at(10), at(11)],
    ["Thursday, 10 to 11", "2026-12-31", at(10), at(11)],
    ["tomorrow 2-3:30pm", "2026-12-30", at(14), at(15, 30)],
    ["Friday from 9 to noon", "2027-01-01", at(9), at(12)],
    ["Fri 1/8 9-10:30", "2027-01-08", at(9), at(10, 30)],
    ["the 8th of January at 9", "2027-01-08", at(9), at(10)],
    ["Friday the 8th, 8:30-9", "2027-01-08", at(8, 30), at(9)],
    ["in two weeks at 3 pm", "2027-01-12", at(15), at(16)],
    ["tonight at 8", "2026-12-29", at(20), at(21)],
    ["tonight 8-9", "2026-12-29", at(20), at(21)],
    ["Thursday morning at 7", "2026-12-31", at(7), at(8)],
    ["noon to 1 on Friday", "2027-01-01", at(12), at(13)],
    ["tomorrow at noon", "2026-12-30", at(12), at(13)],
    ["on January 8 at 2 pm", "2027-01-08", at(14), at(15)],
    ["1/15 at 9:30", "2027-01-15", at(9, 30), at(10, 30)],
    ["today at 4", "2026-12-29", at(16), at(17)],
    ["Thursday, January 7, 2027 at 9 a.m.", "2027-01-07", at(9), at(10)],
  ])("reads “%s”", (words, day, start, end) => {
    expect(when(words)).toEqual({ when: { day, start, end, minutes: null }, notes: [] });
  });

  it("takes a length from its own words, and not over an end that's said", () => {
    expect(when("tomorrow at 2 pm", "45 minutes").when).toEqual({ day: "2026-12-30", start: at(14), end: at(14, 45), minutes: null });
    expect(when("tomorrow from 2 to 3 pm", "45 minutes").when).toMatchObject({ start: at(14), end: at(15) });
    expect(when("tomorrow", "half an hour").when).toEqual({ day: "2026-12-30", start: null, end: null, minutes: 30 });
    expect(when(null, "an hour or two")).toEqual({ when: { day: null, start: null, end: null, minutes: null }, notes: ["“an hour or two” isn't a length Spector can work out."] });
  });

  it("takes a date without its year as the next one, and never two days for two hours", () => {
    expect(when("December 10").when.day).toBe("2027-12-10");
    expect(when("December 10, 2026")).toMatchObject({ when: { day: "2026-12-10" }, notes: ["That day has gone by."] });
    for (const words of ["Jan 10-11", "Thu Jan 7-8"]) expect(when(words).when).toMatchObject({ start: null, end: null });
    expect(when("10-11").when).toEqual({ day: null, start: null, end: null, minutes: null });
  });

  it("says which words aren't a day, and leaves the day alone", () => {
    for (const words of ["next week", "sometime in March", "after the closing"]) expect(when(words), words).toMatchObject({ when: { day: null }, notes: [`“${words}” isn't a day Spector can work out, so the day hasn't changed.`] });
    expect(when("next week at 2 pm")).toMatchObject({ when: { day: null, start: at(14) }, notes: ["“next week” isn't a day Spector can work out, so the day hasn't changed."] });
    expect(when("at 2 pm")).toEqual({ when: { day: null, start: at(14), end: at(15), minutes: null }, notes: [] });
  });

  it("says when it read only part of them", () => {
    for (const [words, day] of [["Thu 10", "2026-12-31"], ["Jan 10-11", "2027-01-10"], ["tomorrow by 5", "2026-12-30"], ["Thursday 10 or 11", "2026-12-31"]] as const)
      expect(when(words), words).toEqual({ when: { day, start: null, end: null, minutes: null }, notes: [`Spector read only part of “${words}”. Check the day and the time.`] });
    for (const words of ["Friday and Saturday", "January 8 or January 9", "Thu-Fri"]) expect(when(words).when.day, words).toBeNull();
  });

  it("puts another zone's hour on the calendar's clock, and says so", () => {
    expect(when("Thursday at 10 am PT")).toEqual({ when: { day: "2026-12-31", start: at(13), end: at(14), minutes: null }, notes: ["10 AM PT is 1 PM on your calendar's clock."] });
  });

  it("says when the weekday isn't the date's", () => {
    expect(when("Thursday, January 8, 2027 at 10 am")).toMatchObject({ when: { day: "2027-01-08", start: at(10) }, notes: ["January 8 is a Friday, not a Thursday. Check the day."] });
  });
});

describe("slotInWords", () => {
  const slot = { allDay: false as const, day: "2026-12-29", start: at(9), end: at(10) };
  const none = { day: null, start: null, end: null, minutes: null };
  it("keeps what the words don't say", () => {
    expect(slotInWords({ kind: "meeting", when: none }, slot)).toEqual(slot);
    expect(slotInWords({ kind: "meeting", when: { ...none, day: "2027-01-08" } }, slot)).toEqual({ ...slot, day: "2027-01-08" });
    expect(slotInWords({ kind: "meeting", when: { ...none, minutes: 30 } }, slot)).toEqual({ ...slot, end: at(9, 30) });
    expect(slotInWords({ kind: "meeting", when: { ...none, start: at(14), end: at(15) } }, { allDay: true, day: slot.day })).toEqual({ ...slot, start: at(14), end: at(15) });
    expect(slotInWords({ kind: "meeting", when: { ...none, day: "2027-01-08" } }, { allDay: true, day: slot.day })).toEqual({ allDay: true, day: "2027-01-08" });
  });
  it("puts a deadline without an hour on all day", () => {
    expect(slotInWords({ kind: "deadline", when: { ...none, day: "2027-01-08" } }, slot)).toEqual({ allDay: true, day: "2027-01-08" });
    expect(slotInWords({ kind: "deadline", when: { ...none, start: at(17), end: at(18) } }, slot)).toEqual({ ...slot, start: at(17), end: at(18) });
  });
});

const matter = (id: string, name: string, clientName: string, over: Partial<MatterNames> = {}): MatterNames => ({ id, name, clientName, number: `2026-${id}`, also: [], closed: false, ...over });
const dispute = matter("001", "Bellhaven contract dispute", "Bellhaven Marine Supply Inc.");
const renewal = matter("002", "Bellhaven lease renewal", "Bellhaven Marine Supply Inc.");
const review = matter("003", "Acquisition review", "Ridgeway Holdings LLC", { also: ["Old Mill Partners"] });
const matters = [dispute, renewal, review];
const ids = (r: ReturnType<typeof matterMeant>) => [r.is?.id ?? null, r.could.map((m) => m.id)];

describe("matterMeant", () => {
  it("finds the one matter the words fit, by any name it goes by", () => {
    expect(ids(matterMeant("the Bellhaven dispute", matters))).toEqual(["001", []]);
    expect(ids(matterMeant("Ridgeway's hearing", matters))).toEqual(["003", []]);
    expect(ids(matterMeant("Old Mill", matters))).toEqual(["003", []]);
    expect(ids(matterMeant("2026-002", matters))).toEqual(["002", []]);
  });
  it("gives those it could be when there are several, or when none has all the words", () => {
    expect(ids(matterMeant("Bellhaven", matters))).toEqual([null, ["001", "002"]]);
    expect(ids(matterMeant("Bellhaven merger", matters))).toEqual([null, ["001", "002"]]);
  });
  it("takes an open matter before a closed one, and finds none in words any matter has", () => {
    expect(ids(matterMeant("Bellhaven", [{ ...dispute, closed: true }, renewal]))).toEqual(["002", []]);
    expect(ids(matterMeant("Bellhaven", [{ ...dispute, closed: true }]))).toEqual(["001", []]);
    for (const words of ["the hearing", "client call", "Acme"]) expect(ids(matterMeant(words, matters)), words).toEqual([null, []]);
  });
});

const people = [
  { id: "me", name: "Dana Okafor" },
  { id: "sam", name: "Sam Reyes" },
  { id: "priya", name: "Priya Natarajan" },
];

describe("guestsMeant", () => {
  it("finds colleagues by any of their name, once each, and never whoever is making it", () => {
    expect(guestsMeant(["Sam", "Sam Reyes", "Dana", "priya"], people, "me")).toEqual({ guests: [people[1], people[2]], notes: [] });
  });
  it("invites nobody outside the firm, and doesn't choose between two", () => {
    expect(guestsMeant(["Sana Qureshi"], people, "me")).toEqual({ guests: [], notes: ["“Sana Qureshi” isn't at the firm, so there's no invitation for them."] });
    expect(guestsMeant(["Sana", "Jo"], people, "me").notes).toEqual(["“Sana” and “Jo” aren't at the firm, so there's no invitation for them."]);
    expect(guestsMeant(["Sam"], [...people, { id: "lee", name: "Sam Lee" }], "me")).toEqual({ guests: [], notes: ["“Sam” could be Sam Reyes or Sam Lee. Add the right one as a guest."] });
  });
});

const found = (over: Partial<WordsFound>): WordsFound => ({ kind: "meeting", title: "Prep Sam", when: null, length: null, place: null, people: [], about: null, repeats: null, details: [], left: [], ...over });
const context: WordsContext = { people, me: "me", matters, now, timeZone: zone };

describe("eventInWords", () => {
  it("puts the whole of it together", () => {
    expect(eventInWords(found({ title: "Prep Sam for the Bellhaven dispute hearing", when: "Thu 10-11", place: "her office", people: ["Sam"], about: "Bellhaven dispute", details: ["bring the exhibits"] }), context)).toEqual({
      kind: "meeting",
      title: "Prep Sam for the Bellhaven dispute hearing",
      when: { day: "2026-12-31", start: at(10), end: at(11), minutes: null },
      location: "her office",
      description: "bring the exhibits",
      matter: { id: "001", name: dispute.name, clientName: dispute.clientName },
      matters: [],
      guests: [people[1]],
      notes: [],
    });
  });

  it("says what a deadline can't have, a weekend, and what went unused", () => {
    const got = eventInWords(found({ kind: "deadline", title: "Answer due", when: "January 9", people: ["Sam", "Jo"], left: ["conference bridge 4411"], repeats: "every month" }), context);
    expect(got).toMatchObject({ guests: [], when: { day: "2027-01-09" } });
    expect(got.notes).toEqual([
      "January 9 is a Saturday.",
      "A deadline has no guests, so Sam Reyes isn't added. Choose who's responsible yourself.",
      "This is one event. Set how it repeats (“every month”) yourself.",
      "Not used: “conference bridge 4411”.",
    ]);
  });

  it("keeps the end of the day as the whole day, with the hour in its description", () => {
    expect(eventInWords(found({ kind: "deadline", title: "Brief due", when: "by 11:59 pm Friday" }), context)).toMatchObject({ when: { day: "2027-01-01", start: null, end: null }, description: "By 11:59 PM", notes: [] });
  });

  it("looks for no matter when the event is on one, and says when it finds none", () => {
    expect(eventInWords(found({ about: "Acme" }), { ...context, matters: null })).toMatchObject({ matter: null, matters: [], notes: [] });
    expect(eventInWords(found({ about: "Acme" }), context).notes).toEqual(["Spector found no matter for “Acme”."]);
  });
});
