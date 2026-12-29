import { billableMinutes, lineAmountCents, type LineKind } from "./money";
import type { ExpenseType } from "./time";

/*
 * One issued invoice as a LEDES 1998B file (M5, Slice 5b), the format corporate clients' billing systems take. Plain
 * ASCII, 24 fields a line with | between them, and [] after each record. From the LEDES Oversight Committee's field
 * list, revision 7-2014.
 *
 * The format has no field for tax, so tax is an expense line of its own. A flat fee, an adjustment and a discount are
 * invoice-level adjustments (IF, or IE where the invoice has no fees). The lines always add up to INVOICE_TOTAL.
 */

export const LEDES_FIELDS = [
  "INVOICE_DATE",
  "INVOICE_NUMBER",
  "CLIENT_ID",
  "LAW_FIRM_MATTER_ID",
  "INVOICE_TOTAL",
  "BILLING_START_DATE",
  "BILLING_END_DATE",
  "INVOICE_DESCRIPTION",
  "LINE_ITEM_NUMBER",
  "EXP/FEE/INV_ADJ_TYPE",
  "LINE_ITEM_NUMBER_OF_UNITS",
  "LINE_ITEM_ADJUSTMENT_AMOUNT",
  "LINE_ITEM_TOTAL",
  "LINE_ITEM_DATE",
  "LINE_ITEM_TASK_CODE",
  "LINE_ITEM_EXPENSE_CODE",
  "LINE_ITEM_ACTIVITY_CODE",
  "TIMEKEEPER_ID",
  "LINE_ITEM_DESCRIPTION",
  "LAW_FIRM_ID",
  "LINE_ITEM_UNIT_COST",
  "TIMEKEEPER_NAME",
  "TIMEKEEPER_CLASSIFICATION",
  "CLIENT_MATTER_ID",
] as const;

/** UTBMS's expense codes, which a LEDES file gives each expense by. */
export const LEDES_EXPENSE_CODES: readonly { code: string; label: string }[] = [
  { code: "E101", label: "Copying" },
  { code: "E102", label: "Outside printing" },
  { code: "E103", label: "Word processing" },
  { code: "E104", label: "Fax" },
  { code: "E105", label: "Telephone" },
  { code: "E106", label: "Online research" },
  { code: "E107", label: "Delivery and messengers" },
  { code: "E108", label: "Postage" },
  { code: "E109", label: "Local travel" },
  { code: "E110", label: "Out-of-town travel" },
  { code: "E111", label: "Meals" },
  { code: "E112", label: "Court fees" },
  { code: "E113", label: "Subpoena fees" },
  { code: "E114", label: "Witness fees" },
  { code: "E115", label: "Deposition transcripts" },
  { code: "E116", label: "Trial transcripts" },
  { code: "E117", label: "Trial exhibits" },
  { code: "E118", label: "Litigation support vendors" },
  { code: "E119", label: "Experts" },
  { code: "E120", label: "Private investigators" },
  { code: "E121", label: "Arbitrators and mediators" },
  { code: "E122", label: "Local counsel" },
  { code: "E123", label: "Other professionals" },
  { code: "E124", label: "Other" },
];

/** The codes of the types every firm starts with. */
export const EXPENSE_CODES: Record<ExpenseType, string> = {
  filing_fee: "E112",
  court_reporter: "E115",
  courier: "E107",
  copies: "E101",
  travel: "E110",
  expert: "E119",
  other: "E124",
};

/** The longest code or number the format holds. */
export const LEDES_CODE_MAX = 20;
/** What a client's code or matter number may hold: ASCII, and none of the format's own marks. */
export const isLedesCode = (value: string) => value.length <= LEDES_CODE_MAX && /^[ -~]+$/.test(value) && !/[[\]|]/.test(value);
/** "12-3456789" from nine digits typed with or without the dash, or null. */
export function parseTaxId(value: string): string | null {
  const m = /^\s*(\d{2})\s*-?\s*(\d{7})\s*$/.exec(value);
  return m ? `${m[1]}-${m[2]}` : null;
}

