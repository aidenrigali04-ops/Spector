import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { readFirmWords } from "@/server/docs/firm-words";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * The firm's dictionary, for spelling in a document: { words, removable }, the words its members added (as first
 * added, in alphabetical order) and whether the signed-in person may take them out (owners and admins). The
 * app's own pages ask; another site gets nothing, and a visitor finds nothing here.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return answer({ error: "forbidden" }, 403);
  try {
    if (!(await currentMember())) return answer({ error: "not_found" }, 404);
    const { data, error } = await readFirmWords();
    if (error) {
      console.error("[spector] The firm's dictionary couldn't be read", error);
      return answer({ error: "unavailable" }, 500);
    }
    return answer(data);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The firm's dictionary couldn't be read", err);
    return answer({ error: "unavailable" }, 500);
  }
}
