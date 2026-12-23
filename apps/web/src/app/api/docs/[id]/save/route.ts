import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { MAX_CONTENT, saveDocumentText } from "@/server/docs/save";

/** Private to the person who saved: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * The request as sent, in bytes: the content's JSON (at most MAX_CONTENT characters, up to 4 bytes each in UTF-8,
 * which the save checks once it has parsed it) with the revision and the attempt around it.
 */
const MAX_BODY_BYTES = MAX_CONTENT * 4 + 10_000;

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * Saves a document's text: { schema, revision, attempt, content } in. The editor's saves come here rather than through a
 * server action, whose body Next caps at 1 MB, so a long document saves as a short one does, up to 5 million
 * characters of content (the body may be a few times that in bytes).
 *
 * - 200 { revision }: saved; the next save names this revision.
 * - 409 { stale: { revision, updated_by_name, updated_at, save_id } }: someone saved since.
 * - 410 { error: "removed" }: the document is in the trash.
 * - 423 { locked: { holder_name } }: someone else holds a live lease on it (they're editing).
 * - 400 { error: "outdated" }: the tab is on an older build, whose saves would leave out what it doesn't know. 400,
 *   so the builds from before this answer read it as a refusal for good: they keep the text in the browser, say it
 *   couldn't save, and don't send it again by themselves.
 * - 401 { error: "signed_out" } also when someone other than who typed it is signed in now.
 * - 400, 401 (signed out), 403, 404 (missing, or behind a wall), 413, 415: refused as sent; sending the same again
 *   gets the same. 500: failed, worth trying again.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/docs/[id]/save">) {
  // Only the app's own pages may save: a form or script on another site can't.
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return answer({ error: "unsupported" }, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES)
    return answer({ error: "too_large" }, 413);

  try {
    // Signed out answers as such, before the body is read, rather than sending the save to sign in.
    const member = await currentMember();
    if (!member) return answer({ error: "signed_out" }, 401);

    let body: unknown;
    try {
      const text = await request.text();
      if (Buffer.byteLength(text) > MAX_BODY_BYTES) return answer({ error: "too_large" }, 413);
      body = JSON.parse(text);
    } catch {
      return answer({ error: "bad_request" }, 400);
    }

    const { id } = await ctx.params;
    const result = await saveDocumentText(id, body, member);
    if ("revision" in result) return answer({ revision: result.revision });
    if ("stale" in result) return answer({ stale: result.stale }, 409);
    if ("locked" in result) return answer({ locked: result.locked }, 423);
    if ("removed" in result) return answer({ error: "removed" }, 410);
    if ("outdated" in result) return answer({ error: "outdated" }, 400);
    // Typed by someone else: to this tab, as if signed out, until its own person signs in again.
    if ("otherPerson" in result) return answer({ error: "signed_out" }, 401);
    if (result.error === "missing") return answer({ error: "not_found" }, 404);
    if (result.error === "invalid") return answer({ error: "bad_request" }, 400);
    if (result.error === "too_large") return answer({ error: "too_large" }, 413);
    // Shared as a viewer or commenter (or made one since it opened): the editor stops, as for a refused save.
    if (result.error === "read_only") return answer({ error: "read_only" }, 403);
    return answer({ error: "unavailable" }, 500);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not save a document", err);
    return answer({ error: "unavailable" }, 500);
  }
}
