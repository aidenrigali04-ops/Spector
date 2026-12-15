import { describe, expect, it } from "vitest";
import { packAllDay, placeTimed } from "./layout";

const NY = "America/New_York";
const at = (id: string, startsAt: string, endsAt: string) => ({ id, startsAt, endsAt });

describe("placing timed events on a day", () => {
  it("places by the firm's clock on the day New York falls back", () => {
    const [meeting] = placeTimed([at("m", "2026-11-01T14:00:00Z", "2026-11-01T15:00:00Z")], "2026-11-01", NY);
    expect(meeting).toMatchObject({ top: 540, height: 60, column: 0, columns: 1, span: 1, continuesBefore: false, continuesAfter: false });
  });

  it("draws both 1:30s of the repeated hour at 1:30", () => {
    const placed = placeTimed([at("daylight", "2026-11-01T05:30:00Z", "2026-11-01T05:45:00Z"), at("standard", "2026-11-01T06:30:00Z", "2026-11-01T06:45:00Z")], "2026-11-01", NY);
    expect(placed.map((p) => p.top)).toEqual([90, 90]);
  });

  it("draws nothing in the hour New York skips", () => {
    // 3 AM daylight time on Mar 8 is the first moment after 1:59 AM.
    const [early] = placeTimed([at("e", "2026-03-08T07:00:00Z", "2026-03-08T08:00:00Z")], "2026-03-08", NY);
    expect(early).toMatchObject({ top: 180, height: 60 });
  });

  it("cuts an event that crosses midnight, and marks it as continuing", () => {
    const late = at("late", "2026-12-10T04:00:00Z", "2026-12-10T06:00:00Z"); // 11 PM to 1 AM
    expect(placeTimed([late], "2026-12-09", NY)).toEqual([
      { id: "late", top: 23 * 60, height: 60, column: 0, columns: 1, span: 1, continuesBefore: false, continuesAfter: true },
    ]);
    expect(placeTimed([late], "2026-12-10", NY)).toEqual([{ id: "late", top: 0, height: 60, column: 0, columns: 1, span: 1, continuesBefore: true, continuesAfter: false }]);
    expect(placeTimed([late], "2026-12-11", NY)).toEqual([]);
  });

  it("gives a short event room to read", () => {
    const [quick] = placeTimed([at("q", "2026-12-10T15:00:00Z", "2026-12-10T15:05:00Z")], "2026-12-10", NY);
    expect(quick!.height).toBe(15);
  });

  it("sets overlapping events side by side, each in the first free column", () => {
    const placed = placeTimed(
      [
        at("b", "2026-12-10T15:00:00Z", "2026-12-10T16:00:00Z"), // 10 to 11
        at("a", "2026-12-10T15:00:00Z", "2026-12-10T17:00:00Z"), // 10 to 12, longer, so first
        at("c", "2026-12-10T16:00:00Z", "2026-12-10T17:00:00Z"), // 11 to 12: overlaps a only
        at("d", "2026-12-10T19:00:00Z", "2026-12-10T20:00:00Z"), // 2 PM, on its own
      ],
      "2026-12-10",
      NY,
    );
    const byId = Object.fromEntries(placed.map((p) => [p.id, [p.column, p.columns]]));
    expect(byId).toEqual({ a: [0, 2], b: [1, 2], c: [1, 2], d: [0, 1] });
  });

  it("keeps six meetings at once in six columns", () => {
    const six = Array.from({ length: 6 }, (_, i) => at(`m${i}`, "2026-12-10T15:00:00Z", "2026-12-10T16:00:00Z"));
    const placed = placeTimed(six, "2026-12-10", NY);
    expect(placed.map((p) => p.column).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(placed.map((p) => p.columns))).toEqual(new Set([6]));
  });

  it("lets an event spread into free columns to its right", () => {
    const placed = placeTimed(
      [
        at("long", "2026-12-10T14:00:00Z", "2026-12-10T17:00:00Z"), // 9 to 12
        at("x", "2026-12-10T14:00:00Z", "2026-12-10T15:00:00Z"), // 9 to 10
        at("y", "2026-12-10T14:00:00Z", "2026-12-10T15:00:00Z"), // 9 to 10
        at("later", "2026-12-10T15:00:00Z", "2026-12-10T16:00:00Z"), // 10 to 11, after x and y
      ],
      "2026-12-10",
      NY,
    );
    expect(placed.find((p) => p.id === "later")).toMatchObject({ column: 1, columns: 3, span: 2 });
    expect(placed.find((p) => p.id === "long")).toMatchObject({ column: 0, span: 1 });
  });
});

describe("the all-day row", () => {
  const days = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"];
  const item = (id: string, startDate: string, endDate: string) => ({ id, startDate, endDate });

  it("fills only the start day when the end date is the day after", () => {
    expect(packAllDay([item("opp", "2026-12-11", "2026-12-12")], days)).toEqual({ placed: [{ id: "opp", row: 0, start: 5, span: 1 }], more: {} });
  });

  it("spans several days, cut at the week's edges", () => {
    const { placed } = packAllDay([item("trial", "2026-12-08", "2026-12-11"), item("away", "2026-12-01", "2026-12-08")], days);
    expect(placed).toEqual([
      { id: "away", row: 0, start: 0, span: 2 },
      { id: "trial", row: 0, start: 2, span: 3 },
    ]);
  });

  it("leaves out what falls outside the week", () => {
    expect(packAllDay([item("before", "2026-12-05", "2026-12-06"), item("after", "2026-12-13", "2026-12-14")], days)).toEqual({ placed: [], more: {} });
  });

  it("shows two on a crowded day and counts the rest", () => {
    const five = ["a", "b", "c", "d", "e"].map((id) => item(id, "2026-12-10", "2026-12-11"));
    const { placed, more } = packAllDay(five, days);
    expect(placed.map((p) => p.id)).toEqual(["a", "b"]);
    expect(more).toEqual({ "2026-12-10": 3 });
  });

  it("shows three when three fit", () => {
    const three = ["a", "b", "c"].map((id) => item(id, "2026-12-10", "2026-12-11"));
    expect(packAllDay(three, days)).toEqual({
      placed: [
        { id: "a", row: 0, start: 4, span: 1 },
        { id: "b", row: 1, start: 4, span: 1 },
        { id: "c", row: 2, start: 4, span: 1 },
      ],
      more: {},
    });
  });

  it("puts a day's all-day items first, then timed ones by when they start, whatever their ids", () => {
    const day = (id: string, order?: string) => ({ ...item(id, "2026-12-10", "2026-12-11"), ...(order ? { order } : {}) });
    const { placed } = packAllDay([day("a", "2026-12-10T20:00:00.000Z"), day("z"), day("b", "2026-12-10T14:00:00.000Z")], days);
    expect(placed.map((p) => p.id)).toEqual(["z", "b", "a"]);
  });

  it("keeps one that must be seen in sight, above a longer one, an earlier one and one begun the day before", () => {
    const { placed, more } = packAllDay(
      [item("away", "2026-12-09", "2026-12-12"), item("b", "2026-12-10", "2026-12-11"), { ...item("due", "2026-12-10", "2026-12-11"), order: "2026-12-10T22:00:00.000Z", first: true }],
      days,
      2,
    );
    expect(placed.map((p) => [p.id, p.row])).toEqual([["due", 0]]);
    expect(more["2026-12-10"]).toBe(2);
  });
});
