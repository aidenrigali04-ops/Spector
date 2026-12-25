import { volumesIn } from "./books";
import { SERIES } from "./series-data";

/*
 * The law reports of one year: which volumes of each national and regional series hold its cases. The counts come from
 * Harvard's lists (series-data.ts), so the years run from the one by which every region had its second series to the
 * last one Harvard scanned in full.
 */
export const FIRST_YEAR = 1942;
export const LAST_YEAR = 2018;

export interface YearSet {
  abbr: string;
  from: number;
  to: number;
}

const FEDERAL = ["U.S.", "S. Ct.", "L. Ed. 2d", "F.2d", "F.3d", "F. Supp.", "F. Supp. 2d", "F. Supp. 3d", "F.R.D.", "B.R."];
const STATE = ["A.2d", "A.3d", "N.E.2d", "N.E.3d", "N.W.2d", "P.2d", "P.3d", "S.E.2d", "So. 2d", "So. 3d", "S.W.2d", "S.W.3d", "N.Y.S.2d", "Cal. Rptr.", "Cal. Rptr. 2d", "Cal. Rptr. 3d"];

/** Harvard's scans of these two stop in 2013 and 2014; after that they're carried on at their own even pace. */
function carriedOn(abbr: string, year: number): readonly [number, number] | null {
  const series = SERIES[abbr];
  if (!series || (abbr !== "U.S." && abbr !== "L. Ed. 2d") || year < 2014) return null;
  const before = series.ends[2013 - series.from]!;
  const end = (y: number) => Math.round(before + (y - 2013) * series.pace);
  return [end(year - 1) + 1, end(year)];
}

const setsOf = (all: readonly string[], year: number): YearSet[] =>
  all.flatMap((abbr) => {
    const range = carriedOn(abbr, year) ?? volumesIn(abbr, year);
    return range ? [{ abbr, from: range[0], to: range[1] }] : [];
  });

export function shelvesOf(year: number): { federal: YearSet[]; state: YearSet[]; volumes: number } {
  const [federal, state] = [setsOf(FEDERAL, year), setsOf(STATE, year)];
  return { federal, state, volumes: [...federal, ...state].reduce((n, set) => n + set.to - set.from + 1, 0) };
}
