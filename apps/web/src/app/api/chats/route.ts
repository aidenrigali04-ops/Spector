import { connection } from "next/server";
import { createConversation, listConversations } from "@spector/db";
import { CHAT_NOT_FOUND_COPY, chatOn, CreateChatBody, SIGN_IN_TO_ASK_COPY } from "@/lib/chat-server";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { localDbFromEnv } from "@/lib/local-db";
import { currentMember } from "@/lib/member";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * Starts a chat: `{ matterId? }` → `{ id }`. 404 while chat is off (`chatOn`), 401 signed out. A matter the
 * member can't read answers the same 404 as an unknown one.
 */
export async function POST(request: Request) {
  await connection();
  if (!chatOn(process.env)) return error(404, NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const body = CreateChatBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return error(400, "The request couldn't be read.");
  const db = await localDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);
  let made: Awaited<ReturnType<typeof createConversation>>;
  try {
    made = await createConversation(db, member, { matterId: body.data.matterId ?? null });
  } catch {
    return error(503, "The chat couldn't be started. Please try again.");
  }
  if ("error" in made) return error(404, CHAT_NOT_FOUND_COPY);
  return Response.json({ id: made.id });
}

/** The member's own chats, newest first, for Recent: `{ chats: [{ id, title, updatedAt }] }` (`?limit=N`, at most 50). */
export async function GET(request: Request) {
  await connection();
  if (!chatOn(process.env)) return error(404, NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const db = await localDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);
  const raw = Number(new URL(request.url).searchParams.get("limit"));
  const limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 50) : 8;
  try {
    const rows = await listConversations(db, member, { limit });
    return Response.json({ chats: rows.map(({ id, title, updatedAt }) => ({ id, title, updatedAt })) });
  } catch {
    return error(503, "Chats couldn't be read. Please try again.");
  }
}
