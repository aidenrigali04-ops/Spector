import { feeAmount, type FeeRow } from "../agreements/fee-table";
import { formatHours, formatMoney, type LineKind } from "./money";

/*
 * The pre-bill check (M5, Slice 6): a draft's lines beside the rest of the file, worked out by code. It finds what a
 * person reviewing a bill looks for: work billed twice, a rate that isn't the one on file, work after the matter
 * closed, a hearing that never happened, and fees the signed agreement doesn't allow. It never changes the draft, and
 * it says what it couldn't compare, so a short list is never taken for a clean bill.
 */

export interface PrebillLine {
  kind: LineKind;
  /** The day of the work, or of the expense, YYYY-MM-DD. */
  entryDate: string | null;
  timekeeperId: string | null;
  timekeeperName: string | null;
  description: string;
  minutes: number | null;
  rateCents: number;
  amountCents: number;
  noCharge: boolean;
  /** What that person charges on this matter on the day of the work; null when no rate is on file. */
  rateOnFileCents: number | null;
  /** The meeting it was logged from was canceled. */
  meetingCanceled: boolean;
}

/** A line on another invoice of the same matter. */
export interface BilledLine {
  invoiceId: string;
  /** Null on a draft. */
  number: string | null;
  kind: LineKind;
  entryDate: string | null;
  timekeeperId: string | null;
  description: string;
  minutes: number | null;
  amountCents: number;
}

/** A hearing, deposition or consultation on the matter's calendar. */
export interface PrebillEvent {
  kind: "hearing" | "deposition" | "consultation";
  title: string;
  day: string;
  deleted: boolean;
}

export interface PrebillAgreement {
  id: string;
  title: string;
  /** Everyone has signed it. */
  signed: boolean;
  /** On this matter, and not on the client alone. */
  onMatter: boolean;
  /** The rows of every fee table in it; empty when it has none. */
  fees: readonly FeeRow[];
}

export interface PrebillInput {
  /** Billing's today, on the firm's clock. */
  today: string;
  lines: readonly PrebillLine[];
  elsewhere: readonly BilledLine[];
  /** The day the matter closed; null while it's open. */
  closedOn: string | null;
  events: readonly PrebillEvent[];
  /** The matter's agreements and its client's own, signed or out for signature. */
  agreements: readonly PrebillAgreement[];
  /** Flat fees on the matter's other invoices, not counting void ones. */
  flatElsewhereCents: number;
}

export const PREBILL_KINDS = ["duplicate", "billed", "long_day", "rate", "closed", "future", "calendar", "agreement", "fees"] as const;
export type PrebillKind = (typeof PREBILL_KINDS)[number];

export interface PrebillFinding {
  kind: PrebillKind;
  /** The lines it's about, counted from 1 as the editor counts them. Empty: the draft as a whole. */
  lines: number[];
  text: string;
  /** What to open to look at it. */
  opens: { type: "invoice" | "agreement"; id: string; label: string } | null;
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const day = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));

const LIST = new Intl.ListFormat("en-US", { type: "conjunction" });
const MONEY = (cents: Iterable<number>) => LIST.format([...new Set(cents)].sort((a, b) => a - b).map(formatMoney));

/** "Line 3", "Lines 2 and 5". */
export const lineWords = (lines: readonly number[]): string => `${lines.length === 1 ? "Line" : "Lines"} ${LIST.format(lines.map(String))}`;
const s = (lines: readonly number[]) => (lines.length === 1 ? "s" : "");

/** Words as they're compared: case, punctuation and spacing don't make two entries different work. */
const said = (text: string) => text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

type Work = Pick<BilledLine, "kind" | "entryDate" | "timekeeperId" | "description" | "minutes" | "amountCents">;

/** What makes two lines the same work: who, the day, how long and the words. Null for a line that doesn't say enough. */
function workKey(l: Work): string | null {
  const words = said(l.description);
  if (!l.entryDate || !words) return null;
  if (l.kind === "time") return l.timekeeperId && l.minutes ? JSON.stringify(["time", l.timekeeperId, l.entryDate, l.minutes, words]) : null;
  return l.kind === "expense" ? JSON.stringify(["expense", l.entryDate, l.amountCents, words]) : null;
}

