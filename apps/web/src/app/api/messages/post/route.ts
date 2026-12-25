import { unstable_rethrow } from "next/navigation";
import { currentMember } from "@/lib/member";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { postMessage } from "@/server/messages/actions";
import { passing, type PostBody, type Sent } from "@/server/messages/write";
import { pgCode } from "@/server/sql";

const answer = (body: Sent, status = 200) => Response.json(body, { status, headers: PRIVATE });
const no = (error: string, status: number) => answer({ ok: false, error }, status);

/**
 * Stores a message. Sends come here and not to a server action because a page runs its server actions one after
 * another, and one left open by a deploy can no longer find them: here a send waits for nothing else on the page, can
 * be given up on, and outlives a closing tab. Sending the same one again gives back the one that's stored.
 *
 * - 200 { ok: true, data }: stored. 200 { ok: false, error }: refused, and it would be again.
 * - 401: signed out, or someone other than who wrote it is signed in now. It isn't sent as theirs.
 * - 503: Spector is away just now, and nothing is wrong with the message.
 * - 500: storing this one broke something.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return no("That can't be sent from here.", 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return no("That isn't a message.", 415);
  try {
    const member = await currentMember();
    const m = (await request.json().catch(() => null)) as Partial<PostBody> | null;
    if (!member || (m && m.from !== member.userId)) return no("Sign in again to send it.", 401);
    if (!m) return no("That isn't a message.", 400);
    const r = await postMessage(m.channel!, m.typed!, m.clientMsgId!, Array.isArray(m.files) ? m.files : [], m.reply ?? null);
    return answer(r, !r.ok && r.later ? 503 : 200);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not store a message", error);
    return no("That didn't go through. Try again.", passing(pgCode(error)) ? 503 : 500);
  }
}
