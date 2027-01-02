import "server-only";
import { docketNumbersIn, type DocketFound, type SourceDeps } from "@spector/sources";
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

const squeezed = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The cases under the numbers written in `question`. Null when it writes none or the list cannot answer. Never throws. */
export async function findDockets(question: string, sources: SourceDeps, signal?: AbortSignal): Promise<FoundDockets | null> {
  const list = sources.courtDockets;
  if (!list) return null;
  const asked = docketNumbersIn(question);
  if (asked.length === 0) return null;
  const said = squeezed(question);
  const read = await Promise.all(asked.map((number) => soon(list.search({ number, limit: POOL }).catch(() => null), signal, READ_MS)));
  const answered = read.filter((r): r is NonNullable<typeof r> => r !== null);
  if (answered.length === 0) return null;
  const dockets: DocketFound[] = [];
  for (const r of answered) {
    // "D.D.C." or "S.D.N.Y." written in the message names the court: only that court's cases are meant.
    const named = r.dockets.filter((d) => squeezed(d.courtCitation).length >= 3 && said.includes(squeezed(d.courtCitation)));
    dockets.push(...(named.length > 0 ? named : r.dockets));
  }
  return {
    snapshot: answered[0]!.release.snapshot,
    asked,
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
