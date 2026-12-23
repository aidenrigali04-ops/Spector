import { describe, expect, it } from "vitest";
import { daysPastDue, displayStatus, dueDate, firmDate, isDay, isPastDue, parseTerms, termsLabel, termsToText, type Terms } from "./dates";
import { invoiceNumber, isNumberPrefix } from "./numbers";

const NY = "America/New_York";

describe("invoice dates", () => {
  it("Net 30 issued Dec 6, 2026 is due Jan 5, 2027; Due on receipt is due the day it's issued", () => {
    expect(dueDate("2026-12-06", { kind: "net", days: 30 })).toBe("2027-01-05");
    expect(dueDate("2026-12-06", { kind: "on_receipt" })).toBe("2026-12-06");
    expect(dueDate("2026-12-06", { kind: "date", date: "2027-02-01" })).toBe("2027-02-01");
    // Across a leap day and a daylight-saving change, a day is still a day.
    expect(dueDate("2028-02-15", { kind: "net", days: 15 })).toBe("2028-03-01");
    expect(dueDate("2026-10-20", { kind: "net", days: 15 })).toBe("2026-11-04");
  });

  it("11:30 pm in New York on Dec 6 is Dec 6 for the firm, though it's Dec 7 in UTC", () => {
    const instant = new Date("2026-12-07T04:30:00Z");
    expect(firmDate(instant, NY)).toBe("2026-12-06");
    expect(firmDate(instant, "UTC")).toBe("2026-12-07");
    expect(firmDate(instant, "Pacific/Auckland")).toBe("2026-12-07");
  });

  it("isPastDue turns at the firm's midnight after the due date, not UTC's", () => {
    // Due Dec 6. At 11:59 pm in New York on the 6th it is already the 7th in UTC: still on time.
    expect(isPastDue("2026-12-06", new Date("2026-12-07T04:59:00Z"), NY)).toBe(false);
    expect(isPastDue("2026-12-06", new Date("2026-12-07T05:00:00Z"), NY)).toBe(true);
    expect(daysPastDue("2026-12-06", new Date("2026-12-07T04:59:00Z"), NY)).toBe(0);
    expect(daysPastDue("2026-12-06", new Date("2026-12-07T05:00:00Z"), NY)).toBe(1);
    expect(daysPastDue("2026-12-06", new Date("2026-12-20T17:00:00Z"), NY)).toBe(14);
  });

  it("shows past due and partially paid on open invoices only, past due first", () => {
    const now = new Date("2026-12-20T17:00:00Z");
    const open = { status: "open" as const, dueOn: "2027-01-05", amountPaidCents: 0 };
    expect(displayStatus(open, now, NY)).toBe("open");
    expect(displayStatus({ ...open, amountPaidCents: 100 }, now, NY)).toBe("partially_paid");
    expect(displayStatus({ ...open, dueOn: "2026-12-06" }, now, NY)).toBe("past_due");
    expect(displayStatus({ ...open, dueOn: "2026-12-06", amountPaidCents: 100 }, now, NY)).toBe("past_due");
    for (const status of ["draft", "paid", "void", "uncollectible"] as const) {
      expect(displayStatus({ status, dueOn: "2026-12-06", amountPaidCents: 100 }, now, NY)).toBe(status);
    }
  });

  it("reads and writes terms, and refuses ones it doesn't know", () => {
    const all: Terms[] = [{ kind: "on_receipt" }, { kind: "net", days: 15 }, { kind: "net", days: 60 }, { kind: "date", date: "2027-01-15" }];
    for (const t of all) expect(parseTerms(termsToText(t))).toEqual(t);
    expect(all.map(termsLabel)).toEqual(["Due on receipt", "Net 15", "Net 60", "Due Jan 15, 2027"]);
    for (const bad of ["", "net_7", "net_", "date:2027-02-30", "date:tomorrow", "NET_30"]) expect(parseTerms(bad), bad).toBeNull();
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2027-02-29")).toBe(false);
  });
});

describe("invoice numbers", () => {
  it("invoiceNumber pads to four digits and keeps counting past 9999", () => {
    expect(invoiceNumber("HO", 2026, 1)).toBe("HO-2026-0001");
    expect(invoiceNumber("HO", 2026, 73)).toBe("HO-2026-0073");
    expect(invoiceNumber("HO", 2026, 9999)).toBe("HO-2026-9999");
    expect(invoiceNumber("HO", 2026, 10000)).toBe("HO-2026-10000");
    expect(isNumberPrefix("HO")).toBe(true);
    expect(isNumberPrefix("ML2")).toBe(true);
    for (const bad of ["", "ho", "TOOLONGX", "H-O", "H O"]) expect(isNumberPrefix(bad), bad).toBe(false);
  });
});
