import "server-only";
import { docketNumbersIn, docketNumberTyped, type DocketFound, type SourceDeps } from "@spector/sources";
import type { FoundDockets } from "./contracts";
import { soon } from "./research";

/**
 * The federal cases a message names by docket number, read from our own list before the answer is written, so the
 * answer states a case's court, judge and dates from the record and not from memory. Nothing is looked up for a
 * message that writes no docket number.
 */

/** The most cases an answer is shown. */
export const DOCKETS_MAX = 5;
const READ_MS = 2_500;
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

/** The cases under the numbers written in `question`. Null when it writes none or the list cannot answer. Never throws. */
export async function findDockets(question: string, sources: SourceDeps, signal?: AbortSignal): Promise<FoundDockets | null> {
  const list = sources.courtDockets;
  if (!list) return null;
  const asked = docketNumbersIn(question);
  if (asked.length === 0) return null;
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
    dockets: dockets.slice(0, DOCKETS_MAX).map((d) => ({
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
    })),
  };
}
