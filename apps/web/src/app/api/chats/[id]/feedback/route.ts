import { connection } from "next/server";
import { recordFeedback } from "@/lib/chat-feedback";
import { SIGN_IN_TO_ASK_COPY } from "@/lib/chat-server";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { localDbFromEnv } from "@/lib/local-db";
import { currentMember } from "@/lib/member";

/**
 * Feedback on one of the chat's answers: `{ messageId, rating: "up" | "down", reason?, sentenceIndex? }`.
 * 201 saved; 400 unreadable; 401 signed out; 404 while the firm database is off, and for an unknown answer or
 * one in a chat the member can't read (the same words for both).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/chats/[id]/feedback">) {
  await connection();
  const member = await currentMember();
  if (!member) return Response.json({ error: SIGN_IN_TO_ASK_COPY }, { status: 401 });
  const db = await localDbFromEnv(process.env);
  if (!db) return Response.json({ error: NOT_FOUND_COPY }, { status: 404 });
  const { id } = await ctx.params;
  return recordFeedback(db, member, id, request);
}
