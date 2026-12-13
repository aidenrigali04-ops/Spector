import { connection } from "next/server";
import { SIGN_IN_TO_ASK_COPY } from "@/lib/chat-server";
import { addNoteFromChat, NOTE_FROM_CHAT_NOT_FOUND_COPY } from "@/lib/client-notes-from-chat";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";

/**
 * Highlighted answer text added to a client as a note: `{ title, body, conversationId, messageId }`.
 * 201 added; 400 unreadable; 401 signed out; 404 while the firm database is off, and for a client, chat or answer
 * the member can't see (walls read as missing).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/clients/[id]/notes-from-chat">) {
  await connection();
  const member = await currentMember();
  if (!member) return Response.json({ error: SIGN_IN_TO_ASK_COPY }, { status: 401 });
  const db = await firmDbFromEnv(process.env);
  if (!db) return Response.json({ error: NOTE_FROM_CHAT_NOT_FOUND_COPY }, { status: 404 });
  const { id } = await ctx.params;
  return addNoteFromChat(db, member, id, request);
}
