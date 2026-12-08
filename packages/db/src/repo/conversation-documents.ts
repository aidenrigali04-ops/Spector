import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import { deleteConversation } from "./conversations";
import type { Actor } from "./errors";

/**
 * A chat's stored documents (`conversation_documents`): the name, hash and length of each document a chat was
 * asked about, and the reference to the file stored with the model provider. Never the text. The reference is
 * server-side only, so no member reads the table: every function here runs as the server, with the member in
 * the session, and touches only a chat the member can read (`private.can_read_conversation`, which follows the
 * matter wall).
 */

export interface StoredChatDocument {
  name: string;
  chars: number;
  fileRef: string;
}

/** Runs `fn` as the server with `m` as the session's user, so `auth.uid()` and the read rule see the member. */
function asServerFor<T>(db: SpectorDb, m: Actor, fn: (q: Queryable) => Promise<T>): Promise<T> {
  return db.asServer(async (q) => {
    await q.query("select set_config('request.jwt.claim.sub', $1, true), set_config('spector.firm_id', $2, true)", [m.userId, m.firmId]);
    return fn(q);
  });
}

const READABLE = `d.conversation_id = $1 and d.workspace_id = $2 and private.can_read_conversation(d.conversation_id)`;

/** The stored file of the document with this hash in the chat, or null (none, or a chat the member can't read). */
export async function chatDocumentFile(db: SpectorDb, m: Actor, conversationId: string, sha256: string): Promise<{ fileRef: string } | null> {
  if (!isUuid(conversationId)) return null;
  const r = await asServerFor(db, m, (q) =>
    q.query<{ fileRef: string }>(`select d.file_ref as "fileRef" from public.conversation_documents d where ${READABLE} and d.sha256 = $3`, [
      conversationId,
      m.firmId,
      sha256,
    ]),
  );
  return r.rows[0] ?? null;
}

/** The chat's most recently stored document, or null. */
export async function latestChatDocument(db: SpectorDb, m: Actor, conversationId: string): Promise<StoredChatDocument | null> {
  if (!isUuid(conversationId)) return null;
  const r = await asServerFor(db, m, (q) =>
    q.query<StoredChatDocument>(
      `select d.name, d.chars, d.file_ref as "fileRef" from public.conversation_documents d where ${READABLE}
       order by d.created_at desc, d.id desc limit 1`,
      [conversationId, m.firmId],
    ),
  );
  return r.rows[0] ?? null;
}

/**
 * Keeps a document's stored file with the chat. The first file saved for a document (by hash) is kept: the
 * answer is the reference kept, which differs from `fileRef` when another turn saved it first (the caller then
 * removes its own). Null when the member can't read the chat.
 */
export async function saveChatDocumentFile(
  db: SpectorDb,
  m: Actor,
  doc: { conversationId: string; name: string; sha256: string; chars: number; fileRef: string },
): Promise<{ fileRef: string } | null> {
  if (!isUuid(doc.conversationId)) return null;
  return asServerFor(db, m, async (q) => {
    const inserted = await q.query<{ fileRef: string }>(
      `insert into public.conversation_documents (workspace_id, conversation_id, name, sha256, chars, file_ref, created_by)
       select c.workspace_id, c.id, $3, $4, $5, $6, $7 from public.conversations c
       where c.id = $1 and c.workspace_id = $2 and private.can_read_conversation(c.id)
       on conflict (conversation_id, sha256) do nothing
       returning file_ref as "fileRef"`,
      [doc.conversationId, m.firmId, doc.name, doc.sha256, Math.round(doc.chars), doc.fileRef, m.userId],
    );
    if (inserted.rows[0]) return inserted.rows[0];
    const kept = await q.query<{ fileRef: string }>(
      `select d.file_ref as "fileRef" from public.conversation_documents d where ${READABLE} and d.sha256 = $3`,
      [doc.conversationId, m.firmId, doc.sha256],
    );
    return kept.rows[0] ?? null;
  });
}

/**
 * Deletes one of the member's chats (`deleteConversation`) and answers the references of its stored files, for
 * the caller to remove from the provider. Nothing is returned for a chat the member can't delete.
 */
export async function deleteConversationWithFiles(db: SpectorDb, m: Actor, id: string): Promise<{ status: "ok" | "not_found"; fileRefs: string[] }> {
  if (!isUuid(id)) return { status: "not_found", fileRefs: [] };
  const refs = await asServerFor(db, m, (q) =>
    q.query<{ fileRef: string }>(`select d.file_ref as "fileRef" from public.conversation_documents d where ${READABLE}`, [id, m.firmId]),
  );
  const status = await deleteConversation(db, m, id);
  return { status, fileRefs: status === "ok" ? refs.rows.map((r) => r.fileRef) : [] };
}
