import { TRIAL_DAYS } from "@/components/site/links";

const DAY = 24 * 60 * 60 * 1000;

/** Days left in a trial that began then, the current one counted: 7 on the first day, 1 on the last, null after it. */
export function trialDaysLeft(began: string | null, now: Date): number | null {
  if (!began) return null;
  const left = Math.ceil((new Date(began).getTime() + TRIAL_DAYS * DAY - now.getTime()) / DAY);
  return left > 0 ? Math.min(left, TRIAL_DAYS) : null;
}
