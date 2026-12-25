import { words } from "@spector/core/case-names";
import { identifies } from "./alike";
import type { Finding } from "./judge";

/*
 * The two pages the hero opens a volume to, headed as that book heads them. West's reporters print the volume and
 * series over the left page and the case, with how to cite it, over the right; the U.S. Reports print the case over the
 * left and the citation over the right. The even page is always on the left.
 */
export interface Pages {
  left: number;
  right: number;
  /** The page asked for, and which side it's on. */
  page: number;
  side: "left" | "right";
  leftHead: string;
  rightHead: string;
  /** "Cite as 925 F.3d 1291 (D.C. Cir. 2019)", under a West page's head. */
  citeAs: string;
  /** Whether anything is printed there. */
  printed: boolean;
  /** Whether a case starts on the page asked for. */
  starts: boolean;
  /** West sets two columns to a page; official reports set one. */
  columns: 1 | 2;
  pen: string;
}

/** "Federal Reporter" and "F.3d" make "FEDERAL REPORTER, 3d SERIES". */
export function seriesTitle(abbr: string, name: string): string {
  const series = /(\d(?:d|th))$/.exec(abbr)?.[1];
  const plain = name.replace(/^(?:West['’]s|Reports of)\s+/i, "").toUpperCase();
  return series ? `${plain}, ${series} SERIES` : plain;
}

/** A case's name in the capitals of a running head, with its "v." left small. */
export const headName = (name: string) => name.toUpperCase().replace(/ VS?\. /g, " v. ");

const ABOUT = /^(?:In re|Ex parte|In the Matter of|Matter of|Estate of)\s+/i;
/** The one word of a case's name that says which it is: "Varghese", and "Smith" in "United States v. Smith". */
export function byWord(name: string): string {
  for (const party of name.split(/\s+vs?\.?\s+/)) {
    const plain = party.replace(ABOUT, "");
    // "In re Gault" is known by a name, "In re Air Crash Disaster" by no one word.
    if (plain !== party && plain.split(" ").length > 2) continue;
    const word = plain.split(/[\s,]+/).find((w) => /^[A-Z][A-Za-z'’-]{2,11}$/.test(w) && words(w).some(identifies));
    if (word) return word;
  }
  return "";
}

/** What the clerk writes beside the page. */
function penned({ cite, printed, mark, fixes, list }: Finding): string {
  if (mark === "right") return "There it is";
  if (mark === "fix") return fixes.find((f) => f.now && f.now.length <= 9)?.now ?? "Nearly";
  if (mark === "ask") return list ? "Look here" : "This one?";
  if (!printed && !list) return "Nothing here";
  const word = cite.name ? byWord(cite.name) : "";
  return word ? `Not ${word}` : "Not your case";
}

export function pagesFor(finding: Finding): Pages | null {
  const { place, printed, mark, list } = finding;
  if (!place || (!printed && !list && mark !== "wrong")) return null;
  const { book, volume, page } = place;
  const even = page % 2 === 0;
  const court = printed && [printed.court.replace(/\b2nd\b/, "2d").replace(/\b3rd\b/, "3d"), printed.year || ""].filter(Boolean).join(" ");
  const official = book.abbr === "U.S.";
  return {
    left: even ? page : page - 1,
    right: even ? page + 1 : page,
    page,
    side: even ? "left" : "right",
    leftHead: list === "orders" ? "OCTOBER TERM" : official ? (printed ? headName(printed.name) : "") : `${volume} ${seriesTitle(book.abbr, book.name)}`,
    rightHead: list === "orders" ? "ORDERS" : list ? "" : printed ? (official ? `Cite as: ${volume} U. S. ${printed.first} (${printed.year})` : headName(printed.name)) : "",
    citeAs: printed && !list && book.kind !== "state" && !official ? `Cite as ${volume} ${book.abbr} ${printed.first}${court ? ` (${court})` : ""}` : "",
    printed: printed !== null || list !== null,
    starts: printed?.first === page && !list,
    columns: official || book.kind === "state" ? 1 : 2,
    pen: penned(finding),
  };
}
