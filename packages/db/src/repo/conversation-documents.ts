import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { Actor } from "./errors";

/**
 * A chat's stored document (`conversation_documents`, one per chat): the name, hash and length of the document
 * the chat reads, and the reference to the file stored with the model provider. Never the text. The reference is
 * server-side only, so no member reads the table: every function here runs as the server, with the member in
 * the session, and touches only a chat the member can read (`private.can_read_conversation`, which follows the
 * matter wall); only `chatFileTakenOut` is the server's own. Every function that drops a row answers the references
 * whose files the caller must remove.
 */

/** What a row holds in place of its reference once its file was taken out: the chat still names the document, and asks for it again. */
export const TAKEN_OUT = "removed";

export interface StoredChatDocument {
  name: string;
  sha256: string;
  chars: number;
  fileRef: string;
  /** When it was stored, as an instant. */
  savedAt: string;
  /** Its file was taken out (`chatFileTakenOut`): there is nothing to read until it is added again. */
  gone?: true;
}

const refsOf = (found: { fileRef: string }[]) => found.map((r) => r.fileRef).filter((ref) => ref !== TAKEN_OUT);

/** Runs `fn` as the server with `m` as the session's user, so `auth.uid()` and the read rule see the member. */
function asServerFor<T>(db: SpectorDb, m: Actor, fn: (q: Queryable) => Promise<T>): Promise<T> {
  return db.asServer(async (q) => {
    await q.query("select set_config('request.jwt.claim.sub', $1, true), set_config('spector.firm_id', $2, true)", [m.userId, m.firmId]);
    return fn(q);
  });
}

const READABLE = `d.conversation_id = $1 and d.workspace_id = $2 and private.can_read_conversation(d.conversation_id)`;

/**
 * Locks the chat's row for the rest of the transaction, if the member can read it. `no key update` serialises
 * document writes with each other and with a chat's deletion (which takes `update`), but not with new messages.
 */
async function lockChat(q: Queryable, m: Actor, conversationId: string, strength: "update" | "no key update"): Promise<boolean> {
  const r = await q.query(
    `select 1 from public.conversations c where c.id = $1 and c.workspace_id = $2 and private.can_read_conversation(c.id) for ${strength}`,
    [conversationId, m.firmId],
  );
  return r.rows.length > 0;
}

/** The chat's stored document, or null (none, or a chat the member can't read). */
export async function chatDocument(db: SpectorDb, m: Actor, conversationId: string): Promise<StoredChatDocument | null> {
  if (!isUuid(conversationId)) return null;
  const r = await asServerFor(db, m, (q) =>
    q.query<StoredChatDocument>(`select d.name, d.sha256, d.chars, d.file_ref as "fileRef", to_char(d.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "savedAt" from public.conversation_documents d where ${READABLE}`, [
      conversationId,
      m.firmId,
    ]),
  );
  const doc = r.rows[0];
  return doc ? { ...doc, ...(doc.fileRef === TAKEN_OUT ? { gone: true as const } : {}) } : null;
}

/**
 * Makes `doc` the chat's stored document, in one transaction with the chat locked. A different document the chat
 * held, or one whose file was taken out, is replaced: its reference is in `replaced`, for the caller to remove. The same document (by hash) keeps
 * the file saved first: `fileRef` is the one kept, which differs from `doc.fileRef` when another turn saved it
 * first (the caller then removes its own). `askedAt` is when the turn that sent it began: its text was read for what a
 * client chose then, so that's what it was stored as of. Null when the member can't read the chat, or it is gone (deleted
 * mid-turn): the caller removes its upload.
 */
