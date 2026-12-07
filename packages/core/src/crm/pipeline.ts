import { calendarDaysBetween } from "./time";

/*
 * A matter's place in the firm's pipelines: how long it has sat in its stage, on the firm's calendar,
 * and the properties a matter carries through intake. The values are the database's enums, in order.
 */

/** Whole days on the firm's calendar since the matter last entered its stage: 0 on the day it moved. */
export function daysInStage(enteredAt: string, now: Date, timeZone: string): number {
  return Math.max(0, calendarDaysBetween(new Date(enteredAt), now, timeZone));
}

/**
 * Whether a matter has sat in its stage too long. A stage with no limit (Open, Closed) never stalls;
 * on the limit's own day the matter hasn't stalled yet, and on the day after it has.
 */
export function isStalled(enteredAt: string, stalledAfterDays: number | null, now: Date, timeZone: string): boolean {
  return stalledAfterDays !== null && daysInStage(enteredAt, now, timeZone) > stalledAfterDays;
}

export type FeeTerms = "hourly" | "flat_fee" | "contingency" | "retainer" | "pro_bono";
export type ConflictsStatus = "not_started" | "in_review" | "cleared" | "conflict";
export type EngagementStatus = "not_sent" | "sent" | "signed" | "declined";
/** The properties an admin can require before a matter moves into a stage. */
export type RequirableProperty = "practice_area" | "jurisdiction" | "fee_terms" | "lead_id" | "originating_id";

export const FEE_TERMS: { value: FeeTerms; label: string }[] = [
  { value: "hourly", label: "Hourly" },
  { value: "flat_fee", label: "Flat fee" },
  { value: "contingency", label: "Contingency" },
  { value: "retainer", label: "Retainer" },
  { value: "pro_bono", label: "Pro bono" },
];

export const CONFLICTS_STATUSES: { value: ConflictsStatus; label: string }[] = [
  { value: "not_started", label: "Not started" },
  { value: "in_review", label: "In review" },
  { value: "cleared", label: "Cleared" },
  { value: "conflict", label: "Conflict" },
];

export const ENGAGEMENT_STATUSES: { value: EngagementStatus; label: string }[] = [
  { value: "not_sent", label: "Not sent" },
  { value: "sent", label: "Sent" },
  { value: "signed", label: "Signed" },
  { value: "declined", label: "Declined" },
];

export const REQUIRABLE_PROPERTIES: { value: RequirableProperty; label: string }[] = [
  { value: "practice_area", label: "Practice area" },
  { value: "jurisdiction", label: "Jurisdiction" },
  { value: "fee_terms", label: "Fee terms" },
  { value: "lead_id", label: "Lead attorney" },
  { value: "originating_id", label: "Originating attorney" },
];

/** What a stage's required properties ask, when one is left empty as the matter moves in. */
export const REQUIRED_MESSAGE: Record<RequirableProperty, string> = {
  practice_area: "Enter the practice area.",
  jurisdiction: "Enter the jurisdiction.",
  fee_terms: "Choose the fee terms.",
  lead_id: "Choose the lead attorney.",
  originating_id: "Choose the originating attorney.",
};
