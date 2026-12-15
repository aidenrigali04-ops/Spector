/* How Agreements writes money, times and the last step, on the list and the agreement's page. */
import { EVENT_LABELS } from "./status";

/** "$5,000" or "$5,000.50": cents as the firm's currency, whole amounts without cents. */
export function money(cents: number | null, currency = "USD"): string {
  if (cents === null) return "";
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/** How many days apart two moments fall on the calendar there: 11 PM on Monday to 1 AM on Wednesday is two. */
function daysBetween(from: Date, to: Date, timeZone: string): number {
  const day = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  return Math.round((Date.parse(day.format(to)) - Date.parse(day.format(from))) / 86400_000);
}

/** "Just now", "5m ago", "3h ago", "Yesterday", "4 days ago", then the date ("Nov 2", "Nov 2, 2025"). */
export function ago(iso: string, now: Date = new Date(), timeZone = "UTC"): string {
  const at = new Date(iso);
  const s = Math.round((now.getTime() - at.getTime()) / 1000);
  if (s < 0) return until(iso, now, timeZone);
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const days = daysBetween(at, now, timeZone);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return dateText(at, now, timeZone);
}

/** A name that isn't one person's: a firm, a trust, an agency. */
const ORGANISATION = /^the\s|,|\b(llc|llp|pllc|lp|inc|incorporated|corp|corporation|co|company|ltd|limited|trust|estate|bank|group|partners|association|foundation)\.?$/i;
const HONORIFIC = /^(mr|mrs|ms|miss|mx|dr|prof|hon|judge|justice|rev|fr|sir|dame)\.?$/i;

/** What someone is called where there's only room for a word: "Marcus", "Dr. Marsh"; an organisation, in full. */
export function shortName(name: string): string {
  const whole = name.trim();
  const words = whole.split(/\s+/);
  if (words.length < 2 || ORGANISATION.test(whole)) return whole;
  return HONORIFIC.test(words[0]!) ? `${words[0]} ${words.at(-1)}` : words[0]!;
}

/** "in 3 days", "in 5h", "tomorrow", for a time ahead (an expiry). */
export function until(iso: string, now: Date = new Date(), timeZone = "UTC"): string {
  const at = new Date(iso);
  const s = Math.round((at.getTime() - now.getTime()) / 1000);
  if (s <= 0) return ago(iso, now, timeZone);
  if (s < 3600) return `in ${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `in ${Math.floor(s / 3600)}h`;
  const days = daysBetween(now, at, timeZone);
  return days === 1 ? "tomorrow" : `in ${days} days`;
}

export function dateText(at: Date, now: Date = new Date(), timeZone = "UTC"): string {
  const sameYear =
    new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone }).format(at) ===
    new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone }).format(now);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone,
  }).format(at);
}

/** "Dec 13, 2026, 2:05 PM": a trail line's time, in full. */
export function stampText(iso: string, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

/** The list's last step: "Viewed by Jordan Pike", "Created by Dana Okafor", "Completed". */
export function lastStepText(kind: string | null, actor: string | null): string {
  if (!kind) return "";
  const label = EVENT_LABELS[kind] ?? kind;
  const who = actor?.replace(/\s*\([^)]*@[^)]*\)\s*$/, "").trim();
  return who ? `${label} by ${who}` : label;
}
