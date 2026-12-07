/**
 * Reads a federal court's name into a comparable key, so the court a brief names (a CourtListener id such
 * as "ca9", whose name the sources package knows) can be compared with the court a source names in words
 * (the Caselaw Access Project says "United States Court of Appeals for the Ninth Circuit" and gives no id).
 * The two sources word the same court differently ("District Court, S.D. New York" and "United States
 * District Court for the Southern District of New York"), so each is reduced to the same key.
 *
 * Only the courts that can be read with certainty get a key: the Supreme Court, the circuits and the
 * district courts. Any other name is `null`, and a court with no key is never compared (ruling R23).
 */

export type CourtKey =
  | { kind: "supreme" }
  | { kind: "appeals"; circuit: string }
  | { kind: "district"; direction: string; place: string };

const CIRCUITS: Readonly<Record<string, string>> = {
  first: "1",
  second: "2",
  third: "3",
  fourth: "4",
  fifth: "5",
  sixth: "6",
  seventh: "7",
  eighth: "8",
  ninth: "9",
  tenth: "10",
  eleventh: "11",
  "d c": "dc",
  "district of columbia": "dc",
  federal: "fed",
};

const DIRECTIONS: Readonly<Record<string, string>> = {
  northern: "n",
  southern: "s",
  eastern: "e",
  western: "w",
  middle: "m",
  central: "c",
};

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** A district's place as a key: "District of the Virgin Islands" and "Virgin Islands" are one. */
const place = (s: string) => words(s).replace(/^district of /, "").replace(/^the /, "");

/** Reads a court's name into a key, or null when it is not one of the courts this knows for certain. */
export function courtKey(name: string): CourtKey | null {
  const n = name.replace(/\s+/g, " ").trim();
  if (/^(?:United States )?Supreme Court of the United States$/i.test(n)) return { kind: "supreme" };

  const appeals = /^(?:United States )?Court of Appeals for the (.+) Circuit$/i.exec(n);
  if (appeals) {
    const circuit = CIRCUITS[words(appeals[1]!)];
    return circuit ? { kind: "appeals", circuit } : null;
  }

  // CAP: "United States District Court for the Southern District of New York" / "... for the District of Idaho".
  const cap = /^(?:United States )?District Court for the (?:(Northern|Southern|Eastern|Western|Middle|Central) )?District of (.+)$/i.exec(n);
  if (cap) {
    return { kind: "district", direction: DIRECTIONS[cap[1]?.toLowerCase() ?? ""] ?? "", place: place(cap[2]!) };
  }
  // CourtListener: "District Court, S.D. New York" / "District Court, D. Idaho" / "District Court, District of Columbia".
  const cl = /^(?:United States )?District Court,\s*(?:([SNEWMC])\.D\.\s+|D\.\s+)?(.+)$/i.exec(n);
  if (cl) {
    return { kind: "district", direction: cl[1]?.toLowerCase() ?? "", place: place(cl[2]!) };
  }
  return null;
}

/** True when two courts are the same court; both keys must be known. */
export function sameCourt(a: CourtKey, b: CourtKey): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "appeals" && b.kind === "appeals") return a.circuit === b.circuit;
  if (a.kind === "district" && b.kind === "district") {
    return a.direction === b.direction && a.place === b.place;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// The court as a brief writes it, inside a citation's own parenthetical: "(D. Minn. 1998)".

/** Bluebook state abbreviations (letters only, lowercase) to the state's name as the courts' own names write it. */
const STATES: Readonly<Record<string, string>> = {
  ala: "alabama", alaska: "alaska", ariz: "arizona", ark: "arkansas", cal: "california", colo: "colorado",
  conn: "connecticut", del: "delaware", dc: "district of columbia", fla: "florida", ga: "georgia",
  haw: "hawaii", idaho: "idaho", ill: "illinois", ind: "indiana", iowa: "iowa", kan: "kansas",
  ky: "kentucky", la: "louisiana", me: "maine", md: "maryland", mass: "massachusetts", mich: "michigan",
  minn: "minnesota", miss: "mississippi", mo: "missouri", mont: "montana", neb: "nebraska", nev: "nevada",
  nh: "new hampshire", nj: "new jersey", nm: "new mexico", ny: "new york", nc: "north carolina",
  nd: "north dakota", ohio: "ohio", okla: "oklahoma", or: "oregon", pa: "pennsylvania", ri: "rhode island",
  sc: "south carolina", sd: "south dakota", tenn: "tennessee", tex: "texas", utah: "utah", vt: "vermont",
  va: "virginia", wash: "washington", wva: "west virginia", wis: "wisconsin", wyo: "wyoming",
  pr: "puerto rico", vi: "virgin islands",
};

/**
 * Reads the court a brief writes in a citation's parenthetical ("5th Cir.", "D.C. Cir.", "S.D.N.Y.",
 * "D. Minn.", "U.S.") into the same key the sources' court names are read into. A year, "en banc" and "per
 * curiam" are ignored. A court this cannot read with certainty is null: never compared, never a mismatch.
 */
export function bluebookCourtKey(parenthetical: string): CourtKey | null {
  const t = parenthetical
    .replace(/\b(?:1[6-9]|20)\d\d\b/g, " ")
    .replace(/\b(?:en banc|per curiam|mem\.?|unpublished)\b/gi, " ")
    .replace(/[(),]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^U\.?\s?S\.?$/i.test(t)) return { kind: "supreme" };
  const circuit = /^(\d{1,2})(?:st|nd|rd|d|th)\s+Cir\.?$/i.exec(t);
  if (circuit) return Number(circuit[1]) >= 1 && Number(circuit[1]) <= 11 ? { kind: "appeals", circuit: circuit[1]! } : null;
  if (/^D\.?\s?C\.?\s+Cir\.?$/i.test(t)) return { kind: "appeals", circuit: "dc" };
  if (/^Fed\.?\s+Cir\.?$/i.test(t)) return { kind: "appeals", circuit: "fed" };
  const district = /^(?:([SNEWMC])\.\s?D\.|D\.)\s*(\S.*)$/i.exec(t);
  if (district) {
    const state = STATES[district[2]!.toLowerCase().replace(/[^a-z]/g, "")];
    if (!state) return null;
    return { kind: "district", direction: district[1]?.toLowerCase() ?? "", place: state.replace(/^district of /, "").replace(/^the /, "") };
  }
  return null;
}

/** The court id the sources know for a numbered circuit, the D.C. or Federal Circuit or the Supreme Court. */
export function courtIdFor(key: CourtKey): string | undefined {
  if (key.kind === "supreme") return "scotus";
  if (key.kind === "appeals") return key.circuit === "dc" ? "cadc" : key.circuit === "fed" ? "cafc" : `ca${key.circuit}`;
  return undefined;
}
