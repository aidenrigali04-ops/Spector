import "server-only";
import type { Queryable } from "@spector/db";
import { pgCode, row, rows, tryAsViewer } from "@/server/sql";
import type { DocsReader } from "./queries";

/*
 * The firm's dictionary (M4 Task 18, table firm_words): the words spelling takes as right in every document of
 * the firm, read by its members. Owners and admins may take one out; the database decides who adds and who
 * removes (firm_word_add, firm_word_remove).
 */

export interface FirmWordsRead {
  /** The words, as first added, in alphabetical order whatever their case. */
  words: string[];
  /** Whether the reader may take words out: an owner or an admin. */
  removable: boolean;
}

/** Deploy window: the table isn't in this database yet, a moment before its migration lands. */
export const FIRM_WORDS_MISSING = new Set(["42P01", "42883"]);

export async function firmWordsOn(q: Queryable, reader: { firm: Pick<DocsReader["firm"], "id"> }): Promise<FirmWordsRead> {
  const admin = await row<{ removable: boolean }>(
    q,
    "select private.is_workspace_admin($1) as removable",
    [reader.firm.id],
  );
  try {
    const words = await rows<{ word: string }>(
      q,
      "select word from public.firm_words where workspace_id = $1 order by lower(word), word",
      [reader.firm.id],
    );
    return { words: words.map((w) => w.word), removable: admin?.removable === true };
  } catch (err) {
    if (FIRM_WORDS_MISSING.has(pgCode(err) ?? "")) return { words: [], removable: false };
    throw err;
  }
}

/** The firm's dictionary as the signed-in person reads it. */
export async function readFirmWords() {
  return tryAsViewer((q, viewer) => firmWordsOn(q, viewer));
}
