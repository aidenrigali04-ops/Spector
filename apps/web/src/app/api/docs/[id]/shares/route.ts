import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { changeShares, readShares, SHARES_STATUS, type SharesResult } from "@/server/docs/shares";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** A change is an id and a role: anything much longer isn't one. */
const MAX_BODY_BYTES = 2_000;

function reply(result: SharesResult): Response {
  if ("shares" in result) return answer(result);
  return answer(
    { error: result.error === "missing" ? "not_found" : result.error },
    SHARES_STATUS[result.error],
  );
}

/**
 * Who may do what with a document (server/docs/shares.ts).
 *
 * - GET: 200 { shares: { owner, people, general, you, candidates } }.
 * - POST { op: "share", person, role } gives someone a role (role null takes their share away); { op: "general",
 *   role } sets what everyone else may do. 200 { shares }, as they are now.
 * - 404 { error: "not_found" }: no such document for this person (missing, or behind a wall), or nobody signed in.
 *   403 read_only: only editors change who has access. 409 owner: the owner always edits. 409 cant_open: that
 *   person can't open the document, and sharing never opens a wall. 410 removed: the document is in the trash.
 *   503 off: sharing isn't in this database yet.
 * - 400, 403 (another site), 413, 415: refused as sent. 500: failed, worth trying again.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/[id]/shares">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    const { id } = await ctx.params;
    return reply(await readShares(id, member));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a document's sharing", err);
    return answer({ error: "failed" }, 500);
  }
}

export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/shares">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return answer({ error: "unsupported" }, 415);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    let body: unknown;
    try {
      const text = await request.text();
      if (Buffer.byteLength(text) > MAX_BODY_BYTES) return answer({ error: "too_large" }, 413);
      body = JSON.parse(text);
    } catch {
      return answer({ error: "bad_request" }, 400);
    }
    const { id } = await ctx.params;
    return reply(await changeShares(id, body, member));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not share a document", err);
    return answer({ error: "failed" }, 500);
  }
}
