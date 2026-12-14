import { describe, expect, it } from "vitest";
import { chipAttrs, chipQueryAt, dateLabel, dateOptions, dayIn, LONGEST_QUERY } from "./chips";

/*
 * Smart chips' pure parts: what an @ before the caret asks for (main's mention field's rules), a date
 * chip's label in Google Docs' default form, Today and Tomorrow in the person's own time zone, and a
 * chip's attributes read back from pasted or stored content.
 */

describe("chipQueryAt", () => {
  it("is what's typed after an @ at the start of the line or after a space or a mark", () => {
    expect(chipQueryAt("@")).toEqual({ at: 0, query: "" });
    expect(chipQueryAt("Ask @sa")).toEqual({ at: 4, query: "sa" });
    expect(chipQueryAt("(@Bell")).toEqual({ at: 1, query: "Bell" });
    // A name has spaces in it.
    expect(chipQueryAt("cc @Sam Re")).toEqual({ at: 3, query: "Sam Re" });
    // A chip before the @ is a mark, not a letter.
    expect(chipQueryAt("￼@to")).toEqual({ at: 1, query: "to" });
  });

  it("is nothing for an @ right after a letter, digit or an email address's characters", () => {
    for (const before of ["a", "Z", "é", "7", ".", "_", "%", "+", "-"]) {
      expect(chipQueryAt(`${before}@x`)).toBeNull();
    }
    expect(chipQueryAt("dana@example")).toBeNull();
  });

  it("is nothing once the query starts with a space, runs past 40 characters, or a line break comes between", () => {
    expect(chipQueryAt("meet @ 5pm")).toBeNull();
    expect(chipQueryAt(`@${"a".repeat(LONGEST_QUERY)}`)).toEqual({
      at: 0,
      query: "a".repeat(LONGEST_QUERY),
    });
    expect(chipQueryAt(`@${"a".repeat(LONGEST_QUERY + 1)}`)).toBeNull();
    expect(chipQueryAt("@Sam\nRe")).toBeNull();
    expect(chipQueryAt("no at sign")).toBeNull();
  });

  it("is the @ nearest the caret", () => {
    expect(chipQueryAt("@Sam and @Pri")).toEqual({ at: 9, query: "Pri" });
  });
});

describe("dateLabel", () => {
  it("is Google Docs' default: the month's short name, the day and the year", () => {
    expect(dateLabel("2026-12-13")).toBe("Dec 13, 2026");
    expect(dateLabel("2027-01-01")).toBe("Jan 1, 2027");
    expect(dateLabel("2028-02-29")).toBe("Feb 29, 2028");
  });

  it("is empty for anything that isn't a calendar day", () => {
    for (const value of ["", "2026-13-01", "2026-02-30", "2027-02-29", "13 Dec 2026", "2026-1-1"]) {
      expect(dateLabel(value)).toBe("");
    }
  });
});

describe("dayIn", () => {
  // 11:30 pm on Dec 13 in New York is already Dec 14 in London and in UTC.
  const lateEvening = new Date("2026-12-14T04:30:00Z");

  it("is the calendar day in the person's own time zone", () => {
    expect(dayIn("America/New_York", lateEvening)).toBe("2026-12-13");
    expect(dayIn("Europe/London", lateEvening)).toBe("2026-12-14");
    expect(dayIn("Asia/Tokyo", lateEvening)).toBe("2026-12-14");
  });

  it("counts days on that calendar, across a month's and a year's end", () => {
    expect(dayIn("America/New_York", lateEvening, 1)).toBe("2026-12-14");
    expect(dayIn("America/New_York", new Date("2026-12-31T20:00:00Z"), 1)).toBe("2027-01-01");
    expect(dayIn("America/New_York", new Date("2027-02-28T20:00:00Z"), 1)).toBe("2027-03-01");
  });
});

describe("dateOptions", () => {
  const now = new Date("2026-12-13T15:00:00Z");
  const zone = "America/New_York";
  const labels = (q: string) => dateOptions(q, zone, now).map((o) => o.label);

  it("offers Today, Tomorrow and Date… with their days", () => {
    expect(dateOptions("", zone, now)).toEqual([
      { key: "today", label: "Today", date: "2026-12-13", detail: "Dec 13, 2026" },
      { key: "tomorrow", label: "Tomorrow", date: "2026-12-14", detail: "Dec 14, 2026" },
      { key: "pick", label: "Date…", date: null, detail: null },
    ]);
  });

  it("narrows as one types, case blind", () => {
    expect(labels("to")).toEqual(["Today", "Tomorrow"]);
    expect(labels("TOM")).toEqual(["Tomorrow"]);
    expect(labels("today")).toEqual(["Today"]);
    expect(labels("dat")).toEqual(["Date…"]);
    expect(labels("date")).toEqual(["Date…"]);
    expect(labels("sam")).toEqual([]);
    expect(labels("todays")).toEqual([]);
  });
});

describe("chipAttrs", () => {
  const id = "5eed0000-0000-4000-8000-0000000c0001";

  it("reads a record's chip and a date's", () => {
    expect(chipAttrs({ kind: "matter", id, label: "Bellhaven contract dispute" })).toEqual({
      kind: "matter",
      id,
      label: "Bellhaven contract dispute",
      date: null,
    });
    expect(chipAttrs({ kind: "date", id: null, label: "anything", date: "2027-03-05" })).toEqual({
      kind: "date",
      id: null,
      label: "Mar 5, 2027",
      date: "2027-03-05",
    });
  });

  it("is nothing for an unknown kind, a record's chip without its label, or a date that isn't one", () => {
    expect(chipAttrs({ kind: "invoice", id, label: "INV-1" })).toBeNull();
    expect(chipAttrs({ kind: "client", id, label: "   " })).toBeNull();
    expect(chipAttrs({ kind: "date", id: null, label: "Mar 5", date: "2027-02-30" })).toBeNull();
  });

  it("keeps a label to 200 characters, trimmed, and a record's id only as text", () => {
    const long = chipAttrs({ kind: "document", id, label: ` ${"x".repeat(300)} ` });
    expect(long?.label).toBe("x".repeat(200));
    expect(chipAttrs({ kind: "client", id: 42, label: "Acme" })).toEqual({
      kind: "client",
      id: null,
      label: "Acme",
      date: null,
    });
  });
});
