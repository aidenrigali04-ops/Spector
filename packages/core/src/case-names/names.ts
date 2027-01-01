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
  pship: "partnership",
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
 * Bluebook (T10) state and territory abbreviations, keyed like `ABBREVIATIONS` but read only from a word
 * written with its period(s) ("Pa.", "N.Y."): "Pa" or "La" without one is a name. A state abbreviation means
 * that state and nothing else, so the abbreviation rule (`abbreviates`) is not applied to it: by letters alone
 * "Miss." would also be "Missouri", "Ala." "Alaska", "Mo." "Montana" and "Wis." "Wilson". "W. Va." is two
 * words and is joined before this table is read (see `words`).
 */
const STATES: Readonly<Record<string, string>> = {
  ala: "alabama", ariz: "arizona", ark: "arkansas", cal: "california", calif: "california", colo: "colorado",
  conn: "connecticut", del: "delaware", dc: "district columbia", fla: "florida", ga: "georgia", haw: "hawaii",
  ill: "illinois", ind: "indiana", kan: "kansas", ky: "kentucky", la: "louisiana", me: "maine", md: "maryland",
  mass: "massachusetts", mich: "michigan", minn: "minnesota", miss: "mississippi", mo: "missouri",
  mont: "montana", neb: "nebraska", nev: "nevada", nh: "new hampshire", nj: "new jersey", nm: "new mexico",
  ny: "new york", nc: "north carolina", nd: "north dakota", okla: "oklahoma", or: "oregon", pa: "pennsylvania",
  pr: "puerto rico", ri: "rhode island", sc: "south carolina", sd: "south dakota", tenn: "tennessee",
  tex: "texas", vt: "vermont", va: "virginia", wash: "washington", wva: "west virginia", wis: "wisconsin",
  wyo: "wyoming",
};

/**
 * Places written as initials with a period after each letter ("L.A."). "La." is Louisiana. They are the place only in a
 * public body's or an organization's name ("L.A. Cnty.", "City of S.F."): a party that is just initials is usually a
 * child ("In re S.F."), and initials before a surname are a person's.
 */
const PLACES: Readonly<Record<string, string>> = { la: "los angeles", sf: "san francisco", vi: "virgin islands" };

/** The words a state's own cases may be captioned with alone: a source's "State v. Smith" is "State of Ohio v. Smith". */
const SOVEREIGNS: ReadonlySet<string> = new Set(["state", "people", "commonwealth"]);
/** With the five that are never abbreviated. */
const STATE_NAMES: ReadonlySet<string> = new Set([...Object.values(STATES), "alaska", "idaho", "iowa", "ohio", "utah"]);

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
  /**
   * The letters of a word written as an abbreviation (a trailing period, an apostrophe inside it, or the
   * apostrophe the extractor leaves when it cuts one: "Elec.", "Fed'n", "Dep'"), lowercase, when the
   * abbreviation rule may read it (see `abbreviates`). Absent for an ordinary word, a single letter, a dotted
   * run ("N.Y.", "U.S.") and a state abbreviation, which are read only through the tables.
   */
  abbrev?: string;
  /**
   * A single capital written with a period ("N.", "S.", "E.", "W."): an initial, or the Bluebook form of a
   * compass word. It stands only for that compass word (`COMPASS`), never for any other word. "R." before "Co." is
   * the old form of a railroad's or a railway's name, and is marked "r co". One of two or more initials ("W.R.") is
   * never a compass word.
   */
  initial?: string;
  /** The initials a longer name begins with, in their order: "jl" for "J.L. Fulton" and "J. L. Fulton". */
  given?: string;
  /** The initials a place was written as: "la" for "L.A. County", so that "LA County" is it too. */
  place?: string;
}

/** The words a single-letter initial may abbreviate ("S. Pac. Co." is "Southern Pacific Co."). */
const COMPASS: ReadonlySet<string> = new Set(["north", "northern", "south", "southern", "east", "eastern", "west", "western"]);

