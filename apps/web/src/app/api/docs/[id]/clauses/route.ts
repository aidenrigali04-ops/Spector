import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { currentMember } from "@/lib/member";
import { ClauseQuery, readDocClauses } from "@/server/docs/clauses";
import { fromThisSite } from "@/server/docs/from-this-site";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * Insert > Clause in a document: { q, category } in, { clauses, values } out (server/docs/clauses.ts). The firm's
 * clauses and Spector's starters whose title or text holds `q`, as this document would take them, and what its client
 * and matter fill their merge fields with. A POST, so what someone is looking for stays out of addresses and logs. The
 * app's own pages ask; another site gets nothing, and a document behind a wall is as absent as one that isn't there.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/clauses">) {
  if (!fromThisSite(request)) return answer({ error: "forbidden" }, 403);
  const query = ClauseQuery.safeParse(await request.json().catch(() => null));
  const { id } = await ctx.params;
  if (!query.success) return answer({ error: "bad_request" }, 400);
  try {
    if (!z.uuid().safeParse(id).success || !(await currentMember())) return answer({ error: "not_found" }, 404);
    const { data, error } = await readDocClauses(id, query.data);
    if (error) {
      console.error("[spector] Couldn't read the clause library for a document", error);
      return answer({ error: "failed" }, 500);
    }
    return data ? answer(data) : answer({ error: "not_found" }, 404);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read the clause library for a document", err);
    return answer({ error: "failed" }, 500);
  }
}
