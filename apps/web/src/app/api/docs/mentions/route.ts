import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { MentionQuery, searchMentions } from "@/server/docs/mentions";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * The @ menu's search in a document: `q` is what's typed after the @ (trimmed, at most 80 characters; empty for
 * each kind's first five). { results: { person, client, matter, document } }, at most five of each, as the
 * signed-in person sees them: nothing behind a wall, deleted or in the trash. The app's own pages ask; another
 * site gets nothing, and a visitor finds nothing here.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return answer({ error: "forbidden" }, 403);
  try {
    if (!(await currentMember())) return answer({ error: "not_found" }, 404);
    const q = MentionQuery.safeParse(new URL(request.url).searchParams.get("q") ?? "");
    if (!q.success) return answer({ error: "bad_request" }, 400);
    const { data, error } = await searchMentions(q.data);
    if (error) {
      console.error("[spector] The @ menu's search failed", error);
      return answer({ error: "unavailable" }, 500);
    }
    return answer({ results: data });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The @ menu's search failed", err);
    return answer({ error: "unavailable" }, 500);
  }
}
