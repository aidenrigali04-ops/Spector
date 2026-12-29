import "server-only";
import { getRecord, recordPageText, type Actor, type SpectorDb } from "@spector/db";
import { evidenceStore } from "@/lib/evidence-storage";
import { unplacedIn, type PagePlaces } from "@/lib/page-places";
import { recordsClientFromEnv } from "@/lib/records-deps";

/** Longer than the service may take to fetch an original and read a page of it. */
const SOURCE_LINK_SECONDS = 60;

/**
 * Where a page's words stand on its image, and the number printed on it, from the record's original (Case Review, slice
 * 2). Null when the person can't open the record or it was removed, and for a page whose text isn't the file's own: a
 * scan's was read from its picture, and nothing says where on it a word is.
 */
export async function pagePlaces(db: SpectorDb, member: Actor, recordId: string, pageNo: number, signal?: AbortSignal): Promise<PagePlaces | null> {
  const [record, page] = await Promise.all([getRecord(db, member, recordId), recordPageText(db, member, recordId, pageNo)]);
  if (!record || !page || record.type !== "application/pdf" || page.textSource !== "layer") return null;
  const store = evidenceStore();
  if (!store) throw new Error("Record storage is not set up.");
  const said = await recordsClientFromEnv().readPlaces({ sourceUrl: await store.signRead(record.storagePath, SOURCE_LINK_SECONDS), sha256: record.sha256, pageNo }, signal);
  // A page's kept text may be cut at the end, where it was too long to keep; the places before that still hold.
  const words = said.text.startsWith(page.text) ? said.words : null;
  return { words, unplaced: words ? unplacedIn(page.text, words) : [], printedPage: said.printedPage };
}
