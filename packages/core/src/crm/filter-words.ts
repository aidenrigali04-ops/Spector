import { MAX_CONDITIONS, type Condition } from "./filters";
import { ACTIVITY_CONDITIONS, type ActivityWindow, type ClientQuery, type MatterQuery, type PersonQuery } from "./index-query";

/*
 * What a list should show, said in words, as filters (M1, Slice 6, Filters in words): "open litigation clients we
 * haven't spoken to in a month". The server reads the words (packages/brain/src/features/clients/filters.ts); what
 * comes back are the list's own filters, put where a person would put them, so each is seen and can be changed.
 */

/** As long as a search may be (`normalizeSearch`). */
export const FILTER_WORDS_MAX = 200;

export type FilterWords =
  /** Groups as Advanced filters has them: a record matches any one group, and every condition in it. */
  | {
      status: "filters";
      groups: Condition[][];
      /** Words of what was asked that no filter says, as they were typed. */
      notUsed: string[];
    }
  /** Nothing in it is something this list can be filtered by. */
  | { status: "none" }
  | { status: "refused" };

/** Whether a search reads as something said about the records wanted, and not as a name or a number: a few words. */
export const saysWhatToShow = (search: string): boolean => search.trim().split(/\s+/).filter((w) => /\p{L}{2}/u.test(w)).length >= 3;

export interface PlacedFilters<Q> {
  query: Q;
  /** Advanced filters that were on, and gave way to these. */
  replaced: boolean;
}

/** One of an index's quick filters: the property it's on, how it looks when it's off, and how it says what these conditions do, if it can. */
interface Quick<Q> {
  property: string;
  off: Partial<Q>;
  says: (conditions: readonly Condition[]) => Partial<Q> | null;
}

/** Any of a list of values. "Me" is whoever opens the list, which only a chip can say. */
const anyOf = <Q>(property: string, off: Partial<Q>, on: (values: string[]) => Partial<Q>): Quick<Q> => ({
  property,
  off,
  says: ([first, ...rest]) => (first?.op === "any" && !rest.length && !(first.value as string[]).includes("me") ? on(first.value as string[]) : null),
});

const CLIENT_QUICK: readonly Quick<ClientQuery>[] = [
  anyOf("responsible_id", { attorney: [] }, (attorney) => ({ attorney })),
  anyOf("status", { status: [] }, (status) => ({ status: status as ClientQuery["status"] })),
  anyOf("practice_area", { practice: [] }, (practice) => ({ practice })),
  {
    property: "last_activity_at",
    off: { activity: null },
    says: ([first, ...rest]) => {
      const window = rest.length ? undefined : (Object.entries(ACTIVITY_CONDITIONS) as [ActivityWindow, Condition][]).find(([, c]) => c.op === first?.op && c.value === first?.value);
      return window ? { activity: window[0] } : null;
    },
  },
];
const MATTER_QUICK: readonly Quick<MatterQuery>[] = [
  anyOf("lead_id", { lead: [] }, (lead) => ({ lead })),
  anyOf("practice_area", { practice: [] }, (practice) => ({ practice })),
  anyOf("status", { status: [] }, (status) => ({ status: status as MatterQuery["status"] })),
];

/**
 * The query with these filters on it, where a person would put them: one group in the quick filters that say the same,
 * and as More chips; more than one in Advanced filters. What the words say of a property takes the place of what the list
 * had on it, and everything else that was on stays on. The search goes: it was the words themselves. Null when More has
 * no room for them.
 */
function placed<Q extends { q: string; more: Condition[]; adv: Condition[][]; page: number }>(query: Q, groups: readonly Condition[][], quicks: readonly Quick<Q>[]): PlacedFilters<Q> | null {
  if (groups.length > 1) return { query: { ...query, adv: groups.map((g) => [...g]), q: "", page: 1 }, replaced: query.adv.length > 0 };
  const conditions = groups[0] ?? [];
  const said = new Set(conditions.map((c) => c.property));
  const chips = new Set(said);
  let next: Q = { ...query, q: "", page: 1 };
  for (const { property, off, says } of quicks) {
    if (!said.has(property)) continue;
    const on = says(conditions.filter((c) => c.property === property));
    if (on) chips.delete(property);
    next = { ...next, ...(on ?? off) };
  }
  const more = [...query.more.filter((c) => !said.has(c.property)), ...conditions.filter((c) => chips.has(c.property))];
  return more.length <= MAX_CONDITIONS ? { query: { ...next, more }, replaced: false } : null;
}

export const placeClientFilters = (query: ClientQuery, groups: readonly Condition[][]) => placed(query, groups, CLIENT_QUICK);
export const placePersonFilters = (query: PersonQuery, groups: readonly Condition[][]) => placed(query, groups, []);
export const placeMatterFilters = (query: MatterQuery, groups: readonly Condition[][]) => placed(query, groups, MATTER_QUICK);

/**
 * Whether these leave out records with no activity at all: "more than 60 days ago" is said of a day something happened,
 * and a client nobody has written to has none. Said beside the filters, so nobody takes the list for everyone.
 */
export function leavesOutNeverActive(groups: readonly Condition[][]): boolean {
  const its = groups.flat().filter((c) => c.property === "last_activity_at");
  return its.some((c) => c.op === "over_days" || c.op === "before") && !its.some((c) => c.op === "unknown");
}
