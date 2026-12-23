import { US_STATES } from "@spector/core";
import { BAR_RECORDS, type BarRecord } from "@/lib/bar-lookup";

/*
 * The country as a map of equal tiles, so Rhode Island is as easy to press as Texas. Each row reads west to east and a
 * dot is open sky; Alaska and Hawaii sit where a paper map puts them.
 */
const ROWS = [
  "AK .. .. .. .. .. .. .. .. .. ME",
  ".. .. .. .. .. WI .. .. .. VT NH",
  "WA ID MT ND MN IL MI .. NY MA ..",
  "OR NV WY SD IA IN OH PA NJ CT RI",
  "CA UT CO NE MO KY WV VA MD DE ..",
  ".. AZ NM KS AR TN NC SC DC .. ..",
  ".. .. .. OK LA MS AL GA .. .. ..",
  "HI .. .. TX .. .. .. .. FL .. ..",
];

export interface Tile extends BarRecord {
  code: string;
  name: string;
  col: number;
  row: number;
}

const NAMES = new Map(US_STATES.map((s) => [s.code, s.name]));

/** In alphabetical order, which is the order the arrow keys and a screen reader go through them. */
export const TILES: Tile[] = ROWS.flatMap((line, row) =>
  line.split(" ").flatMap((code, col) => (code === ".." ? [] : [{ code, name: NAMES.get(code) ?? code, col: col + 1, row: row + 1, ...BAR_RECORDS[code]! }])),
).toSorted((a, b) => a.name.localeCompare(b.name));

export const tileFor = (code: string): Tile => TILES.find((t) => t.code === code) ?? TILES[0]!;

/** What the button that opens a state's record says. */
export const openLabel = ({ as }: Tile) => (as === "ask" ? "Ask the bar" : as === "list" ? "Open the list" : "Look them up");
