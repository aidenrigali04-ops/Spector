import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { changeVersions, listVersions, VERSIONS_STATUS, type VersionsResult } from "@/server/docs/versions";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** A name is a hundred characters: anything much longer isn't one. */
const MAX_BODY_BYTES = 10_000;

function reply(result: VersionsResult): Response {
  if ("versions" in result) return answer(result);
  return answer({ error: result.error === "missing" ? "not_found" : result.error }, VERSIONS_STATUS[result.error]);
}

/**
 * A document's version history (server/docs/versions.ts).
 *
 * - GET: 200 { versions }, newest first.
 * - POST { op: "name", version, name } names a version (empty takes the name off); { op: "name_current", name }
 *   names the current text; { op: "seal" } keeps the newest version apart from the next save (before a restore).
 *   200 { versions, named }.
 * - 404 { error: "not_found" }: no such document or version for this person (missing, or behind a wall), or nobody
 *   signed in. 410 removed: the document is in the trash (naming only). 503 off: versions aren't in this database.
 * - 400, 403 (another site), 413, 415: refused as sent. 500: failed, worth trying again.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/[id]/versions">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    const { id } = await ctx.params;
    return reply(await listVersions(id, member));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a document's versions", err);
    return answer({ error: "failed" }, 500);
  }
}

export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/versions">) {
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
    return reply(await changeVersions(id, body, member));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not keep a document's versions", err);
    return answer({ error: "failed" }, 500);
  }
}
