import { connection } from "next/server";
import { isUuid } from "@spector/db";
import {
  CHAT_NOT_FOUND_COPY,
  chatFileStore,
  removeChatDocument,
  SIGN_IN_TO_ASK_COPY,
} from "@/lib/chat-server";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * The chat's document chip was removed: its stored document is cleared and the file removed, so no later turn
 * reads it. 204 whether or not there was one, and for a chat the member can't read (nothing is touched, and
 * nothing is revealed); 401 signed out; 404 while the firm database is off or for a malformed id.
 */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/chats/[id]/document">) {
  await connection();
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const { id } = await ctx.params;
  if (!isUuid(id)) return error(404, CHAT_NOT_FOUND_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);
  await removeChatDocument(db, member, id, chatFileStore(process.env));
  return new Response(null, { status: 204 });
}
