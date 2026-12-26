import { connection } from "next/server";
import { createConversation, listChats } from "@spector/db";
import { CHAT_NOT_FOUND_COPY, chatOn, CreateChatBody, SIGN_IN_TO_ASK_COPY } from "@/lib/chat-server";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/**
 * Starts a chat: `{ scope }` (unfiled, a client, a matter with its client, or an agreement; the old `{ matterId? }`
 * still works) → `{ id }`. 404 while chat is off (`chatOn`), 401 signed out. A matter, client or agreement the member
 * can't read, and a matter under another client, answer the same 404 as an unknown one.
 */
export async function POST(request: Request) {
  await connection();
  if (!chatOn(process.env)) return error(404, NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const body = CreateChatBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return error(400, "The request couldn't be read.");
  const db = await firmDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);
  let made: Awaited<ReturnType<typeof createConversation>>;
  try {
    made = await createConversation(db, member, body.data);
  } catch {
    return error(503, "The chat couldn't be started. Please try again.");
  }
  if ("error" in made) return error(404, CHAT_NOT_FOUND_COPY);
  return Response.json({ id: made.id });
}

/**
 * The member's chats for the rail, pinned first and then newest: their own and those shared with them (`?limit=N`,
 * at most 50; `?archived=1` for the archived ones instead). `{ chats: [{ id, title, updatedAt, pinned, archived,
 * owned, sharedBy, matter, client }] }` (`matter`: `{ id, name }` or null, for the row's menu; `client`: a client
 * chat's client, `{ id, name }`, or null).
 */
export async function GET(request: Request) {
  await connection();
  if (!chatOn(process.env)) return error(404, NOT_FOUND_COPY);
  const member = await currentMember();
  if (!member) return error(401, SIGN_IN_TO_ASK_COPY);
  const db = await firmDbFromEnv(process.env);
  if (!db) return error(404, NOT_FOUND_COPY);
  const params = new URL(request.url).searchParams;
  const raw = Number(params.get("limit"));
  const limit = Number.isInteger(raw) && raw > 0 ? Math.min(raw, 50) : 8;
  try {
    const rows = await listChats(db, member, { limit, archived: params.get("archived") === "1" });
    return Response.json({
      chats: rows.map(({ id, title, updatedAt, pinned, archived, owned, sharedBy, matterId, matterName, clientId, clientName }) => ({
        id,
        title,
        updatedAt,
        pinned,
        archived,
        owned,
        sharedBy,
        matter: matterId && matterName ? { id: matterId, name: matterName } : null,
        client: clientId && clientName ? { id: clientId, name: clientName } : null,
      })),
    });
  } catch {
    return error(503, "Chats couldn't be read. Please try again.");
  }
}