export async function saveChatDocument(
  db: SpectorDb,
  m: Actor,
  doc: { conversationId: string; name: string; sha256: string; chars: number; fileRef: string; askedAt?: Date },
): Promise<{ fileRef: string; replaced: string[] } | null> {
  if (!isUuid(doc.conversationId)) return null;
  return asServerFor(db, m, async (q) => {
    if (!(await lockChat(q, m, doc.conversationId, "no key update"))) return null;
    const replaced = await q.query<{ fileRef: string }>(
      `delete from public.conversation_documents d where ${READABLE} and (d.sha256 <> $3 or d.file_ref = $4) returning d.file_ref as "fileRef"`,
      [doc.conversationId, m.firmId, doc.sha256, TAKEN_OUT],
    );
    const inserted = await q.query<{ fileRef: string }>(
      `insert into public.conversation_documents (workspace_id, conversation_id, name, sha256, chars, file_ref, created_by, created_at)
       values ($2, $1, $3, $4, $5, $6, $7, least(now(), $8::timestamptz))
       on conflict (conversation_id) do nothing
       returning file_ref as "fileRef"`,
      [doc.conversationId, m.firmId, doc.name, doc.sha256, Math.round(doc.chars), doc.fileRef, m.userId, doc.askedAt?.toISOString() ?? null],
    );
    const kept =
      inserted.rows[0] ??
      (
        await q.query<{ fileRef: string }>(`select d.file_ref as "fileRef" from public.conversation_documents d where ${READABLE}`, [
          doc.conversationId,
          m.firmId,
        ])
      ).rows[0];
    return kept ? { fileRef: kept.fileRef, replaced: refsOf(replaced.rows) } : null;
  });
}

/**
 * Clears the chat's stored document (its chip removed), or, with `fileRef`, only the row holding that file (one
 * found gone), so a newer document saved meanwhile stays. Answers the references dropped, for the caller to remove.
 */
export async function clearChatDocument(db: SpectorDb, m: Actor, conversationId: string, fileRef?: string): Promise<string[]> {
  if (!isUuid(conversationId)) return [];
  const r = await asServerFor(db, m, (q) =>
    q.query<{ fileRef: string }>(
      `delete from public.conversation_documents d where ${READABLE} ${fileRef === undefined ? "" : "and d.file_ref = $3"} returning d.file_ref as "fileRef"`,
      fileRef === undefined ? [conversationId, m.firmId] : [conversationId, m.firmId, fileRef],
    ),
  );
  return refsOf(r.rows);
}

/** Marks a file of one of the firm's chats, whoever's it is, as taken out. A chat that holds another file by now keeps it. */
export async function chatFileTakenOut(db: SpectorDb, firmId: string, fileRef: string): Promise<void> {
  await db.asServer((q) => q.query("update public.conversation_documents set file_ref = $3 where workspace_id = $1 and file_ref = $2", [firmId, fileRef, TAKEN_OUT]));
}

/**
 * Deletes one of the member's chats and answers its stored document's reference, for the caller to remove. One
 * transaction: the chat is locked first, so no turn can save a document between reading the reference and the
 * delete (a save waits, then finds the chat gone); the delete itself runs as the member, under the chats' own
 * row-level security. Nothing is deleted or returned for a chat the member can't delete.
 */
export async function deleteConversationWithFiles(db: SpectorDb, m: Actor, id: string): Promise<{ status: "ok" | "not_found"; fileRefs: string[] }> {
  if (!isUuid(id)) return { status: "not_found", fileRefs: [] };
  return asServerFor(db, m, async (q) => {
    if (!(await lockChat(q, m, id, "update"))) return { status: "not_found" as const, fileRefs: [] };
    const refs = await q.query<{ fileRef: string }>(`select d.file_ref as "fileRef" from public.conversation_documents d where ${READABLE}`, [id, m.firmId]);
    await q.query("set local role authenticated");
    await q.query("select set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: m.userId, role: "authenticated" }),
    ]);
    const deleted = await q.query("delete from public.conversations where id = $1 and workspace_id = $2 returning id", [id, m.firmId]);
    return deleted.rows.length > 0 ? { status: "ok" as const, fileRefs: refsOf(refs.rows) } : { status: "not_found" as const, fileRefs: [] };
  });
}
