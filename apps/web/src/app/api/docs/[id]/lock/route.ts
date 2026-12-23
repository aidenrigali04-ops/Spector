import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { lockDocument } from "@/server/docs/locks";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** A lease request is a few words: anything longer isn't one. */
const MAX_BODY_BYTES = 1_000;

/**
 * One editor at a time: the editor's requests about a document's lease (server/docs/locks.ts), { op } in. Not a
 * server action, so its polls never wait in line with the page's own actions, and so a closing tab can let the
 * lease go with fetch(…, { keepalive: true }).
 *
 * - 200 { lock }: the lease as it is now (held, someone else's, or off while the database has no lease yet);
 *   { released } for a release.
 * - 404 { error: "not_found" }: no such document for this person (missing, or behind a wall), or nobody signed in.
 * - 410 { error: "removed" }: the document is in the trash.
 * - 403 { error: "read_only" }: shared with this person as a viewer or commenter: the lease is editors'.
 * - 400, 403 (another site), 413, 415: refused as sent. 500: failed, worth trying again.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/lock">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return answer({ error: "unsupported" }, 415);
  try {
    // A visitor finds nothing here.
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
    const result = await lockDocument(id, body, member);
    if ("lock" in result) return answer({ lock: result.lock });
    if ("released" in result) return answer({ released: result.released });
    if (result.error === "missing") return answer({ error: "not_found" }, 404);
    if (result.error === "removed") return answer({ error: "removed" }, 410);
    if (result.error === "read_only") return answer({ error: "read_only" }, 403);
    if (result.error === "invalid") return answer({ error: "bad_request" }, 400);
    return answer({ error: "unavailable" }, 500);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not keep a document's lease", err);
    return answer({ error: "unavailable" }, 500);
  }
}
