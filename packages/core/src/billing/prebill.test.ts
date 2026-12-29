import { describe, expect, it } from "vitest";
import type { FeeRow } from "../agreements/fee-table";
import { prebillFindings, type BilledLine, type PrebillAgreement, type PrebillInput, type PrebillLine } from "./prebill";

const line = (over: Partial<PrebillLine> = {}): PrebillLine => ({
  kind: "time",
  entryDate: "2026-12-03",
  timekeeperId: "sam",
  timekeeperName: "Sam Okafor",
  description: "Reviewed the lease and marked changes",
  minutes: 60,
  rateCents: 35_000,
  amountCents: 35_000,
  noCharge: false,
  rateOnFileCents: 35_000,
  meetingCanceled: false,
  ...over,
});
const other = (over: Partial<BilledLine> = {}): BilledLine => ({ invoiceId: "inv-1", number: "ML-2026-0137", kind: "time", entryDate: "2026-12-03", timekeeperId: "sam", description: "Reviewed the lease and marked changes", minutes: 60, amountCents: 35_000, ...over });
const fee = (over: Partial<FeeRow> = {}): FeeRow => ({ service: "Attorney time", detail: null, charge: "hourly", cents: 35_000, quantity: 1, ...over });
const agreement = (over: Partial<PrebillAgreement> = {}): PrebillAgreement => ({ id: "ag-1", title: "Engagement letter", signed: true, onMatter: true, fees: [fee()], ...over });
const check = (over: Partial<PrebillInput> = {}) =>
  prebillFindings({ today: "2026-12-29", lines: [line()], elsewhere: [], closedOn: null, events: [], agreements: [agreement()], flatElsewhereCents: 0, ...over });
const texts = (over: Partial<PrebillInput>) => check(over).map((f) => f.text);

