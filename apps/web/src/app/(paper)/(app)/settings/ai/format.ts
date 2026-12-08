/** Dollars for the work log: cents once a run costs a cent, four places below that. */
export function formatUsd(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

/** How far `timeZone`'s clock runs ahead of UTC at `at`, in milliseconds. */
function zoneOffset(timeZone: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return asUtc - (at.getTime() - at.getMilliseconds());
}

/** Midnight on the first of this month in the firm's time zone, as an instant. */
export function monthStart(timeZone: string, now: Date = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const midnightUtc = Date.UTC(+parts.year!, +parts.month! - 1, 1);
  // Guess the offset at UTC midnight, then take the offset at the guessed instant, which is the
  // first itself: right even when the zone changes its clocks around the turn of the month.
  const guess = midnightUtc - zoneOffset(timeZone, new Date(midnightUtc));
  return new Date(midnightUtc - zoneOffset(timeZone, new Date(guess)));
}
