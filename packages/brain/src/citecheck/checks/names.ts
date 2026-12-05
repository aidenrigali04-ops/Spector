/**
 * Case-name comparison for the metadata check. Party names are written many ways ("Bd. of Educ.",
 * "Board of Education", "Brown et al."), so both sides are reduced to a set of canonical word tokens.
 */

const ABBREVIATIONS: Readonly<Record<string, string>> = {
  bd: "board",
  educ: "education",
  co: "company",
  corp: "corporation",
  inc: "incorporated",
  rr: "railroad",
  dept: "department",
  assn: "association",
  ins: "insurance",
  natl: "national",
  intl: "international",
  govt: "government",
  commn: "commission",
  comm: "commission",
  mfg: "manufacturing",
  ry: "railway",
  ltd: "limited",
  univ: "university",
  sch: "school",
  dist: "district",
};

/** Words that carry no identity and appear or vanish between a brief and a reporter. */
const DROPPED = new Set(["the", "of", "and", "al"]);

/** Lowercase word tokens of a party name, abbreviations expanded, `et al.` and filler words dropped. */
export function normalizeCaseName(name: string): string[] {
  const cleaned = name
    .toLowerCase()
    // Periods and apostrophes join letters ("R.R." -> "rr", "Dep't" -> "dept"); other marks separate words.
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!cleaned) return [];
  const tokens = cleaned.split(" ").filter((t) => !(t === "et"));
  return tokens.map((t) => ABBREVIATIONS[t] ?? t).filter((t) => !DROPPED.has(t));
}

const VERSUS = /\s+v(?:s)?\.?\s+/i;

/** The names on each side of "v.", or the whole name as the only side when it has none ("In re Gault"). */
export function splitParties(name: string): string[] {
  return name
    .trim()
    .split(VERSUS)
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * True when every word in the brief's first party appears in the source's first party. Returns null when
 * the brief's name has nothing to compare (empty after normalization).
 */
export function firstPartyMatches(briefName: string, sourceName: string): boolean | null {
  const brief = normalizeCaseName(splitParties(briefName)[0] ?? "");
  if (brief.length === 0) return null;
  const source = new Set(normalizeCaseName(splitParties(sourceName)[0] ?? sourceName));
  return brief.every((t) => source.has(t));
}
