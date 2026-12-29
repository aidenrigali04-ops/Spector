import { describe, expect, it } from "vitest";
import { activityWords, agreementWords, dayThings, documentWords, eventWords, type DayDone } from "./day";

/** One person's day as suggestions for their time. All invented. */

const at = (hhmm: string) => `2026-12-28T${hhmm}:00.000Z`;
let n = 0;
const did = (over: Partial<DayDone> = {}): DayDone => {
  const from = over.from === undefined ? at("15:00") : over.from;
  const to = over.to === undefined ? at("16:00") : over.to;
  return { kind: "event", id: `id${++n}`, matterId: "m1", what: "Hearing", title: "Motion to compel", href: "/calendar", from, to, length: from && to ? (Date.parse(to) - Date.parse(from)) / 60_000 : null, words: "Attended hearing", ...over };
};
const minutes = (things: DayDone[]) => dayThings(things).map((t) => t.minutes);

describe("the hours a suggestion starts from", () => {
  it("are a meeting's, an event's or a call's own length", () => {
    expect(minutes([did(), did({ kind: "meeting", from: at("17:00"), to: at("17:20") }), did({ kind: "activity", matterId: "m2", from: at("19:00"), to: null, length: 12 })])).toEqual([60, 20, 12]);
  });

  it("are left empty where nothing was measured", () => {
    // How long a document was open says when, and not how long anybody worked.
    expect(minutes([did({ kind: "document", length: null }), did({ kind: "task", from: at("18:00"), to: null }), did({ kind: "event", from: null, to: null })])).toEqual([null, null, null]);
    expect(minutes([did({ length: 0 }), did({ from: at("20:00"), to: at("21:00"), length: 1_441 })])).toEqual([null, null]);
  });

  it("are left empty for two things at once, and each says what the other was", () => {
    const [a, b, c] = dayThings([did({ id: "a", title: "Hearing in Dover" }), did({ id: "b", matterId: "m2", title: "Lease call", from: at("15:30"), to: at("16:30") }), did({ id: "c", matterId: "m2", from: at("16:30"), to: at("17:00") })]);
    expect(a).toMatchObject({ id: "a", minutes: null, sameTime: { title: "Lease call", matterId: "m2" } });
    expect(b).toMatchObject({ id: "b", minutes: null, sameTime: { title: "Hearing in Dover", matterId: "m1" } });
    // One that starts as another ends isn't at the same time.
    expect(c).toMatchObject({ id: "c", minutes: 30, sameTime: null });
  });

  it("don't count a call written up in Clients beside the meeting it may be", () => {
    const call = did({ kind: "activity", from: at("15:05"), to: null, length: 50 });
    expect(minutes([did(), call])).toEqual([60, null]);
    expect(minutes([did({ matterId: "m2" }), call])).toEqual([60, 50]);
  });
});

it("goes matter by matter, in the order the day went", () => {
  const things = dayThings([did({ id: "doc", kind: "document", matterId: "m2", from: at("18:00"), length: null }), did({ id: "task", kind: "task", matterId: "m1", from: null, to: null }), did({ id: "late", matterId: "m2", from: at("20:00"), to: at("21:00") }), did({ id: "early", matterId: "m1", from: at("14:00"), to: at("15:00") })]);
  expect(things.map((t) => t.id)).toEqual(["early", "task", "doc", "late"]);
});

describe("the first words", () => {
  it("say what was done, and never the firm's own name for an event", () => {
    expect(eventWords("hearing", null)).toBe("Attended hearing");
    expect(eventWords("deposition", " Mara Quinlan ")).toBe("Attended deposition of Mara Quinlan");
    expect(eventWords("deposition", null)).toBe("Attended deposition");
    expect(eventWords("consultation", null)).toBe("Consultation");
    expect(activityWords("call", "connected", "Mara Quinlan")).toBe("Phone call with Mara Quinlan");
    expect(activityWords("call", "left_voicemail", null)).toBe("Left a voicemail");
    expect(activityWords("meeting", null, "Mara Quinlan")).toBe("Meeting with Mara Quinlan");
  });

  it("name a document or an agreement, unless it has no name yet", () => {
    expect(documentWords("Answer and counterclaims")).toBe("Worked on Answer and counterclaims");
    expect(documentWords("Untitled document")).toBe("");
    expect(agreementWords("Tolling agreement", ["created", "sent"])).toBe("Prepared Tolling agreement and sent it for signature");
    expect(agreementWords("Tolling agreement", ["changed"])).toBe("Prepared Tolling agreement");
    expect(agreementWords("Tolling agreement", ["sent"])).toBe("Sent Tolling agreement for signature");
    expect(agreementWords("Tolling agreement", ["approved"])).toBe("Reviewed Tolling agreement");
    expect(agreementWords("Untitled agreement", ["sent"])).toBe("");
  });
});
