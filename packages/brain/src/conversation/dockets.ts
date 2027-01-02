import "server-only";
import { docketCaseAsked, docketNumbersIn, docketNumberTyped, type DocketCourt, type DocketFound, type SourceDeps } from "@spector/sources";
import type { FoundDockets } from "./contracts";
import { soon } from "./research";

/**
 * The federal cases a message names by docket number, read from our own list before the answer is written, so the
 * answer states a case's court, judge and dates from the record and not from memory. A message that writes no
 * number but asks a named case's docket ("who is the judge in Alder v. Birch, S.D.N.Y.?") is looked up by the
 * name. Nothing is looked up for any other message.
 */

/** The most cases an answer is shown. */
export const DOCKETS_MAX = 5;
const READ_MS = 2_500;
/** The longest a lookup by name takes, its court list and every search together. */
const NAME_MS = 4_500;
/** How many of a number's cases are read before the court the message names is picked out. */
const POOL = 25;

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * True when the message writes the court as it is cited: "D.D.C.", "S.D.N.Y." or "N.D. Cal." with its dots and any
 * spacing, or in capitals without them ("SDNY"). Whole words only: "dismissed or" is not "D. Or.".
 */
export function namesCourt(message: string, citation: string): boolean {
  const parts = citation.trim().split(/\s+/).filter(Boolean);
  const letters = citation.replace(/[^A-Za-z0-9]/g, "");
  if (letters.length < 3 || !citation.includes(".")) return false;
  const dotted = new RegExp(`(?<![A-Za-z0-9.])${parts.map(escaped).join("\\s*").replace(/\\\.(?!\\s\*)/g, "\\.\\s*")}(?![A-Za-z0-9])`, "i");
  const plain = new RegExp(`(?<![A-Za-z0-9])${escaped(letters.toUpperCase())}(?![A-Za-z0-9])`);
  return dotted.test(message) || (letters.length >= 4 && plain.test(message));
}

const ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh"];
const DIRECTIONS: Readonly<Record<string, string>> = { N: "Northern", S: "Southern", E: "Eastern", W: "Western", M: "Middle", C: "Central" };

/**
 * True when the message names the court, as it is cited ("S.D.N.Y.", "9th Cir.") or in words ("Southern District
 * of New York", "District of Idaho", "Ninth Circuit", "Federal Circuit").
 */
