import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { changeComments, listComments, type CommentsResult } from "@/server/docs/comments";
import { fromThisSite } from "@/server/docs/from-this-site";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** A change is a comment, or the anchors the editor writes back: anything longer isn't one. */
const MAX_BODY_BYTES = 1_000_000;

const STATUS: Record<Extract<CommentsResult, { error: string }>["error"], number> = {
  missing: 404,
  removed: 410,
  locked: 409,
  too_many: 409,
  read_only: 403,
  cant_work: 409,
  invalid: 400,
  off: 503,
  failed: 500,
};

function reply(result: CommentsResult): Response {
  if ("threads" in result) return answer(result);
  const body = { error: result.error === "missing" ? "not_found" : result.error };
  return answer(body, STATUS[result.error]);
}

/**
 * A document's comments (server/docs/comments.ts). Not server actions, so the editor's polls never wait in line
 * with the page's own actions.
 *
 * - GET: 200 { threads }.
 * - POST { op, … }: does it, then 200 { threads, made? } (made: the id of a new thread or reply).
 * - 404 { error: "not_found" }: no such document or comment for this person (missing, or behind a wall), or
 *   nobody signed in. 410 removed: the document is in the trash. 409 locked: someone else is editing (anchors
 *   only); 409 too_many: the thread has all the replies it takes. 409 cant_work: assigned to somebody who can only
 *   view the matter. 403 read_only: shared with this person as a
 *   viewer. 503 off: comments aren't in this database yet.
 * - 400, 403 (another site), 413, 415: refused as sent. 500: failed, worth trying again.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/[id]/comments">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    const { id } = await ctx.params;
    return reply(await listComments(id, member));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a document's comments", err);
    return answer({ error: "failed" }, 500);
  }
}

export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/comments">) {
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
    return reply(await changeComments(id, body, member));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not keep a document's comments", err);
    return answer({ error: "failed" }, 500);
  }
}
