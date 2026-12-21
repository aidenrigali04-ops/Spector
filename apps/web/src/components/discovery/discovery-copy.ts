import type { DiscoveryFilter, DiscoveryItem, DiscoveryKind, DiscoveryState, ObjectionOutcome } from "@spector/db";
import type { BadgeTone } from "../ui";

/** The words and tones the register uses, the same everywhere. */
export const DISCOVERY_STATE: Record<DiscoveryState, { label: string; tone: BadgeTone }> = {
  requested: { label: "Requested", tone: "neutral" },
  partly_answered: { label: "Partly answered", tone: "warn" },
  answered: { label: "Answered", tone: "blue" },
  supplemented: { label: "Supplemented", tone: "blue" },
  reviewed: { label: "Reviewed", tone: "ok" },
  disputed: { label: "Disputed", tone: "danger" },
};

export const DISCOVERY_KIND: Record<DiscoveryKind, string> = {
  interrogatories: "Interrogatories",
  production: "Requests for production",
  admissions: "Requests for admission",
  other: "Other discovery",
};

export const OBJECTION_OUTCOME: Record<ObjectionOutcome, string> = {
  withdrawn: "Withdrawn",
  stands: "Stands",
  resolved: "Resolved",
};

export const FILTER_LABEL: Record<DiscoveryFilter, string> = {
  all: "All",
  late: "Late",
  incomplete: "Incomplete",
  disputed: "Disputed",
};

const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Dec 2, 2026" for a YYYY-MM-DD day (a calendar day, not an instant: never shifted by a time zone). */
export function formatDay(day: string | null): string {
  if (!day) return "—";
  return dayFormat.format(new Date(`${day}T00:00:00Z`));
}

/** How many items, requests and subparts alike, each filter would show. */
export function filterCounts(items: DiscoveryItem[]): Record<DiscoveryFilter, number> {
  const all = items.flatMap((i) => [i, ...i.subparts]);
  return {
    all: all.length,
    late: all.filter((i) => i.late).length,
    incomplete: all.filter((i) => !i.answered).length,
    disputed: all.filter((i) => i.state === "disputed").length,
  };
}

/** "2 of 3 subparts answered". */
export function subpartLine(item: Pick<DiscoveryItem, "subpartCount" | "subpartsAnswered">): string | null {
  if (item.subpartCount === 0) return null;
  return `${item.subpartsAnswered} of ${item.subpartCount} subpart${item.subpartCount === 1 ? "" : "s"} answered`;
}

/**
 * The items a filter shows: late (open past its deadline), incomplete (not fully answered) or disputed. A request
 * shows when it or one of its subparts matches, with only the matching subparts.
 */
export function filterDiscoveryItems(items: DiscoveryItem[], filter: DiscoveryFilter): DiscoveryItem[] {
  if (filter === "all") return items;
  const hit = (i: DiscoveryItem) => (filter === "late" ? i.late : filter === "disputed" ? i.state === "disputed" : !i.answered);
  return items.flatMap((i) => {
    const subparts = i.subparts.filter(hit);
    return hit(i) || subparts.length > 0 ? [{ ...i, subparts }] : [];
  });
}
