import { unstable_rethrow } from "next/navigation";
import { composerDocument } from "@/server/composer/document";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * A document named in the chat box: `{ id, title, text, words, parts }`, as the signed-in member may read it. One in
 * the trash, behind a wall or never there answers the same 404.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return answer({ error: "forbidden" }, 403);
  try {
    const refused = await refuseVisitor();
    if (refused) return refused;
    const { data, error } = await composerDocument((await params).id);
    if (error) {
      console.error("[spector] A document couldn't be read for the chat box", error);
      return answer({ error: "unavailable" }, 500);
    }
    return data ? answer(data) : answer({ error: "not_found" }, 404);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A document couldn't be read for the chat box", err);
    return answer({ error: "unavailable" }, 500);
  }
}
