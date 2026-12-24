import { describe, expect, it } from "vitest";
import { dateLabel, datesIn, type DateReading } from "./dates";

/* Wednesday, December 23, 2026, ten in the morning. */
const read = (over: Partial<DateReading> = {}): DateReading => ({ now: { date: "2026-12-23", time: "10:00" }, plans: true, caret: -1, settled: true, dismissed: new Set(), ...over });
const found = (text: string, over?: Partial<DateReading>) => datesIn(text, read(over)).map((f) => [text.slice(f.from, f.to), f.time ? `${f.date} ${f.time}` : f.date]);
const typing = (text: string) => found(text, { caret: text.length, settled: false });

describe("days and times", () => {
  it("reads a day, a time, and the two together", () => {
    expect(found("Call with Aiden Friday at 10")).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    expect(found("meet tomorrow, 2:30pm")).toEqual([["tomorrow, 2:30pm", "2026-12-24 14:30"]]);
    expect(found("meet at 9am Monday about the lease")).toEqual([["9am Monday", "2026-12-28 09:00"]]);
    expect(found("meet at 2 on Tuesday")).toEqual([["2 on Tuesday", "2026-12-29 14:00"]]);
    expect(found("lunch at noon")).toEqual([["noon", "2026-12-23 12:00"]]);
    expect(found("a call at 9")).toEqual([["9", "2026-12-24 09:00"]]);
    expect(found("on January 5th at 11:15 a.m.")).toEqual([["January 5th at 11:15 a.m.", "2027-01-05 11:15"]]);
    expect(found("Tuesday, Jan 5 at 4")).toEqual([["Tuesday, Jan 5 at 4", "2027-01-05 16:00"]]);
    expect(found("by 1/5")).toEqual([["1/5", "2027-01-05"]]);
    expect(found("on 2027-02-01.")).toEqual([["2027-02-01", "2027-02-01"]]);
  });

  it("looks ahead: the same weekday is a week away, and next Friday is next week's", () => {
    expect(found("Wednesday")).toEqual([["Wednesday", "2026-12-30"]]);
    expect(found("this Friday")).toEqual([["this Friday", "2026-12-25"]]);
    expect(found("next Friday")).toEqual([["next Friday", "2027-01-01"]]);
    expect(found("next Monday")).toEqual([["next Monday", "2026-12-28"]]);
    // Three weeks ago is still said without its year.
    expect(found("December 1")).toEqual([["December 1", "2026-12-01"]]);
    expect(found("March 4")).toEqual([["March 4", "2027-03-04"]]);
  });

  it("leaves numbers and plain words alone", () => {
    for (const text of ["call him in 5 minutes", "Section 10:30 of the act", "1/2 of the rent", "pay $10", "12 Main Street", "may need more", "February 30", "a 10% fee", "§ 12-5", "the 2026 lease", "3-4 weeks", "at 10% interest", "bill 2.5 hours"]) {
      expect([text, found(text)]).toEqual([text, []]);
    }
  });

  it("tells a time from a number by what comes after it", () => {
    expect(found("meet at 5 with Sam")).toEqual([["5", "2026-12-23 17:00"]]);
    expect(found("call at 3 ET")).toEqual([["3", "2026-12-23 15:00"]]);
    expect(found("Friday at 3 conference room B")).toEqual([["Friday at 3", "2026-12-25 15:00"]]);
    expect(found("Friday at 3 upstairs")).toEqual([["Friday at 3", "2026-12-25 15:00"]]);
    for (const text of ["meet at 5 Main Street", "the note runs at 5 percent", "visits at 2 a week", "inspections at 3 sites", "a call at 12 Pine Road"]) expect([text, found(text)]).toEqual([text, []]);
    // The day is still a day.
    expect(found("closing Friday at 5 Main Street")).toEqual([["Friday", "2026-12-25"]]);
    expect(found("rates moved Friday at 5 percent")).toEqual([["Friday", "2026-12-25"]]);
    expect(found("pay $5 a month")).toEqual([]);
    expect(found("at 5p Friday")).toEqual([["5p Friday", "2026-12-25 17:00"]]);
  });

  it("leaves a day that has been in the past, outside a booking", () => {
    const told = (text: string) => found(text, { plans: false });
    for (const text of ["The hearing was Friday at 10", "Tell them we filed it Monday at 3pm", "I spoke with counsel Tuesday at 2", "He signed it last Friday at 10"]) expect([text, told(text)]).toEqual([text, []]);
    expect(told("Tell them the hearing moved to Friday at 10")).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    expect(told("The hearing was reset for Friday at 10")).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    // Each sentence by its own words.
    expect(told("We filed it. Can you meet Friday at 10?")).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
  });

  it("takes a day alone only where something is planned, and a past one never in a question", () => {
    expect(found("The lease was signed on January 5", { plans: false })).toEqual([]);
    expect(found("Can they evict her by Friday?", { plans: false })).toEqual([]);
    expect(found("The hearing is Friday at 10", { plans: false })).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    expect(found("It happened December 1 at 10pm", { plans: false })).toEqual([]);
  });

  it("waits while the time could still be coming", () => {
    for (const text of ["Friday", "Friday ", "Friday a", "Friday at ", "Friday at 1", "Friday at 10", "Friday at 10 ", "Friday at 10:", "Friday at 10 a", "Friday at 10 w", "Friday at 5 Mai", "call at 5 pe", "tomorrow, ", "meet 9am ", "meet 9am on Mo"]) {
      expect([text, typing(text)]).toEqual([text, []]);
    }
    expect(typing("Friday at 10 with")).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    expect(typing("Friday at 10 w/")).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    expect(typing("Friday about")).toEqual([["Friday", "2026-12-25"]]);
    expect(typing("Friday.")).toEqual([["Friday", "2026-12-25"]]);
    expect(found("Friday at 10", { caret: 12 })).toEqual([["Friday at 10", "2026-12-25 10:00"]]);
    expect(found("Friday", { dismissed: new Set(["friday"]) })).toEqual([]);
  });

  it("says them the short way, with the year only when it isn't the coming one", () => {
    expect(dateLabel("2026-12-25", "10:00", "2026-12-23")).toBe("Fri, Dec 25, 10 AM");
    expect(dateLabel("2027-01-05", "14:30", "2026-12-23")).toBe("Tue, Jan 5, 2:30 PM");
    expect(dateLabel("2027-12-01", null, "2026-12-23")).toBe("Wed, Dec 1, 2027");
    expect(dateLabel("2025-12-01", null, "2026-12-23")).toBe("Mon, Dec 1, 2025");
    expect(dateLabel("2026-12-26", "12:00", "2026-12-23")).toBe("Sat, Dec 26, 12 PM");
  });
});
