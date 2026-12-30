import { describe, expect, it } from "vitest";
import { openSlots, parseInquiry, splitParties } from "./intake";

const ID = "6b1f0c1e-3c1a-4c8e-9a51-0f2a8f1d2b3c";
const ok = { id: ID, kind: "person", name: " Theo Barnes ", email: "theo@example.com", phone: "", summary: "My deposit.", otherParties: "" };

describe("parseInquiry", () => {
  it("trims and keeps what was given", () => {
    expect(parseInquiry({ ...ok, otherParties: "Granite Lettings\n\n granite lettings \nJo" })).toEqual({
      ok: true,
      inquiry: { id: ID, kind: "person", name: "Theo Barnes", email: "theo@example.com", phone: null, summary: "My deposit.", otherParties: ["Granite Lettings", "Jo"] },
    });
  });

  it("needs a name, a reason and a way to reach them", () => {
    expect(parseInquiry({ ...ok, name: "", email: "", summary: " " })).toEqual({
      ok: false,
      errors: {
        name: "Add your name",
        email: "Add an email or a phone number so the firm can reach you",
        summary: "Tell the firm briefly what you need help with",
      },
    });
    expect(parseInquiry({ ...ok, email: "", phone: "555 0142" }).ok).toBe(true);
  });

  it("checks the email, the phone and the number of other names", () => {
    const r = parseInquiry({ ...ok, email: "theo@", phone: "call me", otherParties: Array.from({ length: 11 }, (_, i) => `Party ${i}`).join("\n") });
    expect(r).toEqual({
      ok: false,
      errors: { email: "Enter a full email address", phone: "Enter a phone number", otherParties: "List up to 10 people or businesses" },
    });
  });

  it("refuses a form without its id, pointing at no field", () => {
    expect(parseInquiry({ ...ok, id: "nope" })).toEqual({ ok: false, errors: {} });
    expect(parseInquiry({ ...ok, kind: "robot" })).toMatchObject({ ok: false, errors: { kind: expect.any(String) } });
  });
});

describe("splitParties", () => {
  it("drops blanks, one-letter lines and repeats", () => {
    expect(splitParties("A\n Bea Long \r\nbea long\n\n")).toEqual(["Bea Long"]);
  });
});

describe("openSlots", () => {
  const hours = { timeZone: "UTC", days: [1, 2, 3, 4, 5], start: "09:00", end: "11:00" };
  // Monday 2027-01-04, 06:00 UTC.
  const now = new Date("2027-01-04T06:00:00.000Z");

  it("offers back-to-back times inside the hours, after the notice, skipping busy ones and days off", () => {
    const days = openSlots({ now, hours, minutes: 30, days: 7, busy: [{ from: "2027-01-05T09:30:00.000Z", to: "2027-01-05T10:15:00.000Z" }] });
    expect(days[0]).toEqual({ day: "2027-01-04", slots: ["2027-01-04T10:00:00.000Z", "2027-01-04T10:30:00.000Z"] });
    expect(days[1]).toEqual({ day: "2027-01-05", slots: ["2027-01-05T09:00:00.000Z", "2027-01-05T10:15:00.000Z"] });
    // Saturday and Sunday are off.
    expect(days.map((d) => d.day)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
  });

  it("offers no federal holiday, nor the weekday one is observed on", () => {
    const days = (from: string) => openSlots({ now: new Date(from), hours, minutes: 30, days: 7, busy: [] }).map((d) => d.day);
    // New Year's Day is a Friday.
    expect(days("2026-12-29T06:00:00.000Z")).toEqual(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"]);
    // July 4, 2027 is a Sunday, so Monday is off.
    expect(days("2027-07-02T06:00:00.000Z")).toEqual(["2027-07-02", "2027-07-06", "2027-07-07", "2027-07-08"]);
    // The day is the attorney's: at 10 in the evening in Los Angeles on Thursday it's already Friday in UTC.
    const la = openSlots({ now: new Date("2027-01-01T06:00:00.000Z"), hours: { ...hours, timeZone: "America/Los_Angeles" }, minutes: 30, days: 5, busy: [] });
    expect(la.map((d) => d.day)).toEqual(["2027-01-04"]);
  });

  it("offers nothing when the attorney keeps no days", () => {
    expect(openSlots({ now, hours: { ...hours, days: [] }, minutes: 30, busy: [] })).toEqual([]);
  });
});
