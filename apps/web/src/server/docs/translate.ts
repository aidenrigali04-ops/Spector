import "server-only";
import { randomUUID } from "node:crypto";
import { bodyText, translatedDocument, translateLeft, type LanguageId, type TranslatedPiece } from "@spector/core/docs";
import { onlyViews } from "@/server/crm/view-only";
import { call, tryAsMember, type DbError } from "@/server/sql";
import { copyDocumentImages } from "./images";
import type { EditorDoc } from "./queries";
import { MAX_CONTENT } from "./save";

/*
 * Translate document (Slice 8, Task 41): the new document, made as the signed-in person. It's File > Make a copy with
 * the text translated, so it's filed where the original is, and only somebody who may make a document there can. The
 * original is never written to.
 */

export type NotMade = "missing" | "view_only" | "unfiled" | "too_large" | "failed";

function notMade(error: DbError): NotMade {
  if (error.code === "P0002") return "missing";
  if (onlyViews(error) || error.code === "42501" || (error.code === "P0001" && error.message === "read_only")) return "view_only";
  // Its client or matter was deleted.
  if (error.code === "23514" || error.code === "23503") return "unfiled";
  console.error("[spector] Couldn't make a translated document", error.code ?? "");
  return "failed";
}

const UNDONE = "translate: only asked whether it could";

/** Whether this person could make the new document: asked before anything is translated. Null when they could. */
export async function cantTranslate(userId: string, id: string): Promise<NotMade | null> {
  // The copy itself, taken back: the database's own answer, whatever its rules are.
  const { error } = await tryAsMember(userId, async (q) => {
    await call<string>(q, "public.document_copy(doc => $1)", [id]);
    throw new Error(UNDONE);
  });
  return !error || error.message === UNDONE ? null : notMade(error);
}

/** Makes the new document from the original as it was read. Says which it is, and how much stayed in its old words. */
export async function makeTranslated(
  userId: string,
  doc: Pick<EditorDoc, "id" | "content">,
  { language, title, pieces }: { language: LanguageId; title: string; pieces: readonly TranslatedPiece[] },
): Promise<{ id: string; left: ReturnType<typeof translateLeft> } | { error: NotMade }> {
  const content = translatedDocument(doc.content, pieces, { language, id: randomUUID() });
  const json = JSON.stringify(content);
  if (json.length > MAX_CONTENT) return { error: "too_large" };
  const { data, error } = await tryAsMember(userId, async (q) => {
    const id = await call<string>(q, "public.document_copy(doc => $1)", [doc.id]);
    await call<string>(q, "public.document_rename(doc => $1, title => $2)", [id, title]);
    // A copy starts at its first revision.
    await call<number>(q, "public.document_save(doc => $1, expected_revision => 0, content => $2::jsonb, body_text => $3, attempt => $4)", [id, json, bodyText(content), randomUUID()]);
    return id;
  });
  if (error) return { error: notMade(error) };
  await copyDocumentImages({ userId }, data);
  return { id: data, left: translateLeft(doc.content, pieces) };
}
