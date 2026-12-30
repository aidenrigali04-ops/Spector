import { anchoredNameMatch, anotherStatesCase } from "@spector/core/case-names";
import { alike, names, sameFirst, spokenOf } from "./alike";
import { courtListener, holds, limitOf, yearsOf, type Book } from "./books";
import type { Cite, PrintedPlace } from "./read";

/*
 * What to say about a citation once its volume is open, or when it can't be opened. It says what the book prints and
 * leaves the conclusion to the reader: a case can be reported under another name, so nothing here is ever called made
 * up. It never says more than the volume shows, and where Harvard's copy is partial or missing it says that instead.
 */

/** A case as Harvard's list of a volume has it (packages/sources/src/cap-index.ts). */
export interface PrintedCase {
  first: number;
  last: number;
  name: string;
  full: string;
  year: number;
  court: string;
  also: string[];
}

export interface VolumeList {
  /** False when some case of the volume couldn't be placed, so an empty page proves nothing. */
  complete: boolean;
  cases: PrintedCase[];
}

/** A volume that was asked for: its list, or why there isn't one. */
export type Opened = VolumeList | "missing" | "down";

/** right: there, as cited. fix: there, with something to correct. wrong: not there. ask: this tool can't tell. */
export type Mark = "right" | "fix" | "wrong" | "ask";

/** A sentence, with the case names in it kept apart so the page can set them in italics. */
export type Said = readonly (string | { name: string })[];

/** Something in the citation that the book prints differently, and what it prints; empty when there's no telling. */
export interface Fix {
  what: "page" | "year" | "court" | "pin" | "book";
  was: string;
  now: string;
}

export interface Finding {
  cite: Cite;
  mark: Mark;
  fixes: Fix[];
  /** The case printed on the page, when the volume was opened and has one there. */
  printed: PrintedCase | null;
  /** The page is a list: the Supreme Court's orders, or decisions a line long. */
  list: "orders" | "decisions" | null;
  /** The book, volume and page that were opened: the citation's own, or one listed beside it. */
  place: PrintedPlace | null;
  said: Said;
  notes: Said[];
  /** Where to read it, or to look for it. */
  link: { href: string; label: string } | null;
}

const name = (text: string) => ({ name: text });
/** Ends a sentence, unless it ends in an abbreviation that already does. */
const stop = (text: string) => (text.endsWith(".") ? text : `${text}.`);
/** Harvard writes "2nd Cir."; lawyers write "2d Cir." */
const courtName = (court: string) => court.replace(/\b2nd\b/, "2d").replace(/\b3rd\b/, "3d");
/** The court and year as a parenthetical. The U.S. Reports need only the year: they print one court. */
const short = (c: PrintedCase) => (c.court && c.court !== "U.S." && c.year ? ` (${courtName(c.court)} ${c.year})` : c.year ? ` (${c.year})` : "");
export const plainText = (said: Said) => said.map((part) => (typeof part === "string" ? part : part.name)).join("");

// ------------------------------------------------------------------------------------------------ what a series prints

/**
 * One key for a federal court however it's written ("2d Cir.", "2nd Cir.", the Supreme Court's own "CA2"), or null for
 * any other court. Louisiana's courts of appeal are circuits too ("La. App. 2d Cir."), so a circuit has to come first.
 */
