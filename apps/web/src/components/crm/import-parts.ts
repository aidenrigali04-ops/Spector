/*
 * Words Import's Review and Import history share: what a kind of record is called, and why a row wasn't imported.
 */

export type ImportNoun = readonly [one: string, many: string];

export const IMPORT_NOUN: Record<"client" | "person", ImportNoun> = { client: ["client", "clients"], person: ["person", "people"] };

/** "1 client", "3 people". */
export const counted = (n: number, [one, many]: ImportNoun) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Why a row wasn't imported, as Review and Import history say it: the database's own words, its column first. */
export function reasonText(reason: string | null, column: string | null, detail: string | null): string {
  const said = reason === "duplicate" ? "Already in Spector" : reason === "unchanged" ? "Nothing to change" : (detail ?? "Not imported");
  return column ? `${column}: ${said}` : said;
}
