import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";
import { readVersion, VERSIONS_STATUS } from "@/server/docs/versions";

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * One version of a document, with its text: 200 { version: { id, name, authorName, startedAt, savedAt, title,
 * content } }. 404 { error: "not_found" } for a version this person can't read, or another document's.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/[id]/versions/[version]">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "not_found" }, 404);
    const { id, version } = await ctx.params;
    const result = await readVersion(id, version, member);
    if ("version" in result) return answer(result);
    return answer({ error: result.error === "missing" ? "not_found" : result.error }, VERSIONS_STATUS[result.error]);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a document's version", err);
    return answer({ error: "failed" }, 500);
  }
}
