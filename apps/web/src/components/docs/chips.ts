/*
 * Smart chips' pure parts (Task 12). A chip is an inline atom, `mention`, naming a colleague, a client,
 * a matter, a document or a date by `{ kind, id, label, date }`: the label is what the document says
 * (and what its text, search and find read), kept as it was when the chip went in, so a chip whose
 * record someone can't open still reads the same. An @ opens the menu by main's mention field's rules
 * (components/crm/mention-field.tsx): never right after a letter, digit or an email address's
 * characters, and never for a query past 40 characters. Today and Tomorrow are the person's own days.
 */

/** What a chip can name. */
export const CHIP_KINDS = ["person", "client", "matter", "document", "date"] as const;
export type ChipKind = (typeof CHIP_KINDS)[number];

/** A chip as the document keeps it. `date` is the day a date chip names, YYYY-MM-DD; null on the others. */
export interface ChipAttrs {
  kind: ChipKind;
  id: string | null;
  label: string;
  date: string | null;
}

/** A label is kept to this many characters, as a document's title is. */
const LONGEST_LABEL = 200;

/** Letters, digits and what an email address uses: an @ after one of these is inside a word. */
const WORDY = /[\p{L}\p{N}._%+-]/u;
/** Past this many characters after an @, it's not a name being typed. */
export const LONGEST_QUERY = 40;

/**
 * The @ that the text before the caret ends in, and what's been typed after it: null when there's none
 * the menu answers (an @ inside a word, a query that starts with a space or runs past 40 characters, a
 * line break between). `text` is the caret's line up to the caret, a chip in it as one character.
 */
export function chipQueryAt(text: string): { at: number; query: string } | null {
  const caret = text.length;
  for (let i = caret - 1; i >= 0 && caret - i <= LONGEST_QUERY + 1; i--) {
    const ch = text[i]!;
    if (ch === "\n") return null;
    if (ch !== "@") continue;
    if (i > 0 && WORDY.test(text[i - 1]!)) return null;
    const query = text.slice(i + 1);
    return /^\s/.test(query) ? null : { at: i, query };
  }
  return null;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day as a UTC midnight, or null when it isn't a calendar day. */
function dayTime(day: string): number | null {
  const m = ISO_DAY.exec(day);
  if (!m) return null;
  const [year, month, date] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = Date.UTC(year, month - 1, date);
  const back = new Date(at);
  return back.getUTCFullYear() === year &&
    back.getUTCMonth() === month - 1 &&
    back.getUTCDate() === date
    ? at
    : null;
}

const LABEL_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** A date chip's label, in Google Docs' default form: "Dec 13, 2026". Empty for what isn't a day. */
export function dateLabel(day: string): string {
  const at = dayTime(day);
  return at === null ? "" : LABEL_FORMAT.format(at);
}

/** The calendar day `at` falls on in a time zone, `plusDays` later, as YYYY-MM-DD. */
export function dayIn(timeZone: string, at: Date, plusDays = 0): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at))
    p[part.type] = part.value;
  const day = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + plusDays));
  return day.toISOString().slice(0, 10);
}

/** The time zone this browser keeps: the person's own. */
export function ownTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** One of the menu's dates: Today and Tomorrow with their days, or Date…, which opens a date picker. */
export interface DateOption {
  key: "today" | "tomorrow" | "pick";
  label: string;
  date: string | null;
  detail: string | null;
}

/** The menu's dates whose name starts with what's typed (case blind): all three when nothing is. */
export function dateOptions(query: string, timeZone: string, now: Date): DateOption[] {
  const today = dayIn(timeZone, now);
  const tomorrow = dayIn(timeZone, now, 1);
  const all: DateOption[] = [
    { key: "today", label: "Today", date: today, detail: dateLabel(today) },
    { key: "tomorrow", label: "Tomorrow", date: tomorrow, detail: dateLabel(tomorrow) },
    { key: "pick", label: "Date…", date: null, detail: null },
  ];
  const typed = query.trim().toLocaleLowerCase();
  if (!typed) return all;
  return all.filter((o) => o.label.replace("…", "").toLocaleLowerCase().startsWith(typed));
}

const isKind = (value: unknown): value is ChipKind =>
  typeof value === "string" && (CHIP_KINDS as readonly string[]).includes(value);

/**
 * A chip's attributes from what a document or the clipboard holds, or null when it isn't one: an unknown
 * kind, a record's chip with no label, a date chip whose date isn't a day. A date chip's label is its
 * date's, whatever was stored.
 */
export function chipAttrs(raw: Record<string, unknown>): ChipAttrs | null {
  if (!isKind(raw.kind)) return null;
  const id = typeof raw.id === "string" && raw.id ? raw.id : null;
  if (raw.kind === "date") {
    const date = typeof raw.date === "string" ? raw.date : "";
    const label = dateLabel(date);
    return label ? { kind: "date", id: null, label, date } : null;
  }
  const label =
    typeof raw.label === "string" ? raw.label.trim().slice(0, LONGEST_LABEL).trim() : "";
  return label ? { kind: raw.kind, id, label, date: null } : null;
}
