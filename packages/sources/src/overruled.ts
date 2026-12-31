import table from "../data/loc-overruled.json";

interface TableDecision {
  name: string;
  cite: string;
  year: number;
  note?: string;
}

interface TableEntry {
  overruled: TableDecision & { usCite: string };
  overruledBy: TableDecision;
}

const entries = table.entries as TableEntry[];

/**
 * The date of the newest decision the table lists (ISO date). This is how fresh the table is, NOT when it was
 * fetched: the data is the 2022 GPO edition of the Constitution Annotated, so decisions overruled after this
 * date are absent (Chevron, overruled in 2024, is one). Any "as of DATE" copy must use this date.
 */
export const OVERRULED_CURRENT_THROUGH: string = table.tableCurrentThrough;

/**
 * When `data/loc-overruled.json` was built. Not a freshness date: do not use it in "as of" copy. A null from
 * `overruledBy` is never proof that a decision is still good law.
 */
export const OVERRULED_RETRIEVED_ON: string = table.retrievedOn;

const byCite = new Map<string, TableEntry[]>();
for (const entry of entries) {
  const list = byCite.get(entry.overruled.usCite) ?? [];
  list.push(entry);
  byCite.set(entry.overruled.usCite, list);
}

/** "75 U.S. (8 Wall.) 603 (1870)" and "75 U.S. 603, 610" both become "75 U.S. 603". */
function normalizeUsCite(cite: string): string | null {
  const m = /^\s*(\d+)\s+U\.\s?S\.\s+(?:\([^)]*\)\s+)?(\d+)\b/.exec(cite);
  return m ? `${m[1]} U.S. ${m[2]}` : null;
}


/**
 * Decisions whose table entry names a later case than the one lawyers name for it, by the overruled decision's
 * U.S. citation. The table's entry stays the finding (ruling R12: labels follow the table); this is shown
 * beside it, never instead of it. Plessy: the table lists Bob Jones (1983), which only describes what Brown did.
 */
const SEE_ALSO: Record<string, string> = {
  "163 U.S. 537": "Brown v. Board of Education, 347 U.S. 483 (1954)",
};

function inPart(entry: TableEntry): boolean {
  return /\bin part\b/i.test(entry.overruled.note ?? "");
}

/**
 * Looks a U.S. Reports citation up in the Library of Congress table of Supreme Court decisions overruled by
 * later decisions. Returns the overruling decision, or null when the table does not list it. A decision the
 * table lists as overruled only "in part" is reported with `inPart: true`. When several decisions overrule it,
 * a full overruling beats a partial one, then the most recent wins.
 */
export function overruledBy(
  usCite: string,
): { overruledBy: string; name: string; cite: string; year: number; inPart: boolean; seeAlso?: string } | null {
  const key = normalizeUsCite(usCite);
  const matches = key ? byCite.get(key) : undefined;
  if (!matches?.length) return null;
  const best = [...matches].sort(
    (a, b) => Number(inPart(a)) - Number(inPart(b)) || b.overruledBy.year - a.overruledBy.year,
  )[0]!;
  const { name, cite, year } = best.overruledBy;
  return {
    overruledBy: cite.startsWith("No.") ? `${name}, ${cite}` : `${name}, ${cite} (${year})`,
    name,
    cite,
    year,
    inPart: inPart(best),
    ...(SEE_ALSO[best.overruled.usCite] ? { seeAlso: SEE_ALSO[best.overruled.usCite] } : {}),
  };
}
