import { connection } from "next/server";
import { conversationShares, isUuid, listTeam, setConversationShares } from "@spector/db";
import { z } from "zod";
import { CHAT_NOT_FOUND_COPY, chatOn, SIGN_IN_TO_ASK_COPY } from "@/lib/chat-server";
import { NOT_FOUND_COPY } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { SHARE_VIEW_ONLY_COPY } from "@/lib/chat-sharing";

const error = (status: number, message: string) => Response.json({ error: message }, { status });

const SharesBody = z.object({ firm: z.boolean(), members: z.array(z.string().uuid()).max(500) }).strict();
const SHARE_REFUSED_COPY = "Chats can be shared only with people at your firm.";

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
 * Who one of the member's own chats is shared with, and the people at the firm it could be shared with (signed-up
 * members only, never the member themselves): `{ firm, members, people: [{ id, name, email }] }`, and `viewOnly` when
 * its matter is theirs to look at only. 404 for a chat that isn't theirs.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/chats/[id]/shares">): Promise<Response> {
  const c = await context(ctx);
  if (!c.ok) return c.response;
  try {
    const shares = await conversationShares(c.db, c.member, c.id);
    if (!shares) return error(404, CHAT_NOT_FOUND_COPY);
    const team = await listTeam(c.db, c.member);
    const people = team
      .filter((p) => !p.invited && p.userId !== c.member.userId)
      .map((p) => ({ id: p.userId, name: p.name || p.email, email: p.email }));
    return Response.json({ ...shares, people });
  } catch {
    return error(503, "Sharing couldn't be read. Please try again.");
  }
}

const CLIENT_CHAT_SHARE_COPY = "A client's chat can't be shared yet.";

/**
 * Shares the chat with exactly `{ firm, members }`. 204; 400 unreadable or someone outside the firm; 404 not theirs;
 * 409 a client's chat (not shared until sharing knows about clients); 403 a chat about a matter they can only look at,
 * whose shares they can still end.
 */
export async function PUT(request: Request, ctx: RouteContext<"/api/chats/[id]/shares">): Promise<Response> {
  const c = await context(ctx);
  if (!c.ok) return c.response;
  const body = SharesBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return error(400, "The request couldn't be read.");
  try {
    const r = await setConversationShares(c.db, c.member, c.id, body.data);
    if (r === "not_allowed") return error(400, SHARE_REFUSED_COPY);
    if (r === "client_chat") return error(409, CLIENT_CHAT_SHARE_COPY);
    if (r === "view_only") return error(403, SHARE_VIEW_ONLY_COPY);
    return r === "ok" ? new Response(null, { status: 204 }) : error(404, CHAT_NOT_FOUND_COPY);
  } catch {
    return error(503, "The chat couldn't be shared. Please try again.");
  }
}
