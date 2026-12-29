/*
 * A fee table in an agreement's text: what the firm charges for, how, and what it comes to. It's a block of the body
 * with its rows as they were filled in, so it's locked with the text when that's sent and reads the same to everyone.
 * The arithmetic is Invoicing's (core/billing): whole cents, and nothing here rounds.
 */
import { formatMoney, lineAmountCents, MAX_CENTS, parseMoney } from "../billing/money";
import type { PMDoc, PMNode } from "./markup";

export const FEE_TABLE = "agreementFeeTable";

/** By the hour, one price for the work, or so many at a price each. */
export const FEE_CHARGES = ["flat", "hourly", "each"] as const;
export type FeeCharge = (typeof FEE_CHARGES)[number];
export const FEE_CHARGE_LABELS: Record<FeeCharge, string> = { flat: "Flat fee", hourly: "By the hour", each: "Quantity" };

export interface FeeRow {
  service: string;
  /** A line under it, for what's included; null for none. */
  detail: string | null;
  charge: FeeCharge;
  /** The price: for the work, for an hour, or for one. Null while nobody has filled it in, and then it can't be sent. */
  cents: number | null;
  /** How many, for a price each; 1 for anything else. */
  quantity: number;
}

export const FEE_ROWS_MAX = 30;
export const FEE_SERVICE_MAX = 200;
export const FEE_DETAIL_MAX = 500;
export const FEE_QUANTITY_MAX = 999;

/** What a price that isn't there yet reads as. */
const NO_PRICE = "[price]";

/** A variable in a row's words, as it reads while it's empty: "[Matter.Name]". Typed the way a template writes one, "{{Matter.Name}}", it's the same. */
const KEY = "[A-Za-z][A-Za-z0-9]*\\.[A-Za-z][A-Za-z0-9]*";
const TYPED_KEY = new RegExp(`\\{\\{\\s*(${KEY})\\s*\\}\\}`, "g");
const KEYS = new RegExp(`\\[(${KEY})\\]`);

const words = (raw: unknown) => (typeof raw === "string" ? raw.replace(TYPED_KEY, "[$1]").replace(/\s+/g, " ").trim() : "");

/** A row's words in order: plain text, and the variables in it. */
export function feeWords(text: string): ({ text: string } | { key: string })[] {
  // Splitting on a pattern with a group puts what it caught at every second place.
  return text.split(KEYS).flatMap((part, i): ({ text: string } | { key: string })[] => (i % 2 ? [{ key: part }] : part ? [{ text: part }] : []));
}

/** The variables a table's words use, each once, in reading order. */
export const feeVariables = (rows: readonly FeeRow[]): string[] => [
  ...new Set(rows.flatMap((r) => [r.service, r.detail ?? ""]).flatMap(feeWords).flatMap((w) => ("key" in w ? [w.key] : []))),
];

/** The rows with every variable that has a value replaced by it; one without still reads as its name in brackets. */
export function fillFeeRows(rows: readonly FeeRow[], values: Readonly<Record<string, string>>): FeeRow[] {
  const fill = (text: string) =>
    feeWords(text)
      .map((w) => ("key" in w ? values[w.key]?.trim().replace(/\s+/g, " ") || `[${w.key}]` : w.text))
      .join("");
  return rows.map((r) => ({ ...r, service: fill(r.service), detail: r.detail === null ? null : fill(r.detail) }));
}

/**
 * The rows a table's attributes hold, tidied. A row whose charge or count can't be read loses its price too, so
 * nothing is sent at a price that means something else; one that says nothing goes. Nothing is cut to fit: a table
 * that's too long is refused where a text is saved (feeTableTooLong), so no fee or term goes missing unseen.
 */
export function feeRows(raw: unknown): FeeRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: FeeRow[] = [];
  for (const r of raw) {
    if (typeof r !== "object" || r === null) continue;
    const { service, detail, charge, cents, quantity } = r as Record<string, unknown>;
    const known = FEE_CHARGES.includes(charge as FeeCharge);
    const how = known ? (charge as FeeCharge) : "flat";
    const counted = Number.isInteger(quantity) && (quantity as number) >= 1 && (quantity as number) <= FEE_QUANTITY_MAX;
    const priced = known && (how !== "each" || counted) && Number.isInteger(cents) && (cents as number) >= 0 && (cents as number) <= MAX_CENTS;
    const row: FeeRow = {
      service: words(service),
      detail: words(detail) || null,
      charge: how,
      cents: priced ? (cents as number) : null,
      quantity: how === "each" && counted ? (quantity as number) : 1,
    };
    if (row.service || row.detail || row.cents !== null) rows.push(row);
  }
  return rows;
}

/** Why a table can't be kept: more rows or longer words than it holds; null when it can. */
export function feeTableTooLong(rows: readonly FeeRow[]): string | null {
  // By characters, so an emoji counts as one.
  const over = (text: string | null, most: number) => text !== null && Array.from(text).length > most;
  if (rows.length > FEE_ROWS_MAX) return `A fee table holds up to ${FEE_ROWS_MAX} services.`;
  if (rows.some((r) => over(r.service, FEE_SERVICE_MAX))) return `A service in a fee table is up to ${FEE_SERVICE_MAX} characters.`;
  if (rows.some((r) => over(r.detail, FEE_DETAIL_MAX))) return `What's included in a fee table is up to ${FEE_DETAIL_MAX} characters a service.`;
  return null;
}

export const feeRowsOf = (node: PMNode): FeeRow[] => feeRows(node.attrs?.rows);