export interface LedesLine {
  kind: LineKind;
  date: string | null;
  /** Time: minutes worked, before rounding up to the firm's increment. */
  minutes: number | null;
  quantity: number | null;
  rateCents: number;
  /** Before a write-down or no charge; null when the line wasn't adjusted. */
  listCents: number | null;
  amountCents: number;
  description: string;
  taskCode: string | null;
  activityCode: string | null;
  /** An expense's UTBMS code; one with none goes out as Other. */
  expenseCode: string | null;
  timekeeperId: string | null;
  timekeeperName: string | null;
}

export interface LedesInvoice {
  number: string;
  issuedOn: string;
  totalCents: number;
  discountCents: number;
  taxCents: number;
  /** What the firm calls it. */
  taxName?: string | null;
  incrementMinutes: number;
  description: string;
  firmTaxId: string;
  clientCode: string;
  /** The firm's number for the matter. */
  matterNumber: string;
  /** The client's own number for it; some clients give none. */
  clientMatterCode: string | null;
  lines: readonly LedesLine[];
}

const ASCII: Record<string, string> = { "‘": "'", "’": "'", "‚": "'", "“": '"', "”": '"', "„": '"', "–": "-", "—": "-", "−": "-", "…": "...", "•": "-", "§": "Sec. ", "¶": "Para. ", "©": "(c)", "®": "(R)", "™": "(TM)", "€": "EUR ", "£": "GBP ", "½": "1/2", "¼": "1/4", "¾": "3/4", ß: "ss", æ: "ae", Æ: "AE", ø: "o", Ø: "O", ł: "l", Ł: "L" };

/** Text as the format can hold it: ASCII on one line, without | or square brackets. */
export function ledesText(value: string): string {
  return value
    .replace(/[^\x20-\x7e]/g, (c) => ASCII[c] ?? c)
    .normalize("NFKD")
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\|/g, "/")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .trim();
}

/** "Okafor, Dana": last name first, as the format asks. */
export function ledesName(name: string): string {
  const [person] = ledesText(name).split(/,\s*/) as [string];
  const parts = person.split(" ").filter(Boolean);
  const suffix = parts.length > 2 && /^(jr|sr|ii|iii|iv)\.?$/i.test(parts.at(-1)!) ? parts.pop()! : null;
  const last = parts.pop() ?? "";
  return [suffix ? `${last} ${suffix}` : last, parts.join(" ")].filter(Boolean).join(", ").slice(0, 30);
}

/** Twelve characters that stay the same for a person: what the firm registers them under with a client's system. */
export const ledesTimekeeperId = (userId: string) => userId.slice(-12).toUpperCase();

