import { fold } from "../crm/search";

/*
 * Time and expenses (M5, Slice 2): durations as lawyers type them, quick entry, the timer's display, and the
 * expense types. Browser-safe.
 */

/** The longest one entry can be: a day. */
const MAX_MINUTES = 24 * 60;

/**
 * Minutes from a duration as typed: decimal hours ("1.5", ".25", "1.5h"), hours and minutes ("1h30m", "1:30"), or
 * minutes ("45m", "90min"). Null for anything else, for nothing, and for more than a day.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase();
  let minutes: number | null = null;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d{1,2}(?:\.\d{1,2})?|\.\d{1,2})h?$/))) minutes = Math.round(Number(m[1]) * 60);
  else if ((m = t.match(/^(\d{1,2})h(?:(\d{1,2})m(?:in)?)?$/))) minutes = Number(m[1]) * 60 + Number(m[2] ?? 0);
  else if ((m = t.match(/^(\d{1,2}):([0-5]\d)$/))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = t.match(/^(\d{1,4})m(?:in)?$/))) minutes = Number(m[1]);
  if (minutes === null || minutes <= 0 || minutes > MAX_MINUTES) return null;
  return minutes;
}

export interface QuickMatter {
  id: string;
  number: string | null;
  name: string;
  clientName: string;
}

export interface QuickEntry {
  minutes: number | null;
  /** The matter the words name, when they name exactly one. */
  matterId: string | null;
  /** Every matter the best phrase fits: one when matterId is set, several when it's ambiguous, none when nothing fit. */
  candidates: string[];
  narrative: string;
}

const words = (text: string) =>
  fold(text)
    .split(/[\s,;·]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);

/** How many words of a matter's phrase a quick entry may spend naming it. */
const MAX_MATTER_WORDS = 4;

/**
 * "1.5 smith v jones draft reply to motion": the time first, then the fewest words that name one matter (each a
 * prefix of a word of its number, name or client), then the narrative. The longest phrase that names a single
 * matter wins; when the best phrase names several, the matter is left for the person to pick.
 */
export function parseQuickEntry(text: string, matters: QuickMatter[]): QuickEntry {
  const raw = text.trim().split(/\s+/).filter(Boolean);
  if (raw.length === 0) return { minutes: null, matterId: null, candidates: [], narrative: "" };
  // "1h 30m" is one duration typed as two words.
  let minutes = parseDuration(raw[0]!);
  let used = minutes === null ? 0 : 1;
  if (minutes !== null && raw.length > 1 && /^\d{1,2}m(in)?$/i.test(raw[1]!) && /h$/i.test(raw[0]!)) {
    const both = parseDuration(raw[0]! + raw[1]!);
    if (both !== null) {
      minutes = both;
      used = 2;
    }
  }
  const rest = raw.slice(used);
  const haystacks = matters.map((m) => ({ id: m.id, tokens: words(`${m.number ?? ""} ${m.name} ${m.clientName}`) }));
  const fits = (phrase: string[]) =>
    haystacks.filter((h) => phrase.every((w) => h.tokens.some((t) => t.startsWith(w)))).map((h) => h.id);

  for (let k = Math.min(MAX_MATTER_WORDS, rest.length); k >= 1; k--) {
    const phrase = words(rest.slice(0, k).join(" "));
    if (phrase.length === 0) continue;
    const found = fits(phrase);
    if (found.length === 1) return { minutes, matterId: found[0]!, candidates: found, narrative: rest.slice(k).join(" ") };
    if (found.length > 1) return { minutes, matterId: null, candidates: found, narrative: rest.join(" ") };
  }
  return { minutes, matterId: null, candidates: [], narrative: rest.join(" ") };
}

/** A running timer's face: "4:07", then "1:04:07". */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** The minutes a stopped timer records: seconds rounded up, at least one. The database does the same. */
export function timerMinutes(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}

/** The types every firm starts with, by the key an expense holds. A firm adds and renames its own (Settings, Invoicing). */
export const EXPENSE_TYPES = ["filing_fee", "court_reporter", "courier", "copies", "travel", "expert", "other"] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

const EXPENSE_LABELS: Record<ExpenseType, string> = {
  filing_fee: "Filing fee",
  court_reporter: "Court reporter",
  courier: "Courier",
  copies: "Copies",
  travel: "Travel",
  expert: "Expert",
  other: "Other",
};

export function expenseTypeLabel(type: string): string {
  return EXPENSE_LABELS[type as ExpenseType] ?? EXPENSE_LABELS.other;
}

export const BILLABLE_KINDS = ["billable", "no_charge", "non_billable"] as const;
export type BillableKind = (typeof BILLABLE_KINDS)[number];
export const BILLABLE_LABELS: Record<BillableKind, string> = {
  billable: "Billable",
  no_charge: "No charge",
  non_billable: "Non-billable",
};

/** Where a piece of work stands with billing, worked out from its invoice line. */
export type WorkState = "unbilled" | "on_draft" | "billed";
export const WORK_STATE_LABELS: Record<WorkState, string> = {
  unbilled: "Unbilled",
  on_draft: "On a draft",
  billed: "Billed",
};
