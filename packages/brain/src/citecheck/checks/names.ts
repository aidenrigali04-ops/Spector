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
  def: "defense",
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
  res: "resources",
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
  // "U.S." is the one abbreviation that expands to two words, so it cannot be mistaken for an acronym.
  us: "united states",
};

/**
 * Common-noun plurals whose trailing "s" is ignored when comparing words, so "Servs.", "Serv." and
 * "Services" agree. Together with the single-word abbreviation expansions above this is the only place a
 * plural is folded: folding every word would make "State" match "States" and "William" match "Williams".
 */
const FOLDABLE_PLURALS: ReadonlySet<string> = new Set([
  "services",
  "products",
  "industries",
  "systems",
  "resources",
  "holdings",
  "communications",
  "laboratories",
  "enterprises",
  "associates",
  "partners",
  "brothers",
  "securities",
  "properties",
  "investments",
  "technologies",
  "solutions",
  ...Object.values(ABBREVIATIONS).filter((v) => !v.includes(" ")),
]);

/**
 * Words that say what kind of party it is rather than which one. A party made only of these is not
 * comparable: "Co." or "Inc." alone would match any company. Both the written and the expanded forms
 * are listed, since names are compared after expansion.
 */
const GENERIC = new Set([
  "co",
  "company",
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "llc",
  "ltd",
  "limited",
  "lp",
  "the",
  "of",
  "and",
  "et",
  "al",
]);

/** Words that carry no identity and appear or vanish between a brief and a reporter. */
const DROPPED = new Set(["the", "of", "and", "for", "al"]);

/** Capitalised words of 3 to 6 letters can be agency acronyms; two letters are too ambiguous ("US"). */
const MIN_ACRONYM = 3;
const MAX_ACRONYM = 6;

interface Word {
  /** Canonical lowercase token, abbreviation expanded. */
  token: string;
  /** The word as written, lowercase and unexpanded ("ins" for "INS"). What an acronym is compared as. */
  raw: string;
  /**
   * Written in capitals, 3-6 letters: a candidate acronym ("NLRB"). This holds even when the letters are
   * also a known abbreviation: "INS" is the Immigration and Naturalization Service as well as insurance, so
   * such a word is compared both ways (its expansion, and its letters against a party's initials).
   */
  acronym: boolean;
}

/** Splits a party name into canonical words, remembering which were written as capitalised acronyms. */
function words(name: string): Word[] {
  const plain = name
    .normalize("NFD")
    // "AT&T" is one acronym, not "AT" and "T". Only a joined pair of short capitalised runs: a spaced
    // ampersand ("Jones & Laughlin") separates two words.
    .replace(/\b([A-Z]{1,3})&([A-Z]{1,3})\b/g, "$1$2")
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
    // A leading "Mr." is a title, not part of who the party is ("Mr. Gatti's, Inc." is also "Gatti's, Inc.").
    // Other titles are kept: "Dr. Pepper" is a name.
    if (lower === "mr" && out.length === 0) continue;
    const abbreviation = ABBREVIATIONS[lower];
    const acronym = w.length >= MIN_ACRONYM && w.length <= MAX_ACRONYM && /^[A-Z]+$/.test(w);
    for (const token of (abbreviation ?? lower).split(" ")) {
      if (!DROPPED.has(token)) out.push({ token, raw: lower, acronym });
    }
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

/**
 * Plural-insensitive form of a word for comparison. Only the words in `FOLDABLE_PLURALS` are folded
 * ("services" -> "service", "industries" -> "industry"); every other word is compared as written.
 */
function fold(token: string): string {
  if (!FOLDABLE_PLURALS.has(token)) return token;
  if (token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  return token.endsWith("s") ? token.slice(0, -1) : token;
}

/**
 * Initials of the words that say which party it is, so a party can be tested against an acronym. Generic
 * words ("Inc.", "Co.") are skipped: the NRDC is the Natural Resources Defense Council, Inc.
 */
const initials = (tokens: string[]) =>
  tokens
    .filter((t) => !GENERIC.has(t))
    .map((t) => t[0] ?? "")
    .join("");

/** A party is comparable only when it has at least one word that says which party it is. */
const comparable = (party: Word[]) => party.some((w) => !GENERIC.has(w.token));

/**
 * True when every word of `brief` is in `source`, plurals of known nouns aside. A capitalised acronym
 * (3 to 6 letters) also counts when it equals the initials of the whole other party's words
 * ("NLRB" = National Labor Relations Board), in either direction: it is never matched against part of a
 * name.
 */
function partyCovered(brief: Word[], source: Word[]): boolean {
  const sourceTokens = source.map((w) => w.token);
  const have = new Set(sourceTokens.map(fold));

  const sourceInitials = initials(sourceTokens);
  if (brief.every((w) => have.has(fold(w.token)) || (w.acronym && w.raw === sourceInitials))) {
    return true;
  }
  // A source party that is just an acronym (generic words aside) covers a brief party spelled out to the
  // same initials.
  const core = source.filter((w) => !GENERIC.has(w.token));
  const only = core.length === 1 ? core[0]! : null;
  return only !== null && only.acronym && only.raw === initials(brief.map((w) => w.token));
}

/**
 * Whether the brief's case name is the source's. Each party the brief gives must be covered by a party of
 * the source, in either order (names flip on appeal): with two brief parties they must cover two different
 * source parties; with one, any source party. A source name with no "v." is one pool of words. Null when
 * no party the brief names is comparable (empty after normalization, or only generic words such as "Co.").
 */
export function caseNamesMatch(briefName: string, sourceName: string): boolean | null {
  const brief = splitParties(briefName)
    .map(words)
    .filter(comparable);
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