/** On one draft, an expense typed with no day is the same as another: next month's copies are on another invoice. */
const draftKey = (l: Work) => (l.kind === "expense" && !l.entryDate && said(l.description) ? JSON.stringify(["undated", l.amountCents, said(l.description)]) : workKey(l));

function grouped<T>(items: Iterable<T>, key: (item: T) => string | null): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === null) continue;
    const found = groups.get(k);
    if (found) found.push(item);
    else groups.set(k, [item]);
  }
  return [...groups.values()];
}

/** The word a bill would have for each kind of event. */
const EVENT_WORDS: Record<PrebillEvent["kind"], RegExp> = { hearing: /\bhearings?\b/i, deposition: /\b(?:depositions?|depos?)\b/i, consultation: /\bconsult(?:ation)?s?\b/i };
const A_DAY = 24 * 60;

export function prebillFindings(input: PrebillInput): PrebillFinding[] {
  const found: PrebillFinding[] = [];
  const add = (kind: PrebillKind, at: { n: number }[], text: string, opens: PrebillFinding["opens"] = null) => found.push({ kind, lines: at.map((l) => l.n), text, opens });
  const all = input.lines.map((l, i) => ({ ...l, n: i + 1 }));
  const time = all.filter((l) => l.kind === "time");
  /** What the client pays for: work at no charge can't be billed twice, or at the wrong rate. */
  const charged = all.filter((l) => !l.noCharge);

  for (const same of grouped(charged, draftKey).filter((g) => g.length > 1)) {
    const l = same[0]!;
    const what = l.kind === "time" ? `${l.timekeeperName ?? "The same person"}, ${formatHours(l.minutes!)} h` : formatMoney(l.amountCents);
    add("duplicate", same, `${lineWords(same.map((x) => x.n))} bill the same ${l.kind === "time" ? "work" : "expense"}: ${what}${l.entryDate ? ` on ${day(l.entryDate)}` : ""}, in the same words.`);
  }

  const before = new Map<string, BilledLine>();
  for (const b of input.elsewhere) {
    const key = workKey(b);
    // An invoice with a number says more than another draft.
    if (key && (!before.has(key) || (b.number && !before.get(key)!.number))) before.set(key, b);
  }
  for (const same of grouped(charged.filter((l) => before.has(workKey(l) ?? "")), (l) => before.get(workKey(l)!)!.invoiceId)) {
    const b = before.get(workKey(same[0]!)!)!;
    const lines = same.map((l) => l.n);
    add("billed", same, `${lineWords(lines)} look${s(lines)} billed already: the same entr${lines.length === 1 ? "y is" : "ies are"} on ${b.number ?? "another draft"}.`, { type: "invoice", id: b.invoiceId, label: b.number ? `Open ${b.number}` : "Open the draft" });
  }

  for (const one of grouped(time.filter((l) => l.entryDate && l.timekeeperId), (l) => `${l.timekeeperId} ${l.entryDate}`)) {
    const minutes = one.reduce((sum, l) => sum + (l.minutes ?? 0), 0);
    if (minutes > A_DAY) add("long_day", one, `${one[0]!.timekeeperName ?? "One person"} has ${formatHours(minutes)} h on ${day(one[0]!.entryDate!)}, which is more than a day.`);
  }

  const offRate = charged.filter((l) => l.kind === "time" && l.rateOnFileCents !== null && l.rateCents !== l.rateOnFileCents);
  for (const same of grouped(offRate, (l) => `${l.timekeeperId} ${l.rateCents} ${l.rateOnFileCents}`)) {
    const l = same[0]!;
    const lines = same.map((x) => x.n);
    const days = new Set(same.map((x) => x.entryDate));
    add("rate", same, `${lineWords(lines)} bill${s(lines)} ${l.timekeeperName ?? "a timekeeper"} at ${formatMoney(l.rateCents)} an hour. The rate on file ${days.size === 1 && l.entryDate ? `for ${day(l.entryDate)}` : "for those days"} is ${formatMoney(l.rateOnFileCents!)}.`);
  }

  if (input.closedOn) {
    const late = all.filter((l) => l.entryDate && l.entryDate > input.closedOn!);
    if (late.length) add("closed", late, `${lineWords(late.map((l) => l.n))} ${late.length === 1 ? "is" : "are"} dated after the matter closed on ${day(input.closedOn)}.`);
  }
  const future = all.filter((l) => l.entryDate && l.entryDate > input.today);
  if (future.length) add("future", future, `${lineWords(future.map((l) => l.n))} ${future.length === 1 ? "is" : "are"} dated after today.`);

  for (const l of charged.filter((x) => x.kind === "time")) {
    if (l.meetingCanceled) {
      add("calendar", [l], `Line ${l.n} was logged from a meeting that was canceled.`);
      continue;
    }
    const gone = input.events.find((e) => e.deleted && e.day === l.entryDate && EVENT_WORDS[e.kind].test(l.description) && !input.events.some((x) => !x.deleted && x.kind === e.kind && x.day === e.day));
    if (gone) add("calendar", [l], `Line ${l.n} bills a ${gone.kind} on ${day(gone.day)}. The one on the calendar that day, “${gone.title}”, was deleted.`);
  }

  agreementFindings(input, charged, add);
  return found;
}