describe("the pre-bill check", () => {
  it("finds nothing on a draft that agrees with the file", () => {
    expect(check()).toEqual([]);
  });

  describe("work billed twice", () => {
    it("on the draft, whatever the case, punctuation and spacing of the words", () => {
      expect(check({ lines: [line(), line({ description: "Call with opposing counsel" }), line({ description: "  reviewed the LEASE, and marked changes. " })] })).toEqual([
        { kind: "duplicate", lines: [1, 3], text: "Lines 1 and 3 bill the same work: Sam Okafor, 1.0 h on Dec 3, 2026, in the same words.", opens: null },
      ]);
    });

    it("not when the person, the day, the hours or the words differ", () => {
      for (const over of [{ timekeeperId: "dana" }, { entryDate: "2026-12-04" }, { minutes: 30 }, { description: "Reviewed the lease" }]) expect(check({ lines: [line(), line(over)] })).toEqual([]);
    });

    it("not when one is at no charge, or when a line names no person, day or work", () => {
      for (const over of [{ noCharge: true }, { timekeeperId: null }, { entryDate: null }, { description: " " }, { minutes: null }]) expect(check({ lines: [line(over), line(over)] }).filter((f) => f.kind === "duplicate")).toEqual([]);
      expect(check({ lines: [line(), line({ noCharge: true, amountCents: 0 })] })).toEqual([]);
    });

    it("an expense, by its day, amount and words", () => {
      const filing = line({ kind: "expense", timekeeperId: null, timekeeperName: null, minutes: null, description: "Filing fee", rateCents: 43_500, amountCents: 43_500, rateOnFileCents: null });
      expect(texts({ lines: [filing, { ...filing }] })).toEqual(["Lines 1 and 2 bill the same expense: $435.00 on Dec 3, 2026, in the same words."]);
      expect(texts({ lines: [filing, { ...filing, amountCents: 40_000 }] })).toEqual([]);
      // Typed by hand, an expense has no day: it's compared on its own draft, and never with another month's.
      const typed = { ...filing, entryDate: null };
      expect(texts({ lines: [typed, typed] })).toEqual(["Lines 1 and 2 bill the same expense: $435.00, in the same words."]);
      expect(texts({ lines: [typed], elsewhere: [other({ kind: "expense", entryDate: null, timekeeperId: null, minutes: null, description: "Filing fee", amountCents: 43_500 })] })).toEqual([]);
    });

    it("on another invoice, naming the one that has gone out over a draft", () => {
      const found = check({ elsewhere: [other({ invoiceId: "draft-2", number: null }), other()] });
      expect(found).toEqual([{ kind: "billed", lines: [1], text: "Line 1 looks billed already: the same entry is on ML-2026-0137.", opens: { type: "invoice", id: "inv-1", label: "Open ML-2026-0137" } }]);
      expect(texts({ elsewhere: [other({ invoiceId: "draft-2", number: null })] })).toEqual(["Line 1 looks billed already: the same entry is on another draft."]);
      expect(texts({ elsewhere: [other({ minutes: 90 })] })).toEqual([]);
    });
  });

  it("more hours than a day has, for one person on one day", () => {
    const long = [line({ minutes: 900, amountCents: 1 }), line({ minutes: 600, amountCents: 1, description: "Trial preparation" })];
    expect(texts({ lines: long })).toEqual(["Sam Okafor has 25.0 h on Dec 3, 2026, which is more than a day."]);
    expect(texts({ lines: [long[0]!, { ...long[1]!, timekeeperId: "dana" }] })).toEqual([]);
  });

  describe("rates", () => {
    it("a line that isn't at the rate on file for its day", () => {
      expect(check({ lines: [line({ rateOnFileCents: 30_000 }), line({ description: "Call", rateOnFileCents: 30_000 })] })).toEqual([
        { kind: "rate", lines: [1, 2], text: "Lines 1 and 2 bill Sam Okafor at $350.00 an hour. The rate on file for Dec 3, 2026 is $300.00.", opens: null },
      ]);
      expect(texts({ lines: [line({ rateOnFileCents: 30_000 }), line({ entryDate: "2026-12-05", rateOnFileCents: 30_000 })] })).toEqual(["Lines 1 and 2 bill Sam Okafor at $350.00 an hour. The rate on file for those days is $300.00."]);
    });

    it("says nothing where no rate is on file, or the work is at no charge", () => {
      expect(check({ lines: [line({ rateOnFileCents: null }), line({ description: "Call", rateOnFileCents: 1, noCharge: true, amountCents: 0 })] })).toEqual([]);
    });
  });

  it("work dated after the matter closed, or after today", () => {
    expect(texts({ closedOn: "2026-12-02" })).toEqual(["Line 1 is dated after the matter closed on Dec 2, 2026."]);
    expect(texts({ closedOn: "2026-12-03" })).toEqual([]);
    expect(texts({ today: "2026-12-02" })).toEqual(["Line 1 is dated after today."]);
  });

  describe("the calendar", () => {
    const hearing = { kind: "hearing" as const, title: "Motion to compel", day: "2026-12-03", deleted: true };
    const attended = line({ description: "Attended the hearing on the motion to compel" });

    it("a hearing billed on a day its event was deleted", () => {
      expect(texts({ lines: [attended], events: [hearing] })).toEqual(["Line 1 bills a hearing on Dec 3, 2026. The one on the calendar that day, “Motion to compel”, was deleted."]);
    });

    it("not when another hearing stood that day, on another day, or when the words name no hearing", () => {
      expect(texts({ lines: [attended], events: [hearing, { ...hearing, title: "Status conference", deleted: false }] })).toEqual([]);
      expect(texts({ lines: [attended], events: [{ ...hearing, day: "2026-12-04" }] })).toEqual([]);
      expect(texts({ lines: [line()], events: [hearing] })).toEqual([]);
    });

    it("time logged from a meeting that was canceled", () => {
      expect(texts({ lines: [line({ meetingCanceled: true })] })).toEqual(["Line 1 was logged from a meeting that was canceled."]);
    });
  });

  describe("the signed agreement", () => {
    it("says when there is none, and when one is still out for signature", () => {
      expect(check({ agreements: [] })).toEqual([{ kind: "agreement", lines: [], text: "No signed agreement is on file for this matter, so there are no agreed fees to compare with.", opens: null }]);
      expect(texts({ agreements: [agreement({ signed: false })] })).toEqual(["“Engagement letter” isn't signed by everyone yet, so there are no agreed fees to compare with."]);
    });

    it("says when it has no fee table, so nothing was compared", () => {
      expect(texts({ agreements: [agreement({ fees: [] })] })).toEqual(["“Engagement letter” has no fee table, so its terms weren't compared. Read it before you finalize."]);
      expect(texts({ agreements: [agreement({ fees: [] }), agreement({ id: "ag-2", fees: [] })] })).toEqual(["None of the signed agreements has a fee table, so their terms weren't compared. Read them before you finalize."]);
    });

    it("a rate that isn't one of its rates", () => {
      expect(texts({ agreements: [agreement({ fees: [fee({ cents: 45_000 }), fee({ cents: 30_000 }), fee({ cents: 30_000 })] })] })).toEqual(["Line 1 bills $350.00 an hour. The signed agreement's rates are $300.00 and $450.00."]);
      expect(texts({ agreements: [agreement({ fees: [fee({ cents: 30_000 })] })] })).toEqual(["Line 1 bills $350.00 an hour. The signed agreement's rate is $300.00."]);
    });

    it("time by the hour under a flat fee", () => {
      expect(texts({ agreements: [agreement({ fees: [fee({ charge: "flat", cents: 500_000 })] })] })).toEqual(["Line 1 bills by the hour, and the signed agreement's fee table has no hourly rate."]);
    });

    it("flat fees past what was agreed, with what was billed before", () => {
      const flat = line({ kind: "flat_fee", entryDate: null, timekeeperId: null, timekeeperName: null, description: "Lease review", minutes: null, rateCents: 300_000, amountCents: 300_000, rateOnFileCents: null });
      const agreements = [agreement({ fees: [fee({ charge: "flat", cents: 500_000 }), fee({ charge: "each", cents: 5_000, quantity: 2 })] })];
      expect(texts({ lines: [flat], agreements, flatElsewhereCents: 250_000 })).toEqual(["Flat fees on this matter come to $5,500.00 with this draft. The signed agreement has $5,100.00."]);
      expect(texts({ lines: [flat], agreements, flatElsewhereCents: 210_000 })).toEqual([]);
      // A client's own agreement covers its other matters too.
      expect(texts({ lines: [flat], agreements: [{ ...agreements[0]!, onMatter: false }], flatElsewhereCents: 250_000 })).toEqual([]);
    });

    it("the matter's own terms come before the client's", () => {
      const client = agreement({ id: "ag-2", title: "Master terms", onMatter: false, fees: [fee({ cents: 20_000 })] });
      expect(texts({ agreements: [client, agreement()] })).toEqual([]);
      expect(check({ agreements: [client, agreement({ fees: [] })] })[0]).toMatchObject({ kind: "fees", opens: { type: "agreement", id: "ag-2" } });
    });
  });
});
