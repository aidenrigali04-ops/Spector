import "server-only";
import { getRecord, keepPrintedPage, recordPageText, type Actor, type PageAsRead, type SpectorDb } from "@spector/db";
import { errorSummary } from "@/lib/error-summary";
import { evidenceStore } from "@/lib/evidence-storage";
import { unplacedIn, type PagePlaces } from "@/lib/page-places";
import { recordsClientFromEnv } from "@/lib/records-deps";

/** Longer than the service may take to fetch an original and read a page of it. */
const SOURCE_LINK_SECONDS = 60;

/**
 * Where a page's words stand on its image, and the number printed on it, from the record's original (Case Review, slice
 * 2). Null when the person can't open the record or it was removed, and for a page whose text isn't the file's own: a
 * scan's was read from its picture, and nothing says where on it a word is. A page read before its number had a place in
 * the database gets it here, the first time somebody opens it.
 */
export async function pagePlaces(db: SpectorDb, member: Actor, recordId: string, pageNo: number, signal?: AbortSignal): Promise<PagePlaces | null> {
  const [record, page] = await Promise.all([getRecord(db, member, recordId), recordPageText(db, member, recordId, pageNo)]);
  if (!record || !page || record.type !== "application/pdf" || page.textSource !== "layer") return null;
  const store = evidenceStore();
  if (!store) throw new Error("Record storage is not set up.");
  const said = await recordsClientFromEnv().readPlaces({ sourceUrl: await store.signRead(record.storagePath, SOURCE_LINK_SECONDS), sha256: record.sha256, pageNo }, signal);
  if (said.printedPage && !page.printedPage) await keepNumber(db, page, said.printedPage);
  // A page's kept text may be cut at the end, where it was too long to keep; the places before that still hold.
  const words = said.text.startsWith(page.text) ? said.words : null;
  return { words, unplaced: words ? unplacedIn(page.text, words) : [], printedPage: said.printedPage };
}

/** The server keeps it, whoever opened the page. It's worth less than the page, so the page is shown whether or not it's kept. */
async function keepNumber(db: SpectorDb, page: PageAsRead, printed: string): Promise<void> {
  try {
    await keepPrintedPage(db, page.id, printed);
  } catch (err) {
    console.error("[spector] Couldn't keep a page's printed number", errorSummary(err));
  }
}
