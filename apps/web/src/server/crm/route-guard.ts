import "server-only";
import { currentMember } from "@/lib/member";

/** Private to the person who asked: no shared cache may keep it. */
export const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * The CRM routes answer a visitor with a 401 JSON body, not a redirect: a fetch would otherwise follow
 * `getViewer`'s redirect and read the sign-in page's HTML. Null for a signed-in member.
 */
export async function refuseVisitor(): Promise<Response | null> {
  if (await currentMember()) return null;
  return Response.json({ error: "sign_in" }, { status: 401, headers: PRIVATE });
}
