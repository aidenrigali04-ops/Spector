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