export function federalCourt(court: string): { kind: "circuit" | "district"; key: string } | null {
  const numbered = /^(?:(\d{1,2})(?:st|nd|rd|d|th)\s*Cir|CA\s?(\d{1,2})\b)/i.exec(court);
  if (numbered) return { kind: "circuit", key: (numbered[1] ?? numbered[2])! };
  if (/^(?:D\.?\s?C\.?\s*Cir|CA\s?D\.?C)/i.test(court)) return { kind: "circuit", key: "dc" };
  if (/^(?:Fed\.?\s*Cir|CA\s?Fed)/i.test(court)) return { kind: "circuit", key: "fed" };
  // "N.D. Ct. App." is North Dakota's court, "N.D. Cal." a federal one, and "D.C." the District's own.
  const district = /^(?:Bankr\.\s*)?((?:[NSEWCM]\.?\s?)?D\.?\s?(?=[A-Z])(?!C\.|C$|Ct|App|Sup)[A-Z][A-Za-z. ]*)$/.exec(court);
  return district ? { kind: "district", key: letters(district[1]!) } : null;
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");

/** West's seven regions, by the abbreviations a parenthetical uses. */
const REGIONS: Record<string, string> = {
  "A.": "Conn. Del. D.C. Me. Md. N.H. N.J. Pa. R.I. Vt.",
  "N.E.": "Ill. Ind. Mass. N.Y. Ohio",
  "N.W.": "Iowa Mich. Minn. Neb. N.D. S.D. Wis.",
  "P.": "Alaska Ariz. Cal. Colo. Haw. Idaho Kan. Mont. Nev. N.M. Okla. Or. Utah Wash. Wyo.",
  "S.E.": "Ga. N.C. S.C. Va. W.Va.",
  "S.W.": "Ark. Ky. Mo. Tenn. Tex.",
  "So.": "Ala. Fla. La. Miss.",
};
const REGION_OF = new Map(Object.entries(REGIONS).flatMap(([region, states]) => states.split(" ").map((state) => [state, region] as const)));
const HIGH_COURT = new Set(["U.S.", "S. Ct.", "L. Ed.", "L. Ed. 2d"]);

/** Why a series can't hold an opinion of the court named, or null when it can or nobody can say. */
export function wrongShelf(book: Book, court: string): string | null {
  if (!court) return null;
  const federal = federalCourt(court);
  if (HIGH_COURT.has(book.abbr)) return federal ? stop(`${book.abbr} prints only the Supreme Court, and this one says ${court}`) : null;
  if (book.kind === "circuit" && federal?.kind === "district") return `${book.abbr} prints only the courts of appeals. A trial court’s opinions are in F. Supp.`;
  if (book.kind === "district" && federal?.kind === "circuit") return `${book.abbr} prints trial courts. A court of appeals’ opinions are in F.2d, F.3d or F.4th.`;
  if (book.kind !== "region") return null;
  if (federal) return stop(`${book.abbr} prints state courts, and this one says ${court}`);
  const region = book.abbr.replace(/\s?\d(?:d|th)$/, "");
  const state = [...REGION_OF.keys()].sort((a, b) => b.length - a.length).find((s) => court.replace(/^W\. Va/, "W.Va").startsWith(s));
  const home = state ? REGION_OF.get(state) : undefined;
  return home && REGIONS[region] && home !== region ? `${book.abbr} doesn’t cover that state. Its cases are in ${home}2d and ${home}3d.`.replace(/So\.(\dd)/g, "So. $1") : null;
}

// ---------------------------------------------------------------------------------------------------- opening a volume

const ownPlace = (cite: Cite): PrintedPlace | null => (cite.kind === "printed" && cite.book ? { start: cite.start, end: cite.end, book: cite.book, volume: cite.volume, page: cite.page } : null);

/** The volume to open for a citation: its own, or that of a book listed beside it when only that one can be opened. */
export function placeToOpen(cite: Cite): PrintedPlace | null {
  const own = ownPlace(cite);
  return own ? ([own, ...cite.also].find((p) => holds(p.book, p.volume)) ?? null) : null;
}

/**
 * "State v. Smith" is any state's, so a brief that says "State of New York v. Smith" is held to the court that decided
 * it. A federal court sits in a state without being that state's.
 */
const anotherStates = (written: string, listed: string, court: string) => federalCourt(court) === null && anotherStatesCase(written, listed, courtName(court));

/**
 * Whether the case printed is the one the brief names. unsaid: the brief gives no name, or none that can be compared.
 * The product's own rule is asked first, of the short name and of the full caption, where a mass case has its "In re".
 * The same name from another state's court is only part of an answer.
 */
function kin(cite: Cite, printed: PrintedCase): "same" | "part" | "none" | "unsaid" {
  const written = cite.name ?? undefined;
  const matching = [printed.name, printed.full].filter((name) => name && anchoredNameMatch(cite.before, written, name) === true);
  if (matching.some((name) => written === undefined || !anotherStates(written, name, printed.court))) return "same";
  if (matching.length > 0) return "part";
  if (cite.name === null || !names(cite.name)) return spokenOf(cite.before, printed.name) ? "same" : "unsaid";
  return alike(cite.name, printed.name);
}

const cited = (book: Book, volume: number, page: number) => `${volume} ${book.abbr} ${page}`;

/** What to say about one citation. `opened` is what came back for `placeToOpen(cite)`; leave it out when that's null. */
export function judge(cite: Cite, opened: Opened | undefined, now: Date): Finding {
  const place = placeToOpen(cite);
  const base = { cite, printed: null, list: null, place, notes: [] as Said[], fixes: [] as Fix[] };
  const search = cite.name ? { href: `https://www.courtlistener.com/?q=${encodeURIComponent(`"${cite.name}"`)}`, label: "Search for the name" } : null;

  if (cite.kind === "database") {
    const owner = /LEXIS/i.test(cite.abbr) ? "Lexis" : "Westlaw";
    return { ...base, mark: "ask", said: [`A ${owner} number, not a page in a book. Look it up by name, or open it in ${owner}.`], link: search };
  }
  if (cite.kind === "neutral") return { ...base, mark: "ask", said: ["The state’s own number for the opinion, not a page in a book. Look it up by name."], link: search };
  if (cite.kind === "service") return { ...base, mark: "ask", said: ["A publisher’s looseleaf service, not a court’s book. Look it up by name."], link: search };
  if (cite.kind === "unpaged") return { ...base, mark: "ask", said: ["It was too new to have a page. Look for the page number now."], link: search };
  const own = ownPlace(cite);
  if (!own) return { ...base, mark: "ask", said: [`${stop(`We don’t know a book written ${cite.abbr}`)} Check the abbreviation.`], link: search };

  const link = { href: courtListener(own.book.abbr, own.volume, own.page), label: "Open it on CourtListener" };
  // With no such volume or page there's nothing to open. The name may still be a real case somewhere else.
  const gone = noSuchVolume(own, now);
  if (gone && (!opened || typeof opened === "string")) return { ...base, mark: "wrong", said: [gone], link: search };
  if (!place || !opened || typeof opened === "string") return { ...base, ...unopened(cite, own, place, opened), link };

  const { page } = place;
  // A page can end one case and start the next: the one that starts there is the one a citation means.
  const here = opened.cases.filter((c) => c.first <= page && page <= c.last).sort((a, b) => Number(b.first === page) - Number(a.first === page));
  // Orders and decisions without opinions stand many to a page, and Harvard lists only some of them. In the U.S. Reports
  // they start again at page 801, 901 or 1001, after the opinions.
  const oneLiners = here.filter((c) => c.first === page && c.last === page);
  const court = HIGH_COURT.has(place.book.abbr);
  const list = oneLiners.length >= 3 || (court && oneLiners.length > 0 && page > 800) ? (court ? "orders" : "decisions") : null;

  const match = here.find((c) => kin(cite, c) === "same");
  if (match) return { ...base, ...there(cite, place, match, opened.cases), printed: match, list: match.first === match.last ? list : null, link };
  if (list) {
    const what = list === "orders" ? `Page ${page} is a page of orders` : `Page ${page} prints many short decisions`;
    const from = oneLiners[0]!.year;
    if (cite.year && from && oneLiners.every((c) => Math.abs(c.year - cite.year) > 1)) return { ...base, list, mark: "wrong", said: [`${what} from ${from}, not a case from ${cite.year}.`], link };
    return { ...base, list, mark: "ask", said: [`${what}, not one case.`], notes: [[cite.name ? "We don’t find this name among those Harvard lists, so look at the page yourself." : "Look for the name there."]], link };
  }

  const part = here.find((c) => kin(cite, c) === "part");
  const printed = part ?? here[0] ?? null;
  const named = cite.name !== null && !cite.borrowed && / vs?\.? /.test(cite.name) ? cite.name : null;
  const elsewhere = named && !part ? nearest(opened.cases.filter((c) => anchoredNameMatch(cite.before, named, c.name) === true && sameFirst(named, c.name) && !anotherStates(named, c.name, c.court)), page) : null;
  if (elsewhere) {
    return { ...base, mark: "wrong", printed, said: [name(elsewhere.name), ` is in this volume, but it starts on page ${elsewhere.first}, not ${page}.`], link };
  }
  if (!printed) {
    const end = Math.max(0, ...opened.cases.map((c) => c.last));
    // Harvard's lists miss a case now and then, so a page with none on it is a question. Far past the end is an answer.
    if (place.book.whole && opened.complete && page > end + 100) return { ...base, mark: "wrong", said: [`Volume ${place.volume} ends around page ${end}, so there is no page ${page}.`], link: search };
    const said = place.book.whole ? `Harvard’s copy of volume ${place.volume} has no case on page ${page}.` : "Harvard has only some of the cases in this volume, and none for this page.";
    return { ...base, mark: "ask", said: [said], notes: [["Look at the page yourself."]], link };
  }
  const starts = printed.first === page;
  const span: Said = [`Page ${page} ${starts ? "starts" : "is inside"} `, name(printed.name), `${short(printed)}${starts ? "" : `, pages ${printed.first} to ${printed.last}`}.`];
  if (cite.borrowed || kin(cite, printed) !== "none") {
    const dated = cite.year && printed.year && cite.year !== printed.year ? [[`Harvard’s copy dates it ${printed.year}, not ${cite.year}.`]] : [];
    return { ...base, mark: "ask", printed, said: span, notes: [...dated, ["Is that the case you mean?"]], link };
  }
  return { ...base, mark: "wrong", printed, said: span, notes: [starts ? ["If that isn’t your case under another name, the citation is wrong."] : [name(cite.name!), " isn’t on it."]], link };
}

const nearest = (cases: readonly PrintedCase[], page: number) => cases.reduce<PrintedCase | null>((best, c) => (!best || Math.abs(c.first - page) < Math.abs(best.first - page) ? c : best), null);

/** The case is where the brief says. Then the smaller things: the first page, the year, the court, the pages quoted. */
function there(cite: Cite, place: PrintedPlace, printed: PrintedCase, volume: readonly PrintedCase[]): Pick<Finding, "mark" | "said" | "notes" | "fixes"> {
  const notes: Said[] = [];
  const fixes: Fix[] = [];
  const fix = (what: Fix["what"], was: string, now: string, ...note: string[]) => {
    fixes.push({ what, was, now });
    notes.push(...note.map((line) => [line]));
  };
  // Where Harvard's list has two cases overlapping, one of them starts later than it says: likely on the page cited.
  const seam = volume.some((c) => c !== printed && c.first >= printed.first && c.last > c.first && Math.abs(c.last - place.page) <= 1);
  if (!cite.short && !seam && printed.first !== place.page) fix("page", String(place.page), String(printed.first), `It starts on page ${printed.first}, so cite ${cited(place.book, place.volume, printed.first)}.`);
  if (cite.year && printed.year && cite.year !== printed.year) fix("year", String(cite.year), String(printed.year), `Harvard’s copy dates it ${printed.year}, not ${cite.year}.`);
  const [says, is] = [federalCourt(cite.court), federalCourt(printed.court)];
  // Harvard now and then files a trial court's opinion under the court of appeals, or the other way: the series decides.
  if (says && is && is.kind === place.book.kind && (says.kind !== is.kind || says.key !== is.key)) fix("court", cite.court, courtName(printed.court), stop(`The court was ${courtName(printed.court)}, not ${cite.court}`));
  // Its last page in the list can be a page or two short, so a page counts as outside only once the next case has begun.
  const end = Math.max(printed.last, Math.min(...volume.map((c) => (c.first > printed.first ? c.first : Infinity)).filter(Number.isFinite), printed.last + 40));
  const outside = place.start === cite.start ? [...new Set(cite.pins)].filter((pin) => pin < printed.first || pin > end) : [];
  if (outside.length > 0) notes.push([`${outside.length === 1 ? `Page ${outside[0]} is` : `Pages ${outside.join(", ")} are`} outside it: the case runs from ${printed.first} to ${printed.last}.`]);
  for (const pin of outside) fix("pin", String(pin), "");
  const own = ownPlace(cite);
  for (const parallel of own && place.start !== own.start ? [own] : cite.also) {
    // Its lists write "L. Ed. 2d" for the first series too, so a book is known by its abbreviation up to the series.
    const family = parallel.book.abbr.replace(/\s?\d(?:d|th)$/, "");
    const listed = printed.also.find((other) => other.replace(/^\d+ | \d+$/g, "").replace(/\s?\d(?:d|th)$/, "") === family);
    const [volume, page] = [listed?.match(/^\d+/)?.[0], listed?.match(/\d+$/)?.[0]];
    if (listed && (Number(volume) !== parallel.volume || Number(page) !== parallel.page)) {
      const given = cited(parallel.book, parallel.volume, parallel.page);
      fix("book", given, listed, `Harvard’s copy lists ${listed}, not ${given}.`);
    }
  }
  // A case the brief calls by another of its names: the caption has both, the book's list only one.
  const listedAs = cite.name !== null && anchoredNameMatch(cite.before, cite.name, printed.name) !== true;
  const how = cite.short || seam || printed.first === place.page ? (listedAs ? "It’s there, listed as " : "It’s there: ") : listedAs ? "It’s there, listed as " : "It’s there, but not on its first page: ";
  return { mark: notes.length > 0 ? "fix" : "right", said: [how, name(printed.name), `${short(printed)}.`], notes, fixes };
}

/** What to say of a volume that was never printed, or null. */
function noSuchVolume({ book, volume }: PrintedPlace, now: Date): string | null {
  const limit = limitOf(book, now);
  if (volume >= 1 && (!limit || volume <= limit)) return null;
  return book.to ? `${book.abbr} stopped at volume ${book.last}, in ${book.to}. There is no volume ${volume}.` : `There is no volume ${volume} of ${book.abbr} yet.`;
}

/** The volume couldn't be opened. What can still be said is whether that court and that year fit it. */
function unopened(cite: Cite, own: PrintedPlace, place: PrintedPlace | null, opened: Opened | undefined): Pick<Finding, "mark" | "said" | "notes"> {
  const { book, volume } = own;
  const shelf = wrongShelf(book, cite.court);
  if (shelf) return { mark: "wrong", said: [shelf], notes: [] };
  const years = yearsOf(book, volume);
  if (years && cite.year && (cite.year < years.from || cite.year > years.to)) {
    return { mark: "wrong", said: [`Volume ${volume} of ${book.abbr} came out around ${years.about}, so it can’t hold a case from ${cite.year}.`], notes: [] };
  }
  if (place && opened === "down") return { mark: "ask", said: ["The library didn’t answer just now."], notes: [["Try again, or look at the page yourself."]] };
  return { mark: "ask", said: ["We can’t open this volume here."], notes: [[years && cite.year ? "The volume and the year fit, so look at the page yourself." : "Look at the page yourself."]] };
}
