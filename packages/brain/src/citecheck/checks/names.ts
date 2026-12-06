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

export interface Word {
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
export function words(name: string): Word[] {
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
export function fold(token: string): string {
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
export const comparable = (party: Word[]) => party.some((w) => !GENERIC.has(w.token));

/**
 * Words that say what kind of party it is without being a personal name: a party made of two or three words
 * is a person ("John Smith") only when none of them is one of these.
 */
const ENTITY_WORDS: ReadonlySet<string> = new Set([
  ...GENERIC,
  ...Object.values(ABBREVIATIONS).flatMap((v) => v.split(" ")),
  ...[...FOLDABLE_PLURALS].map((w) => fold(w)),
  "board", "bank", "banks", "school", "schools", "county", "city", "state", "states", "united", "university",
  "college", "department", "commission", "commissioners", "association", "committee", "council", "union",
  "trust", "estate", "hospital", "church", "railroad", "railway", "authority", "agency", "society", "club",
  "foundation", "fund", "insurance", "airlines", "airline", "motors", "steel", "oil", "gas", "electric",
  "power", "water", "mining", "coal", "land", "realty", "store", "stores", "district", "office", "bureau",
  "service", "services", "industry", "industries", "group", "holdings", "partners", "associates",
]);

/**
 * Words that open a party's name without saying which party it is: "State of Ohio", "City of Yonkers",
 * "In re Gault", "Estate of Rosenblum". Sequences of tokens ("of" and "the" are already dropped); a sequence
 * counts only when more words follow it.
 */
const PREFIXES: ReadonlyArray<readonly string[]> = [
  ["people", "state"],
  ["in", "matter"],
  ["in", "re"],
  ["ex", "parte"],
  ["matter"],
  ["state"],
  ["city"],
  ["county"],
  ["commonwealth"],
  ["town"],
  ["village"],
  ["township"],
  ["borough"],
  ["estate"],
  ["people"],
];

/**
 * The words one of which a brief must have used to be taken for a source party (the anchor): the first
 * distinctive word of the party, after any governmental or "In re" prefix, and that prefix's own words (so
 * "State v. Smith" is "State of Ohio v. Smith"). For a personal name (two or three words, none of them an
 * entity word or generic) the surname counts too.
 */
function anchorOf(source: Word[]): ReadonlySet<string> {
  const tokens = source.map((w) => w.token);
  const out = new Set<string>();
  let at = 0;
  for (let again = true; again; ) {
    again = false;
    for (const prefix of PREFIXES) {
      if (at + prefix.length < tokens.length && prefix.every((t, i) => tokens[at + i] === t)) {
        for (const t of prefix) out.add(fold(t));
        at += prefix.length;
        again = true;
        break;
      }
    }
  }
  const core = tokens.slice(at);
  const first = core.find((t) => !GENERIC.has(t));
  if (first !== undefined) out.add(fold(first));
  if (core.length >= 2 && core.length <= 3 && core.every((t) => !ENTITY_WORDS.has(fold(t)) && !ENTITY_WORDS.has(t))) {
    out.add(fold(core[core.length - 1]!));
  }
  return out;
}

/**
 * True when every word of `brief` is in `source`, plurals of known nouns aside, AND the brief used the
 * source party's anchor (see `anchorOf`), so a brief party cannot match on a common word alone ("Industries"
 * is not "Other Industries"). A capitalised acronym (3 to 6 letters) also counts when it equals the initials
 * of the whole other party's words ("NLRB" = National Labor Relations Board), in either direction: it is
 * never matched against part of a name, and it satisfies the anchor.
 */
export function partyCovered(brief: Word[], source: Word[]): boolean {
  const sourceTokens = source.map((w) => w.token);
  const have = new Set(sourceTokens.map(fold));

  const sourceInitials = initials(sourceTokens);
  const viaAcronym = (w: Word) => w.acronym && w.raw === sourceInitials;
  if (brief.every((w) => have.has(fold(w.token)) || viaAcronym(w))) {
    const anchor = anchorOf(source);
    return brief.some((w) => viaAcronym(w) || anchor.has(fold(w.token)));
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
