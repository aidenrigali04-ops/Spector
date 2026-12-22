import "server-only";
import { pageReadings, type SpectorDb } from "@spector/db";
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
  const wanted = contents.flatMap(answerRecordPages);
  if (wanted.length === 0) return undefined;
  try {
    const found = await pageReadings(db, member, wanted);
    return Object.fromEntries(
      wanted.map((w) => {
        const key = `${w.fileId}:${w.pageNo}`;
        const page = found.get(key);
        return [key, page ? { quality: page.quality, revision: page.revision, comparisons: page.comparisons } : null];
      }),
    );
  } catch (err) {
    console.error("Reading record pages for an answer's quotes failed", errorSummary(err));
    return "unread";
  }
}
