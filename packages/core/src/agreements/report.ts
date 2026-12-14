/*
 * Agreements' reports, as PandaDoc's: of what the firm sent in a period, how much was viewed and signed, how long
 * signing took and what it was worth, for the firm and by owner and by template. The page and the chat read the
 * same numbers.
 */

export const REPORT_PERIODS = ["30d", "90d", "year", "all"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export const DEFAULT_REPORT_PERIOD: ReportPeriod = "90d";

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  year: "This year",
  all: "All time",
};

/** The period in an address, or the default for anything else. */
export function parseReportPeriod(value: string | null | undefined): ReportPeriod {
  return REPORT_PERIODS.find((p) => p === value) ?? DEFAULT_REPORT_PERIOD;
}

/** The reports page's address: the default period isn't written. */
export function reportHref(period: ReportPeriod): string {
  return period === DEFAULT_REPORT_PERIOD ? "/agreements/reports" : `/agreements/reports?period=${period}`;
}

/** "67%", of a whole; nothing when there's nothing to take it of. */
export function rateText(part: number, whole: number): string | null {
  if (whole <= 0) return null;
  return `${Math.round((part / whole) * 100)}%`;
}

/** How long signing took, as a lawyer would say it: "under an hour", "5 hours", "a day", "3 days", "2 weeks". */
export function durationText(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
  const hours = seconds / 3600;
  if (hours < 1) return "under an hour";
  // Rounded first, so 23½ hours reads "a day", not "24 hours".
  const h = Math.round(hours);
  if (h < 24) return h === 1 ? "an hour" : `${h} hours`;
  const days = Math.round(hours / 24);
  if (days < 14) return days === 1 ? "a day" : `${days} days`;
  const weeks = Math.round(days / 7);
  return `${weeks} weeks`;
}

/** One line of a report: the firm, one owner or one template. */
export interface ReportLine {
  /** The owner's or template's id; null for the firm, or for agreements started without a template. */
  id: string | null;
  name: string;
  /** Sent in the period, and what has become of them since. */
  sent: number;
  viewed: number;
  completed: number;
  declined: number;
  expired: number;
  voided: number;
  /** Still out for signature. */
  open: number;
  /** The middle time from sending to the last signature, of those completed. */
  medianSeconds: number | null;
  /** What the completed ones are worth, by currency. */
  value: { currency: string; cents: number }[];
}

export interface AgreementReport {
  period: ReportPeriod;
  /** When the period starts, as an instant (ISO, with its offset); null for all time. "This year" is January 1 in the firm's time. */
  since: string | null;
  firm: ReportLine;
  byOwner: ReportLine[];
  byTemplate: ReportLine[];
}
