/** The recorder's request cap: CourtListener's free tier allows 50 requests an hour. */
export const DEFAULT_RECORD_CAP = 40;
export const MAX_RECORD_CAP = 50;

/**
 * `--max=<n>` for `record:cl`: a whole number from 1 to 50, else the default. A value that isn't a number
 * falls back to the default cap; it never turns the cap off.
 */
export function recordCap(arg: string | undefined): number {
  if (arg === undefined || !/^\d+$/.test(arg.trim())) return DEFAULT_RECORD_CAP;
  const n = Number(arg.trim());
  return n >= 1 && n <= MAX_RECORD_CAP ? n : DEFAULT_RECORD_CAP;
}
