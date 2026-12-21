import type { CoverMove, CoverState } from "@spector/db";

/** What Settings → Cover says. */
export const COVER_COPY = {
  title: "Cover",
  intro:
    "Let a colleague cover someone's matters for a while. Their access ends on its own at the end date, and tasks nobody touched go back.",
  grant: "Set up cover",
  empty: "No one is covering anyone's matters.",
  notAllowed: "You can't do that here.",
  unavailable: "Cover isn't available right now. Try again in a moment.",
  failed: "That didn't work. Try again.",
  granted: "Cover set up.",
  ended: "Cover ended.",
  asked: "Asked a supervisor to approve the move.",
  approved: "Task moved.",
  declined: "Move declined.",
  reviewed: "Marked as reviewed.",
} as const;

export const STATE_LABEL: Record<CoverState, string> = {
  scheduled: "Starts later",
  live: "Covering now",
  ended: "Ended",
};

/** A move as its row says it. */
export function moveLabel(m: Pick<CoverMove, "status" | "outcome" | "reviewed">): string {
  if (m.status === "pending") return "Waiting for a supervisor";
  if (m.status === "declined") return "Declined";
  if (m.status === "lapsed") return "Not decided before the cover ended";
  switch (m.outcome) {
    case "returned":
      return "Returned";
    case "kept_completed":
      return "Completed during cover";
    case "kept":
      return "Kept by the cover";
    case "flagged":
      return m.reviewed ? "Changed during cover · reviewed" : "Changed during cover · needs review";
    default:
      return "Moved to the cover";
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** How far `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function offsetAt(instant: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(instant))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return asUtc - instant;
}

/**
 * "Through Thursday": the moment the day after `date` starts in the firm's time zone, as ISO. Null for anything that
 * isn't a calendar date.
 */
export function endOfDayIn(date: string, timeZone: string): string | null {
  if (!DATE.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  const midnight = Date.UTC(y, m - 1, d + 1);
  let at = midnight - offsetAt(midnight, timeZone);
  at = midnight - offsetAt(at, timeZone);
  return new Date(at).toISOString();
}
