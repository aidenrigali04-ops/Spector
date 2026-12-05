/**
 * Case-name comparison for the metadata check. Party names are written many ways ("Bd. of Educ.",
 * "Board of Education", "NLRB", "Brown et al."), so both sides are reduced to canonical word tokens and
 * compared party by party.
 */

/**
 * Abbreviations expanded to the word they stand for, keyed by the abbreviation with periods and
 * apostrophes removed and lowercased ("Comm'r" -> "commr"). Mostly Bluebook T6 forms. Both sides of a
 * comparison are expanded the same way, so an entry only has to be consistent, not pretty.
 */
export const ABBREVIATIONS: Readonly<Record<string, string>> = {
  admin: "administration",
  assn: "association",
  bd: "board",
  bros: "brothers",
  cnty: "county",
  co: "company",
  comm: "commission",
  commn: "commission",
  commr: "commissioner",
  corp: "corporation",
  cty: "county",
  dept: "department",
  dist: "district",
  educ: "education",
  envtl: "environmental",
  fed: "federal",
  govt: "government",
  hosp: "hospital",
  inc: "incorporated",
  ins: "insurance",
  intl: "international",
  ltd: "limited",
  meml: "memorial",
  mfg: "manufacturing",
  mun: "municipal",
  natl: "national",
  pub: "public",
  rr: "railroad",
  ry: "railway",
  sav: "savings",
  sch: "school",
  secy: "secretary",
  serv: "service",
  servs: "services",
  socy: "society",
  sys: "systems",
  tech: "technology",
  tel: "telephone",
  transp: "transportation",
  univ: "university",
};

/** Words that carry no identity and appear or vanish between a brief and a reporter. */
const DROPPED = new Set(["the", "of", "and", "for", "al"]);

const MAX_ACRONYM = 6;

interface Word {
  /** Canonical lowercase token. */
  token: string;
  /** Written in capitals, 2-6 letters, and not a known abbreviation: a candidate acronym ("NLRB"). */
  acronym: boolean;
}

/** Splits a party name into canonical words, remembering which were written as capitalised acronyms. */
function words(name: string): Word[] {
  const plain = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // Periods and apostrophes join letters ("R.R." -> "RR", "Dep't" -> "Dept"); other marks separate words.
    .replace(/[.'’]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim();
  if (!plain) return [];
  const out: Word[] = [];
  const raw = plain.split(" ");
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]!;
    const lower = w.toLowerCase();
    if (lower === "et" && raw[i + 1]?.toLowerCase() === "al") {
      i += 1;
      continue;
    }
    const abbreviation = ABBREVIATIONS[lower];
    const token = abbreviation ?? lower;
    if (DROPPED.has(token)) continue;
    const acronym =
      abbreviation === undefined && /^[A-Z]{2,6}$/.test(w) && w.length <= MAX_ACRONYM;
    out.push({ token, acronym });
  }
  return out;
}

/** Lowercase word tokens of a party name, abbreviations expanded, `et al.` and filler words dropped. */
export function normalizeCaseName(name: string): string[] {
  return words(name).map((w) => w.token);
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

/** Plural-insensitive form for comparison: one trailing "s" off a word longer than 3 letters ("services" = "service"). */
const fold = (token: string) => (token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token);

/** Initials of each word, so a run of words can be tested against an acronym. */
const initials = (tokens: string[]) => tokens.map((t) => t[0] ?? "").join("");

/**
 * True when every word of `brief` is in `source`, where a capitalised acronym in either name also counts
 * as matching the initials of a run of words in the other ("NLRB" = National Labor Relations Board).
 */
function partyCovered(brief: Word[], source: Word[]): boolean {
  const sourceTokens = source.map((w) => w.token);
  const have = new Set(sourceTokens.map(fold));
  const covered = new Array<boolean>(brief.length).fill(false);

  brief.forEach((w, i) => {
    if (have.has(fold(w.token))) covered[i] = true;
    else if (w.acronym && initials(sourceTokens).includes(w.token)) covered[i] = true;
  });

  // An acronym in the source covers the run of brief words it abbreviates.
  const briefInitials = initials(brief.map((w) => w.token));
  for (const w of source) {
    if (!w.acronym) continue;
    const at = briefInitials.indexOf(w.token);
    if (at >= 0) for (let i = at; i < at + w.token.length; i++) covered[i] = true;
  }
  return covered.every(Boolean);
}

/**
 * Whether the brief's case name is the source's. Each party the brief gives must be covered by a party of
 * the source, in either order (names flip on appeal): with two brief parties they must cover two different
 * source parties; with one, any source party. A source name with no "v." is one pool of words. Null when
 * the brief's name has nothing to compare (empty after normalization).
 */
export function caseNamesMatch(briefName: string, sourceName: string): boolean | null {
  const brief = splitParties(briefName)
    .map(words)
    .filter((p) => p.length > 0);
  if (brief.length === 0) return null;
  const sourceParties = splitParties(sourceName).map(words);
  const sourceAll = words(sourceName);
  // A source with no "v." is one party; one pool also stands in for both sides when the brief gives two.
  const sources = sourceParties.length >= 2 ? sourceParties : [sourceAll];

  if (brief.length === 1) return sources.some((s) => partyCovered(brief[0]!, s));

  const [b1, b2] = brief as [Word[], Word[]];
  for (let i = 0; i < sources.length; i++) {
    for (let j = 0; j < sources.length; j++) {
      if (i === j && sources.length > 1) continue;
      if (partyCovered(b1, sources[i]!) && partyCovered(b2, sources[j]!)) return true;
    }
  }
  return false;
}