/** What a row comes to; null for work by the hour, which comes to what's worked, and while its price is missing. */
export const feeAmount = (r: FeeRow): number | null =>
  r.cents === null || r.charge === "hourly" ? null : lineAmountCents({ kind: "flat_fee", quantity: r.quantity, rateCents: r.cents }, 1);

/** How a row is priced, in words: "Flat fee", "$450.00 an hour", "4 × $75.00". */
export function feePrice(r: FeeRow): string {
  if (r.charge === "flat") return "Flat fee";
  const price = r.cents === null ? NO_PRICE : formatMoney(r.cents);
  return r.charge === "hourly" ? `${price} an hour` : `${r.quantity} × ${price}`;
}

/** A row's amount as the table shows it. */
export function feeAmountText(r: FeeRow): string {
  if (r.charge === "hourly") return "As worked";
  const amount = feeAmount(r);
  return amount === null ? NO_PRICE : formatMoney(amount);
}

/**
 * What the table comes to. `cents` is null when nothing in it has an amount of its own: a table of hourly rates has no
 * total. `hourly`: some of the work is by the hour, so it isn't in the total, and the table has to say so.
 */
export function feeTotal(rows: readonly FeeRow[]): { cents: number | null; hourly: boolean } {
  const amounts = rows.map(feeAmount).filter((a): a is number => a !== null);
  return { cents: amounts.length ? amounts.reduce((a, b) => a + b, 0) : null, hourly: rows.some((r) => r.charge === "hourly") };
}

/** Under a total that isn't the whole of it. */
export const HOURLY_NOTE = "Work by the hour is billed as it's done and isn't in this total.";

/** The table as lines of text, for whatever reads an agreement as words: its cells in the order the page has them, so a line Spector quotes is found there. */
export function feeTableLines(rows: readonly FeeRow[]): string[] {
  const lines = rows.map((r) => [r.service || "[service]", ...(r.detail ? [r.detail] : []), feePrice(r), feeAmountText(r)].join(" | "));
  const { cents, hourly } = feeTotal(rows);
  if (cents !== null) lines.push(["Total", ...(hourly ? [HOURLY_NOTE] : []), formatMoney(cents)].join(" | "));
  return lines;
}

/** The first line of a fee table in markup; each line after it is a row. */
export const FEES_MARKUP = "[[fees]]";

/** A fee table in the templates' markup, a row a line: "Lease review | flat | 1,500.00 | Two rounds of changes", with "hourly" or how many in the second place. */
export function feeTableMarkup(rows: readonly FeeRow[]): string {
  const cell = (text: string) =>
    feeWords(text)
      .map((w) => ("key" in w ? `{{${w.key}}}` : w.text.replaceAll("|", "/")))
      .join("");
  const line = (r: FeeRow) =>
    [cell(r.service), r.charge === "each" ? String(r.quantity) : r.charge, r.cents === null ? "" : formatMoney(r.cents).slice(1), ...(r.detail ? [cell(r.detail)] : [])].join(" | ");
  return [FEES_MARKUP, ...rows.map(line)].join("\n");
}

/** A line that reads as a fee table's row: three cells or more, or a service and how it's charged. */
const ROW_LINE = /^[^|]+\|(?:[^|]*\||\s*(?:flat|hourly|\d+)\s*$)/i;

/** Markup with each fee table as one block, however its lines were spaced: apart from the text before it, with no blank line among its rows. */
export function feeTablesApart(markup: string): string {
  if (!markup.includes(FEES_MARKUP)) return markup;
  const out: string[] = [];
  let inTable = false;
  let blanks = 0;
  for (const line of markup.split("\n")) {
    if (line.trim() === FEES_MARKUP) {
      out.push("", FEES_MARKUP);
      inTable = true;
      blanks = 0;
    } else if (inTable && !line.trim()) blanks += 1;
    else if (inTable && blanks > 0 && !ROW_LINE.test(line)) {
      out.push("", line);
      inTable = false;
    } else {
      out.push(line);
      blanks = 0;
    }
  }
  return out.join("\n");
}

/** The rows of a block of markup that's a fee table; null for any other block, and for one with no rows. */
export function feeRowsInMarkup(block: string): FeeRow[] | null {
  const [first, ...lines] = block.split("\n");
  if (first!.trim() !== FEES_MARKUP) return null;
  const rows = feeRows(
    lines.map((l) => {
      const [service, how = "", price = "", ...detail] = l.split("|").map((c) => c.trim());
      const each = /^\d+$/.test(how);
      return { service, charge: each ? "each" : how.toLowerCase(), quantity: each ? Number(how) : 1, cents: price ? parseMoney(price) : null, detail: detail.join(" / ") };
    }),
  );
  return rows.length > 0 ? rows : null;
}

/**
 * What keeps a table from being sent: a service without a name, or without a price, in the order of the text, each
 * once. With the agreement's `values`, a variable in it that has none as well. The database holds a send to the same
 * (private.agreement_fees_ready): a change here is a change there.
 */
export function feeTableGaps(doc: PMDoc, values?: Readonly<Record<string, string>>): string[] {
  const gaps = new Set<string>();
  for (const n of doc.content) {
    if (n.type !== FEE_TABLE) continue;
    const rows = feeRowsOf(n);
    if (values) for (const key of feeVariables(rows)) if (!values[key]?.trim()) gaps.add(`${key} is empty.`);
    for (const r of rows) {
      if (!r.service) gaps.add("A row in the fee table doesn't say what it's for.");
      else if (r.cents === null) gaps.add(`${r.service} has no price in the fee table.`);
    }
  }
  return [...gaps];
}
