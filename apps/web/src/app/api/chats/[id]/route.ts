import { connection } from "next/server";
import { fileConversation, isUuid, markConversation, renameConversation } from "@spector/db";
import { z } from "zod";
import { CHAT_NOT_FOUND_COPY, chatFileStore, chatOn, deleteChat, SIGN_IN_TO_ASK_COPY } from "@/lib/chat-server";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

/** One change at a time, as the chat's menu makes them. */
const ChatChangeBody = z.union([
  z.object({ title: z.string().max(400) }).strict(),
  z.object({ pinned: z.boolean() }).strict(),
  z.object({ archived: z.boolean() }).strict(),
  z.object({ matterId: z.string().uuid() }).strict(),
]);

const RENAME_BLANK_COPY = "Give the chat a name.";
const MATTER_REFUSED_COPY = "This chat can't be added to that matter.";
const MATTER_VIEW_ONLY_COPY = "You can view that matter, not work on it, so a chat you've shared can't be added to it.";
const MATTER_FIXED_COPY = "This chat is already on a matter.";
const CLIENT_CHAT_FIXED_COPY = "A client's chat can't be moved to a matter yet.";

async function context(ctx: { params: Promise<{ id: string }> }) {
  await connection();
  if (!chatOn(process.env)) return { ok: false as const, response: error(404, NOT_FOUND_COPY) };
  const member = await currentMember();
  if (!member) return { ok: false as const, response: error(401, SIGN_IN_TO_ASK_COPY) };
  const { id } = await ctx.params;
  if (!isUuid(id)) return { ok: false as const, response: error(404, CHAT_NOT_FOUND_COPY) };
  const db = await firmDbFromEnv(process.env);
  if (!db) return { ok: false as const, response: error(404, NOT_FOUND_COPY) };
  return { ok: true as const, member, id, db };
}

/**
 * Changes a chat from its menu: `{ title }` renames it, `{ matterId }` files it (the owner's, unfiled, on a matter
 * they can read); `{ pinned }` and `{ archived }` change the member's own list, for a chat shared with them too.
 * 204 done; 400 unreadable or a blank title; 404 for a chat the member can't change (the same for an unknown one);
 * 409 a chat already on a matter, or a client's chat (not filed until filing knows about clients).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/chats/[id]">): Promise<Response> {
  const c = await context(ctx);
  if (!c.ok) return c.response;
  const body = ChatChangeBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return error(400, "The request couldn't be read.");
  const change = body.data;
  try {
    if ("title" in change) {
      const r = await renameConversation(c.db, c.member, c.id, change.title);
      if (r === "invalid") return error(400, RENAME_BLANK_COPY);
      return r === "ok" ? new Response(null, { status: 204 }) : error(404, CHAT_NOT_FOUND_COPY);
    }
    if ("matterId" in change) {
      const r = await fileConversation(c.db, c.member, c.id, change.matterId);
      if (r === "filed") return error(409, MATTER_FIXED_COPY);
      if (r === "client_chat") return error(409, CLIENT_CHAT_FIXED_COPY);
      if (r === "view_only") return error(403, MATTER_VIEW_ONLY_COPY);
      if (r === "not_allowed") return error(404, MATTER_REFUSED_COPY);
      return r === "ok" ? new Response(null, { status: 204 }) : error(404, CHAT_NOT_FOUND_COPY);
    }
    const r = await markConversation(c.db, c.member, c.id, change);
    return r === "ok" ? new Response(null, { status: 204 }) : error(404, CHAT_NOT_FOUND_COPY);
  } catch {
    return error(503, "The chat couldn't be changed. Please try again.");
  }
}

/** Deletes one of the member's own chats and its stored document. 204; 404 for one they can't delete. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/chats/[id]">): Promise<Response> {
  const c = await context(ctx);
  if (!c.ok) return c.response;
  try {
    const r = await deleteChat(c.db, c.member, c.id, chatFileStore(process.env));
    return r === "ok" ? new Response(null, { status: 204 }) : error(404, CHAT_NOT_FOUND_COPY);
  } catch {
    return error(503, "The chat couldn't be deleted. Please try again.");
  }
}
