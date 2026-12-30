import "server-only";
import { PAGE_READINGS_MAX, pageReadings, passageRepeats, type SpectorDb } from "@spector/db";
import { answerRecordPages, type PagesNow } from "@/lib/defense-report";
import { errorSummary } from "@/lib/error-summary";

/**
 * How the record pages some stored answers quote from read now (D, Slice 3), read as the member, so the matter's
 * wall decides: a page they can't read, a removed record's page and a missing one are all null. A failed read is
 * "unread", never taken as "nothing changed". Undefined when the answers quote no record page.
 */
export async function pagesNow(
  db: SpectorDb,
  member: { userId: string; firmId: string },
  contents: readonly unknown[],
): Promise<PagesNow | undefined> {
  // No more than one lookup reads: a page past that is left out, so its quote keeps what its own span says.
  const spans = contents.flatMap(answerRecordPages);
  const wanted = [...new Map(spans.map((w) => [`${w.fileId}:${w.pageNo}`, w])).values()].slice(0, PAGE_READINGS_MAX);
  if (wanted.length === 0) return undefined;
  try {
    // The quotes whose words stand more than once on their page (Slice 6), with the place a member chose, if any.
    const [found, repeated] = await Promise.all([pageReadings(db, member, wanted), passageRepeats(db, member, spans)]);
    return Object.fromEntries(
      wanted.map((w) => {
        const key = `${w.fileId}:${w.pageNo}`;
        const page = found.get(key);
        if (!page) return [key, null];
        // Only for the reading the page is on now: an earlier reading's places say nothing of this one.
        const repeats = (repeated.get(key) ?? []).filter((r) => r.revision === page.revision).map((r) => ({ start: r.start, end: r.end, of: r.places.length, picked: r.picked ? { start: r.picked.start, end: r.picked.end } : null }));
        return [key, { quality: page.quality, revision: page.revision, ...(page.printedPage ? { printedPage: page.printedPage } : {}), comparisons: page.comparisons, ...(repeats.length > 0 ? { repeats } : {}) }];
      }),
    );
  } catch (err) {
    console.error("Reading record pages for an answer's quotes failed", errorSummary(err));
    return "unread";
  }
}