const day = (iso: string) => iso.replace(/-/g, "");
/** "1234.50", with a plain minus. */
const money = (cents: number) => `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;
/** Hours to four places, as many as are needed past two. */
const units = (n: number) => n.toFixed(4).replace(/0{1,2}$/, "");

/**
 * A time line's billed hours. Where the firm has changed how it rounds time since the invoice went out, the hours are
 * what the amount billed comes to at the rate, so hours × rate still agrees with it.
 */
function billedHours(l: LedesLine, incrementMinutes: number): number {
  const minutes = l.minutes ?? 0;
  const billed = l.listCents ?? l.amountCents;
  const agrees = lineAmountCents({ kind: "time", minutes, rateCents: l.rateCents }, incrementMinutes) === billed;
  return agrees || l.rateCents <= 0 ? billableMinutes(minutes, incrementMinutes) / 60 : billed / l.rateCents;
}

/** The file, or an error when the lines don't come to the invoice's total: a wrong bill is worse than none. */
export function toLedes1998b(invoice: LedesInvoice): string {
  const days = invoice.lines.flatMap((l) => (l.date ? [l.date] : [])).sort();
  const adjustmentType = invoice.lines.some((l) => l.kind === "time" || l.kind === "flat_fee") ? "IF" : "IE";
  let sum = 0;
  const records: string[] = [];
  const add = (r: {
    type: "F" | "E" | "IF" | "IE";
    units: string;
    adjustmentCents: number;
    totalCents: number;
    date: string;
    task?: string | null;
    expense?: string;
    activity?: string | null;
    keeperId?: string | null;
    keeperName?: string | null;
    description: string;
    unitCostCents: number | null;
  }) => {
    sum += r.totalCents;
    records.push(
      [
        day(invoice.issuedOn),
        invoice.number,
        invoice.clientCode,
        ledesText(invoice.matterNumber),
        money(invoice.totalCents),
        day(days[0] ?? invoice.issuedOn),
        day(days.at(-1) ?? invoice.issuedOn),
        ledesText(invoice.description),
        String(records.length + 1),
        r.type,
        r.units,
        r.adjustmentCents === 0 ? "" : money(r.adjustmentCents),
        money(r.totalCents),
        day(r.date),
        r.task ?? "",
        r.expense ?? "",
        r.activity ?? "",
        r.keeperId ? ledesTimekeeperId(r.keeperId) : "",
        ledesText(r.description),
        invoice.firmTaxId,
        r.unitCostCents === null ? "" : money(r.unitCostCents),
        r.keeperName ? ledesName(r.keeperName) : "",
        "",
        invoice.clientMatterCode ?? "",
      ].join("|"),
    );
  };
  /** An amount on the invoice as a whole: no hours and no unit cost. */
  const level = (cents: number, description: string, date: string, type: "IF" | "IE" = adjustmentType) =>
    add({ type, units: "1", adjustmentCents: cents, totalCents: cents, date, description, unitCostCents: null });

  for (const l of invoice.lines) {
    const date = l.date ?? invoice.issuedOn;
    if (l.kind === "time") {
      add({
        type: "F",
        units: units(billedHours(l, invoice.incrementMinutes)),
        adjustmentCents: l.listCents === null ? 0 : l.amountCents - l.listCents,
        totalCents: l.amountCents,
        date,
        task: l.taskCode,
        // The format allows an activity only beside a task.
        activity: l.taskCode ? l.activityCode : null,
        keeperId: l.timekeeperId,
        keeperName: l.timekeeperName,
        description: l.description,
        unitCostCents: l.rateCents,
      });
    } else if (l.kind === "expense") {
      add({
        type: "E",
        units: units(l.quantity ?? 1),
        adjustmentCents: l.listCents === null ? 0 : l.amountCents - l.listCents,
        totalCents: l.amountCents,
        date,
        expense: l.expenseCode ?? EXPENSE_CODES.other,
        description: l.description,
        unitCostCents: l.rateCents,
      });
    } else level(l.amountCents, l.description || (l.kind === "flat_fee" ? "Flat fee" : "Adjustment"), date, l.kind === "flat_fee" ? "IF" : adjustmentType);
  }
  if (invoice.discountCents > 0) level(-invoice.discountCents, "Discount", invoice.issuedOn);
  if (invoice.taxCents > 0) {
    add({ type: "E", units: units(1), adjustmentCents: 0, totalCents: invoice.taxCents, date: invoice.issuedOn, expense: EXPENSE_CODES.other, description: invoice.taxName || "Sales tax", unitCostCents: invoice.taxCents });
  }
  if (sum !== invoice.totalCents) throw new Error(`the lines come to ${sum} cents and the invoice to ${invoice.totalCents}`);
  return ["LEDES1998B", LEDES_FIELDS.join("|"), ...records].map((r) => `${r}[]\r\n`).join("");
}

/** What a client's system may refuse, said before the file is downloaded. Empty when nothing stands out. */
export function ledesGaps(lines: readonly Pick<LedesLine, "kind" | "taskCode" | "timekeeperName">[]): { noTask: number; noKeeper: number } {
  const time = lines.filter((l) => l.kind === "time");
  return { noTask: time.filter((l) => !l.taskCode).length, noKeeper: time.filter((l) => !l.timekeeperName).length };
}