/** Splits a party name into canonical words, remembering which were written as capitalised acronyms. */
export function words(name: string): Word[] {
  const plain = name
    .normalize("NFD")
    // "AT&T" is one acronym, not "AT" and "T". Only a joined pair of short capitalised runs: a spaced
    // ampersand ("Jones & Laughlin") separates two words.
    .replace(/\b([A-Z]{1,3})&([A-Z]{1,3})\b/g, "$1$2")
    .replace(/[̀-ͯ]/g, "")
    // "W. Va." is the one state abbreviation written as two words.
    .replace(/\bW\.\s*Va\./g, "W.Va.")
    // Initials are one word however they are spaced: "U. S. A." is "U.S.A.". The "R." of "R. Co." isn't one of them.
    .replace(/\b([A-Z]\.)\s+(?=[A-Z]\.(?![A-Za-z]))(?!R\.\s+Co\b)/g, "$1")
    // Periods and apostrophes stay inside a word for now (they say how it was written); other marks
    // separate words.
    .replace(/[^A-Za-z0-9.'’]+/g, " ")
    .trim();
  if (!plain) return [];
  const pieces = plain
    .split(" ")
    // The apostrophe after a plural's period says nothing more ("Emps.'").
    .map((p) => p.replace(/^[.'’]+/, "").replace(/\.['’]+$/, "."))
    .filter((p) => /[A-Za-z0-9]/.test(p));
  const letters = (p: string) => p.replace(/[.'’]/g, "");
  const organization = pieces.some((p) => {
    const w = letters(p).toLowerCase();
    if (ORGANIZATION_WORDS.has(fold(ABBREVIATIONS[w] ?? w))) return true;
    return w.length > 2 && p.endsWith(".") && [...ORGANIZATION_WORDS].some((o) => abbreviates(w, o) || abbreviates(w, `${o}s`));
  });
  const out: Word[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    // Periods and apostrophes join letters ("R.R." -> "RR", "Dep't" -> "Dept").
    const w = letters(piece);
    const lower = w.toLowerCase();
    if (lower === "et" && letters(pieces[i + 1] ?? "").toLowerCase() === "al") {
      i += 1;
      continue;
    }
    // A leading "Mr." is a title, not part of who the party is ("Mr. Gatti's, Inc." is also "Gatti's, Inc.").
    // Other titles are kept: "Dr. Pepper" is a name.
    if (lower === "mr" && out.length === 0) continue;
    const dotted = /^(?:[A-Za-z]{1,2}\.){2,}$/.test(piece);
    const trailing = /[A-Za-z]\.$/.test(piece) && !dotted;
    // "Dep't", "Fed'n", "Exam'rs", not a possessive ("Gatti's") or a name ("O'Reilly").
    const apostrophe = /[A-Za-z]['’][A-Za-z]{1,3}$/.test(piece) && !/['’]s$/i.test(piece);
    const cut = /[A-Za-z]['’]$/.test(piece);
    // "L.A." is never Louisiana, whether or not it's Los Angeles here.
    const place = dotted && organization ? PLACES[lower] : undefined;
    const state = place ?? (trailing || (dotted && !(lower in PLACES)) ? STATES[lower] : undefined);
    const abbreviation = state ?? ABBREVIATIONS[lower];
    const acronym = w.length >= MIN_ACRONYM && w.length <= MAX_ACRONYM && /^[A-Z]+$/.test(w);
    const abbrev = !state && !dotted && (trailing || apostrophe || cut) && /^[a-z]{2,}$/.test(lower) ? lower : undefined;
    const railroad = piece === "R." && /^co(?:s|mpany)?$/.test(letters(pieces[i + 1] ?? "").toLowerCase());
    const initial = railroad ? "r co" : /^[A-Z]\.$/.test(piece) ? lower : undefined;
    const given = !abbreviation && !railroad && i + 1 < pieces.length && /^(?:[A-Z]\.)+$/.test(piece) ? lower : undefined;
    const marks = { ...(abbrev ? { abbrev } : {}), ...(initial ? { initial } : {}), ...(given ? { given } : {}), ...(place ? { place: lower } : {}) };
    for (const token of (abbreviation ?? lower).split(" ")) {
      if (!DROPPED.has(token)) out.push({ token, raw: lower, acronym, ...marks });
    }
  }
  return out;
}

/**
 * THE ABBREVIATION RULE (ruling R47c). A word written as an abbreviation (`Word.abbrev`: "Wis.", "Elec.",
 * "Dep't", "Fed'n", "Mut.", "Se.") stands for a word when both hold:
 *  - they begin with the same letter, and
 *  - the abbreviation's letters appear in that word in order ("elec" in "electric", "fedn" in "federation",
 *    "se" in "southeastern"), with at least two letters.
 * A plural abbreviation is read against the singular ("Cmtys." is "communities": "cmty" in "community").
 * It applies in both directions: the brief or the source may be the abbreviated side.
 *
 * What the rule does not reach is kept in tables: forms of several words ("N.Y.", "U.S.", "W. Va."), forms
 * that are not their word's letters, the state abbreviations, which name one state only (`STATES`), and a
 * single-letter compass word ("S. Pac." for "Southern Pacific"; `COMPASS`), since one letter is otherwise an
 * initial.
 * Generic words stay generic: "Co." stands for "company" and is never "Colorado" or "Commission".
 *
 * RISK. The rule matches any word that holds the letters in order, not only the word meant: "Gen." is also
 * "Generic", "Bus." is also "Bush", "Nat'l" is also "Natural". A brief abbreviation can therefore pass against
 * a different word with the same first letter and those letters. Every other word of the party must still be
 * in the source, the party's anchor must still be named, and the other party must match too, so a wrong case
 * passes only when its name differs from the right one in such a word alone. The state table closes the
 * likeliest form of that (two states, or a state and a surname). The test file `citecheck-name-r47.test.ts`
 * lists the pairs tried against it.
 */
export function abbreviates(abbreviation: string, word: string): boolean {
  if (abbreviation.length < 2 || word.length < abbreviation.length || abbreviation[0] !== word[0]) return false;
  if (inOrder(abbreviation, word)) return true;
  if (abbreviation.length > 2 && abbreviation.endsWith("s") && word.endsWith("s")) {
    const singular = word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.slice(0, -1);
    return inOrder(abbreviation.slice(0, -1), singular);
  }
  return false;
}

function inOrder(letters: string, word: string): boolean {
  let at = 0;
  for (const ch of word) if (ch === letters[at]) at += 1;
  return at >= letters.length;
}

/**
 * Whether a brief word and a source word are the same word: equal after abbreviation expansion and plural
 * folding, or one an abbreviation of the other under `abbreviates`. A generic word ("Co.", "Inc.") only ever
 * stands for another generic word.
 */
export function wordsAgree(a: Word, b: Word): boolean {
  if (fold(a.token) === fold(b.token)) return true;
  if (GENERIC.has(a.token) !== GENERIC.has(b.token)) return false;
  const compass = (i: Word, w: Word) => i.initial !== undefined && COMPASS.has(w.token) && w.token[0] === i.initial;
  if (compass(a, b) || compass(b, a)) return true;
  const railroad = (i: Word, w: Word) => i.initial === "r co" && (w.token === "railroad" || w.token === "railway");
  if (railroad(a, b) || railroad(b, a)) return true;
  if ((a.place ?? a.token) === (b.place ?? b.token)) return true;
  return (a.abbrev !== undefined && abbreviates(a.abbrev, b.token)) || (b.abbrev !== undefined && abbreviates(b.abbrev, a.token));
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
const initials = (party: Word[]) =>
  party
    .filter((w) => !GENERIC.has(w.token))
    .map((w) => w.given ?? w.token[0] ?? "")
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
  // A name ending in one of these is a title, not a person ("Civil Rights Cases" is not Mr. Cases).
  "cases", "act", "doctrine", "rule", "litigation",
]);

/** The entity words that a person's or a child's case doesn't have: with one of them, "L.A." is Los Angeles. */
const ORGANIZATION_WORDS: ReadonlySet<string> = new Set(
  [...ENTITY_WORDS].filter((w) => !GENERIC.has(w) && !["trust", "estate", "cases", "act", "doctrine", "rule", "litigation"].includes(w)),
);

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
 * entity word or generic) the surname counts too, and so does the word before "Jr." or "Sr.", which is a surname
 * even in a company's name ("William Wrigley, Jr., Co.").
 */
function anchorOf(source: Word[]): Word[] {
  const tokens = source.map((w) => w.token);
  let at = 0;
  for (let again = true; again; ) {
    again = false;
    for (const prefix of PREFIXES) {
      if (at + prefix.length < tokens.length && prefix.every((t, i) => tokens[at + i] === t)) {
        at += prefix.length;
        again = true;
        break;
      }
    }
  }
  const out = source.slice(0, at);
  const core = source.slice(at);
  const first = core.find((w) => !GENERIC.has(w.token));
  if (first !== undefined) out.push(first);
  if (core.length >= 2 && core.length <= 3 && core.every((w) => !ENTITY_WORDS.has(fold(w.token)) && !ENTITY_WORDS.has(w.token))) {
    out.push(core[core.length - 1]!);
  }
  const junior = core.findIndex((w) => w.token === "jr" || w.token === "sr");
  if (junior > 0) out.push(core[junior - 1]!);
  return out;
}

/**
 * The state in "State of Ohio" against a source that says only "State": the same word, and then a state's name and
 * nothing else. Null for any other pair.
 */
function namesSovereign(brief: Word[], source: Word[]): string | null {
  const only = source.length === 1 ? source[0]!.token : "";
  if (!SOVEREIGNS.has(only) || brief[0]?.token !== only) return null;
  const rest = brief.slice(1).map((w) => w.token);
  // "People of the State of California".
  if (rest[0] === "state") rest.shift();
  const state = rest.join(" ");
  return STATE_NAMES.has(state) ? state : null;
}

/**
 * Whether the source is another state's case than the brief says: the brief has "State of New York v. Smith", the source
 * only "State v. Smith", and its court is Ohio's. The name alone can't tell (`caseNamesMatch` says yes). False when the
 * court's name has no state in it, or more than one.
 */
export function anotherStatesCase(briefName: string, sourceName: string, courtName: string): boolean {
  const court = ` ${normalizeCaseName(courtName).join(" ")} `;
  const found = [...STATE_NAMES].filter((s) => court.includes(` ${s} `));
  const states = found.includes("west virginia") ? found.filter((s) => s !== "virginia") : found;
  if (states.length !== 1) return false;
  const sources = splitParties(sourceName).map(words);
  return splitParties(briefName)
    .map(words)
    .some((b) => sources.some((s) => (namesSovereign(b, s) ?? states[0]) !== states[0]));
}

/**
 * "Univ. of Cal." against "Regents of the University of California": who runs a university isn't its name. The rest of
 * the name is, word for word and in the same order: "California State University" is another school, and so is "Miami
 * University" beside "University of Miami".
 */
function namesUniversity(brief: Word[], source: Word[]): boolean {
  const at = source[0]?.token === "board" ? 1 : 0;
  if (source[at]?.token !== "regents" && source[at]?.token !== "trustees") return false;
  const name = source.slice(at + 1);
  const isSchool = name.some((w) => w.token === "university" || w.token === "college");
  const saysWhich = name.some((w) => !ENTITY_WORDS.has(fold(w.token)) && !ENTITY_WORDS.has(w.token));
  return isSchool && saysWhich && brief.length === name.length && brief.every((w, i) => wordsAgree(w, name[i]!));
}

/**
 * True when every word of `brief` is in `source` (`wordsAgree`: plurals of known nouns and abbreviations aside), AND the brief used the
 * source party's anchor (see `anchorOf`), so a brief party cannot match on a common word alone ("Industries"
 * is not "Other Industries"). A capitalised acronym (3 to 6 letters) also counts when it equals the initials
 * of the whole other party's words ("NLRB" = National Labor Relations Board), in either direction: it is
 * never matched against part of a name, and it satisfies the anchor.
 */
export function partyCovered(brief: Word[], source: Word[]): boolean {
  const sourceInitials = initials(source);
  const viaAcronym = (w: Word) => w.acronym && w.raw === sourceInitials;
  // "J. Fulton" is "J.L. Fulton", but "L. Fulton" isn't, and a brief that says "J.L." isn't answered by "J.". The name
  // after the initials is what says who it is.
  const named = brief.some((w) => w.given === undefined && !GENERIC.has(w.token));
  const agrees = (w: Word, s: Word) => wordsAgree(w, s) || (named && w.given !== undefined && s.given !== undefined && s.given.startsWith(w.given));
  if (brief.every((w) => viaAcronym(w) || source.some((s) => agrees(w, s)))) {
    const anchor = anchorOf(source);
    return brief.some((w) => viaAcronym(w) || anchor.some((a) => agrees(w, a))) || namesUniversity(brief, source);
  }
  if (namesSovereign(brief, source) !== null) return true;
  // A source party that is just an acronym (generic words aside) covers a brief party spelled out to the
  // same initials.
  const core = source.filter((w) => !GENERIC.has(w.token));
  const only = core.length === 1 ? core[0]! : null;
  return only !== null && only.acronym && only.raw === initials(brief);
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
