import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isLedesCode, LEDES_FIELDS, ledesGaps, ledesName, ledesText, parseTaxId, toLedes1998b, type LedesInvoice, type LedesLine } from "./ledes";

const DANA = "da000000-0000-4000-8000-0000000000d1";
const line = (more: Partial<LedesLine>): LedesLine => ({
  kind: "time",
  date: "2026-11-03",
  minutes: null,
  quantity: null,
  rateCents: 0,
  listCents: null,
  amountCents: 0,
  description: "",
  taskCode: null,
  activityCode: null,
  expenseType: null,
  timekeeperId: null,
  timekeeperName: null,
  ...more,
});
const keeper = { timekeeperId: DANA, timekeeperName: "Dana Okafor" };

/** One of everything an invoice can hold. $500.00 + $360.00 + $0.00 + $112.50 + $1,500.00 − $50.00 − $122.25 + $96.05. */
const INVOICE: LedesInvoice = {
  number: "HO-2026-0412",
  issuedOn: "2026-12-01",
  totalCents: 239_630,
  discountCents: 12_225,
  taxCents: 9_605,
  incrementMinutes: 6,
  description: "Professional services, Bellhaven contract dispute",
  firmTaxId: "12-3456789",
  clientCode: "BELL-01",
  matterNumber: "2026-0001",
  clientMatterCode: "LEGAL/7731",
  lines: [
    line({ ...keeper, minutes: 72, rateCents: 41_667, amountCents: 50_000, taskCode: "L120", activityCode: "A103", description: "Drafted the reply – “notice and cure”" }),
    line({ ...keeper, date: "2026-11-05", minutes: 61, rateCents: 40_000, listCents: 44_000, amountCents: 36_000, description: "Call with expert | set scope [Tran]" }),
    line({ ...keeper, date: "2026-11-06", minutes: 30, rateCents: 40_000, listCents: 20_000, amountCents: 0, taskCode: "L110", description: "File review, no charge" }),
    line({ kind: "expense", date: "2026-11-04", quantity: 450, rateCents: 25, amountCents: 11_250, expenseType: "copies", description: "Exhibits" }),
    line({ kind: "flat_fee", date: null, quantity: 1, rateCents: 150_000, amountCents: 150_000, description: "Motion to dismiss" }),
    line({ kind: "adjustment", date: null, quantity: 1, rateCents: -5_000, amountCents: -5_000, description: "Courtesy" }),
  ],
};
const records = (file: string) => file.split("\r\n").filter(Boolean).map((r) => r.replace(/\[\]$/, "").split("|"));
const field = (record: string[], name: (typeof LEDES_FIELDS)[number]) => record[LEDES_FIELDS.indexOf(name)];

describe("LEDES 1998B", () => {
  it("writes the file a client's system takes", () => {
    expect(toLedes1998b(INVOICE)).toBe(readFileSync(new URL("./ledes-1998b.txt", import.meta.url), "utf8"));
  });

  it("holds to the format: 24 fields a record, ASCII, one record a line, and lines that add up", () => {
    const file = toLedes1998b(INVOICE);
    expect(file).toMatch(/^[\x20-\x7e\r\n]+$/);
    expect(file.split("\r\n").slice(0, -1).every((r) => r.endsWith("[]"))).toBe(true);
    const [first, header, ...lines] = records(file);
    expect(first).toEqual(["LEDES1998B"]);
    expect(header).toEqual([...LEDES_FIELDS]);
    expect(LEDES_FIELDS).toHaveLength(24);
    expect(lines).toHaveLength(8);
    for (const l of lines) expect(l).toHaveLength(24);
    const cents = (s: string | undefined) => Math.round(Number(s) * 100);
    expect(lines.reduce((s, l) => s + cents(field(l, "LINE_ITEM_TOTAL")), 0)).toBe(239_630);
    // Units × unit cost + adjustment is the line's total, to the cent a rounded rate can be off by.
    for (const l of lines.filter((x) => ["F", "E"].includes(field(x, "EXP/FEE/INV_ADJ_TYPE")!))) {
      const worked = Number(field(l, "LINE_ITEM_NUMBER_OF_UNITS")) * Number(field(l, "LINE_ITEM_UNIT_COST")) + Number(field(l, "LINE_ITEM_ADJUSTMENT_AMOUNT"));
      expect(Math.abs(worked - Number(field(l, "LINE_ITEM_TOTAL")))).toBeLessThan(0.011);
    }
  });

  it("puts an invoice with no fees' discount against its expenses", () => {
    const file = toLedes1998b({ ...INVOICE, totalCents: 10_000, taxCents: 0, discountCents: 1_250, lines: [INVOICE.lines[3]!] });
    expect(records(file).slice(2).map((r) => field(r, "EXP/FEE/INV_ADJ_TYPE"))).toEqual(["E", "IE"]);
  });

  it("refuses to write a bill whose lines don't come to its total", () => {
    expect(() => toLedes1998b({ ...INVOICE, totalCents: 239_631 })).toThrow(/come to 239630 cents/);
  });

  it("keeps the hours that were billed when the firm rounds time another way since", () => {
    const billed = { ...INVOICE, totalCents: 44_000, taxCents: 0, discountCents: 0, lines: [line({ ...keeper, minutes: 61, rateCents: 40_000, amountCents: 44_000 })] };
    const [, , only] = records(toLedes1998b({ ...billed, incrementMinutes: 15 }));
    expect(field(only!, "LINE_ITEM_NUMBER_OF_UNITS")).toBe("1.10");
  });

  it("leaves an activity out where there is no task to go with it", () => {
    const [, , only] = records(toLedes1998b({ ...INVOICE, totalCents: 100, taxCents: 0, discountCents: 0, lines: [line({ ...keeper, minutes: 6, rateCents: 1000, amountCents: 100, activityCode: "A103" })] }));
    expect([field(only!, "LINE_ITEM_TASK_CODE"), field(only!, "LINE_ITEM_ACTIVITY_CODE")]).toEqual(["", ""]);
  });

  it("says what a client's system may refuse", () => {
    expect(ledesGaps(INVOICE.lines)).toEqual({ noTask: 1, noKeeper: 0 });
    expect(ledesGaps([line({ taskCode: "L120" })])).toEqual({ noTask: 0, noKeeper: 1 });
  });

  it("turns text into what the format can hold", () => {
    expect(ledesText("José’s “notice”—§ 4\n[draft] | ½ day 漢")).toBe(`Jose's "notice"-Sec. 4 (draft) / 1/2 day`);
  });

  it.each([
    ["Dana Okafor", "Okafor, Dana"],
    ["Mary Ann de la Cruz", "Cruz, Mary Ann de la"],
    ["Robert Arnsley Jr.", "Arnsley Jr., Robert"],
    ["Priya Natarajan, Esq.", "Natarajan, Priya"],
    ["Cher", "Cher"],
  ])("writes %s last name first", (name, said) => expect(ledesName(name)).toBe(said));

  it("reads a tax ID with or without its dash, and knows a code the format can't hold", () => {
    expect([parseTaxId("123456789"), parseTaxId(" 12-3456789 "), parseTaxId("12-345678"), parseTaxId("123-45-6789")]).toEqual(["12-3456789", "12-3456789", null, null]);
    expect(["BELL-01", "A|B", "A[1]", "é", "x".repeat(21)].map(isLedesCode)).toEqual([true, false, false, false, false]);
  });
});
