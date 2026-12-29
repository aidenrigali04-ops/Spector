import "server-only";
import { addClientNoteFromChat, CLIENT_NOTE_BODY_MAX, CLIENT_NOTE_TITLE_MAX, isUuid, type Actor, type SpectorDb } from "@spector/db";
import { z } from "zod";
import { viewOnlyWords } from "@/server/crm/view-only";

/**
 * Adding highlighted answer text to a client as a note (`addClientNoteFromChat`), linked to its chat and answer.
 * Kept apart from the route file so it can be tested without a server.
 */

export const NOTE_FROM_CHAT_NOT_FOUND_COPY = "This client wasn't found.";
export const NOTE_FROM_CHAT_INVALID_COPY = "The note couldn't be read.";

export const NoteFromChatBody = z.object({
  title: z.string().max(CLIENT_NOTE_TITLE_MAX).nullable().optional(),
  body: z.string().trim().min(1).max(CLIENT_NOTE_BODY_MAX),
  conversationId: z.string(),
  messageId: z.string(),
});

/**
 * The response to `POST /api/clients/<id>/notes-from-chat`, for a signed-in member with the firm database open.
 * 201 added; 400 unreadable; 404 for a client, chat or answer the member can't see and for one that doesn't exist
 * (walls read as missing, so the same words for both); 403 for one they can only look at.
 */
export async function addNoteFromChat(db: SpectorDb, member: Actor, clientId: string, request: Request): Promise<Response> {
  const notFound = () => Response.json({ error: NOTE_FROM_CHAT_NOT_FOUND_COPY }, { status: 404 });
  if (!isUuid(clientId)) return notFound();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: NOTE_FROM_CHAT_INVALID_COPY }, { status: 400 });
  }
  const parsed = NoteFromChatBody.safeParse(body);
  if (!parsed.success) return Response.json({ error: NOTE_FROM_CHAT_INVALID_COPY }, { status: 400 });
  const { title, body: text, conversationId, messageId } = parsed.data;
  try {
    if ((await addClientNoteFromChat(db, member, { clientId, title: title ?? null, body: text, conversationId, messageId })) !== "ok") return notFound();
  } catch (err) {
    const words = viewOnlyWords(err);
    if (words) return Response.json({ error: words }, { status: 403 });
    throw err;
  }
  return Response.json({ ok: true }, { status: 201 });
}