function agreementFindings(
  input: PrebillInput,
  charged: readonly (PrebillLine & { n: number })[],
  add: (kind: PrebillKind, at: { n: number }[], text: string, opens?: PrebillFinding["opens"]) => void,
): void {
  const link = (a: PrebillAgreement) => ({ type: "agreement" as const, id: a.id, label: `Open “${a.title}”` });
  const signed = input.agreements.filter((a) => a.signed);
  if (!signed.length) {
    const out = input.agreements[0];
    if (out) add("agreement", [], `“${out.title}” isn't signed by everyone yet, so there are no agreed fees to compare with.`, link(out));
    else add("agreement", [], "No signed agreement is on file for this matter, so there are no agreed fees to compare with.");
    return;
  }
  // What was agreed for this matter comes before what was agreed with the client.
  const priced = signed.filter((a) => a.fees.length);
  const terms = priced.some((a) => a.onMatter) ? priced.filter((a) => a.onMatter) : priced;
  if (!terms.length) {
    const read = signed.find((a) => a.onMatter) ?? signed[0]!;
    const words = signed.length === 1 ? `“${read.title}” has no fee table, so its terms weren't compared. Read it` : "None of the signed agreements has a fee table, so their terms weren't compared. Read them";
    add("agreement", [], `${words} before you finalize.`, link(read));
    return;
  }
  const rows = terms.flatMap((a) => a.fees);
  const from = link(terms[0]!);
  const hourly = charged.filter((l) => l.kind === "time" && l.amountCents > 0);
  const rates = rows.filter((r) => r.charge === "hourly" && r.cents !== null).map((r) => r.cents!);
  if (hourly.length && !rates.length) {
    add("fees", hourly, `${lineWords(hourly.map((l) => l.n))} bill${s(hourly.map((l) => l.n))} by the hour, and the signed agreement's fee table has no hourly rate.`, from);
  } else if (rates.length) {
    for (const off of grouped(hourly.filter((l) => !rates.includes(l.rateCents)), (l) => String(l.rateCents))) {
      const lines = off.map((l) => l.n);
      const agreed = new Set(rates);
      add("fees", off, `${lineWords(lines)} bill${s(lines)} ${formatMoney(off[0]!.rateCents)} an hour. The signed agreement's rate${agreed.size === 1 ? " is" : "s are"} ${MONEY(agreed)}.`, from);
    }
  }
  // Only a matter's own agreement says what its flat fees come to: a client's covers other matters too.
  const flat = charged.filter((l) => l.kind === "flat_fee");
  const agreed = rows.reduce((sum, r) => sum + (feeAmount(r) ?? 0), 0);
  const billed = input.flatElsewhereCents + flat.reduce((sum, l) => sum + l.amountCents, 0);
  if (flat.length && agreed > 0 && billed > agreed && terms.every((a) => a.onMatter))
    add("fees", flat, `Flat fees on this matter come to ${formatMoney(billed)} with this draft. The signed agreement has ${formatMoney(agreed)}.`, from);
}