export function saysCourt(message: string, court: Pick<DocketCourt, "name" | "citation">): boolean {
  // "S.D.N.Y." names that district's bankruptcy court too: the caller keeps the one the message means.
  if (namesCourt(message, court.citation) || namesCourt(message, court.citation.replace(/^Bankr\.\s*/i, ""))) return true;
  const district = /^(?:District Court|United States Bankruptcy Court), (?:([NSEWMC])\.D\. (.+)|D\. (.+)|District of (.+))$/.exec(court.name);
  if (district) {
    const state = escaped(district[2] ?? district[3] ?? district[4]!).replace(/ /g, "\\s+");
    const words = district[1] ? `${DIRECTIONS[district[1]]}\\s+District\\s+of\\s+${state}` : `(?<!(?:Northern|Southern|Eastern|Western|Middle|Central)\\s)District\\s+of\\s+${state}`;
    return new RegExp(`\\b${words}\\b`, "i").test(message);
  }
  const circuit = /^Court of Appeals for the (.+ Circuit)$/.exec(court.name);
  if (circuit) {
    const n = ORDINALS.indexOf(circuit[1]!.split(" ")[0]!);
    return new RegExp(`\\b(?:${escaped(circuit[1]!)}${n >= 0 ? `|${n + 1}(?:st|nd|rd|th)\\s+Circuit` : ""})\\b`, "i").test(message);
  }
  return false;
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** How well a case's name fits the one asked: 2 when its parties stand in the order asked (or, for "In re", it is no suit between parties), 1 when it is a suit the other way round, 0 otherwise. */
export function nameFit(asked: string, caseName: string): number {
  const versus = / v\.? /i.test(caseName);
  if (/^In re /i.test(asked)) return versus ? 0 : 2;
  if (!versus) return 0;
  const [first = "", second = ""] = asked.split(/ v\. /);
  const name = words(caseName);
  const at = name.indexOf("v");
  const a = words(first).find((w) => w.length > 2) ?? "";
  const b = words(second).find((w) => w.length > 2) ?? "";
  return name.slice(0, at).includes(a) && name.slice(at + 1).includes(b) ? 2 : 1;
}

/** The cases by the name `question` asks the docket of. Null when it asks none or the list cannot answer. */
async function findByName(question: string, sources: SourceDeps, signal?: AbortSignal): Promise<FoundDockets | null> {
  const list = sources.courtDockets;
  const asked = docketCaseAsked(question);
  if (!list || !asked) return null;
  // The whole lookup has one wait: an answer does not start later than this for a name.
  const until = Date.now() + NAME_MS;
  const left = () => Math.max(1, Math.min(READ_MS, until - Date.now()));
  const courts = list.courts ? await soon(list.courts().catch(() => null), signal, left()) : null;
  // A court inside a party's name ("District of Columbia v. …") is not the court the case is in.
  const around = question.replace(/\s+/g, " ").replace(asked.written, " ");
  // A bankruptcy court is meant only when the message says bankruptcy: "S.D.N.Y." alone is the district court.
  const bankruptcy = /\bbankr/i.test(question);
  const said = (courts ?? []).filter((c) => saysCourt(around, c) && (c.jurisdiction === "FB") === bankruptcy);
  const court = said.length === 1 ? said[0]!.id : undefined;
  const ask = (q: { court?: string; year?: number }) => soon(list.search({ name: asked.name, limit: POOL, ...q }).catch(() => null), signal, left());
  // The court and the year narrow the search; when they find nothing the name alone is tried, and the answer says which court each case is in.
  const tries = [{ ...(court ? { court } : {}), ...(asked.year ? { year: asked.year } : {}) }, ...(court && asked.year ? [{ court }] : []), ...(court || asked.year ? [{}] : [])];
  let got: Awaited<ReturnType<typeof ask>> = null;
  for (const q of tries) {
    const read = await ask(q);
    // A narrower search that ran out of time leaves what an earlier one answered.
    if (read === null) break;
    got = read;
    if (got.dockets.length > 0) break;
  }
  if (!got) return null;
  // The list holds a court's own dockets and ones made from an opinion, which have no filing day and repeat a
  // case: those go when a court's own is there. Then the case with its parties in the order asked comes first
  // ("Alder v. Birch" before "Birch v. Alder" and before a debtor named "Alder Birch"), the list's order kept within each.
  const dated = got.dockets.filter((d) => d.dateFiled !== null);
  const pool = dated.length > 0 ? dated : got.dockets;
  const ranked = pool.map((d, i) => ({ d, i, fit: nameFit(asked.name, d.caseName) })).sort((a, b) => b.fit - a.fit || a.i - b.i);
  return { snapshot: got.release.snapshot, asked: [asked.name], by: "name", more: got.more || pool.length > DOCKETS_MAX, dockets: ranked.slice(0, DOCKETS_MAX).map((r) => shown(r.d)) };
}

const shown = (d: DocketFound): FoundDockets["dockets"][number] => ({
  number: d.docketNumber,
  name: d.caseName,
  court: d.courtCitation || d.courtName,
  filed: d.dateFiled,
  closed: d.dateTerminated,
  lastFiling: d.dateLastFiling,
  judge: d.judge,
  suit: d.natureOfSuit,
  url: d.filingsUrl,
  pacerUrl: d.pacerUrl,
});

/**
 * The cases under the numbers written in `question`, or by the name it asks the docket of. Null when it writes
 * neither or the list cannot answer. Never throws.
 */
export async function findDockets(question: string, sources: SourceDeps, signal?: AbortSignal): Promise<FoundDockets | null> {
  const list = sources.courtDockets;
  if (!list) return null;
  const asked = docketNumbersIn(question);
  if (asked.length === 0) return findByName(question, sources, signal).catch(() => null);
  const read = await Promise.all(asked.map((number) => soon(list.search({ number, limit: POOL }).catch(() => null), signal, READ_MS)));
  // A number written without a case type ("No. 94-553") that finds nothing was probably not a docket number: it is dropped.
  const answered = read.flatMap((r, i) => (r !== null && (r.dockets.length > 0 || docketNumberTyped(asked[i]!)) ? [{ ...r, number: asked[i]! }] : []));
  if (answered.length === 0) return null;
  const dockets: DocketFound[] = [];
  for (const r of answered) {
    // "D.D.C." or "S.D.N.Y." written in the message names the court: only that court's cases are meant.
    const named = r.dockets.filter((d) => namesCourt(question, d.courtCitation));
    dockets.push(...(named.length > 0 ? named : r.dockets));
  }
  return {
    snapshot: answered[0]!.release.snapshot,
    asked: answered.map((r) => r.number),
    more: dockets.length > DOCKETS_MAX,
    dockets: dockets.slice(0, DOCKETS_MAX).map(shown),
  };
}
