import { unstable_rethrow } from "next/navigation";
import { composerNames, searchComposerNames } from "@/server/composer/names";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });
/** The longest thing worth looking for. */
const QUERY_MAX = 80;

/**
 * The names the chat box knows, as the signed-in member may see them: `{ entries, more, ordinary, timeZone, connected, invoices }`
 * (lib/smart/load.ts). With `q`, what's typed after an @: `{ entries }`, those that hold it. The app's own pages ask;
 * another site gets nothing.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return answer({ error: "forbidden" }, 403);
  try {
    const refused = await refuseVisitor();
    if (refused) return refused;
    const q = new URL(request.url).searchParams.get("q")?.trim() ?? null;
    if (q !== null && (q === "" || q.length > QUERY_MAX)) return answer({ entries: [] });
    const { data, error } = q === null ? await composerNames() : await searchComposerNames(q);
    if (error) {
      console.error("[spector] The chat box's names couldn't be read", error);
      return answer({ error: "unavailable" }, 500);
    }
    return answer(data);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The chat box's names couldn't be read", err);
    return answer({ error: "unavailable" }, 500);
  }
}
