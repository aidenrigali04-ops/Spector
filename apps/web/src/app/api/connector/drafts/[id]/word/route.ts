import { attachmentHeader } from "@spector/core/docs";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { draftDepsFromEnv } from "@/lib/connector/draft";
import { draftForBrowser, draftWordFile } from "@/lib/connector/draft-word";
import { linkDepsFromEnv, peekLink } from "@/lib/connector/links";
import { matterContextDepsFromEnv } from "@/lib/connector/matter-sources";
import { memberLinkDepsFromEnv, memberLinks } from "@/lib/connector/member-links";
import { runsDepsFromEnv } from "@/lib/connector/runs";
import { connectorOn, requestOrigin } from "@/lib/connector/settings";
import { CONNECTOR_COOKIE } from "@/lib/connector/setup";
import { currentMember } from "@/lib/member";
import { EXPORT_TYPES } from "@/server/docs/export";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status: number) => Response.json(body, { status, headers: PRIVATE });

export const maxDuration = 60;

/**
 * The Word file of a draft the connector wrote (`export_word` answers this address). The address holds no secret:
 * the draft is read only for the browser whose cookie names the link that started it, or the signed-in member
 * who owns that link. It is opened from an assistant's conversation, so another site's link to it is expected;
 * it changes nothing.
 *
 * - 200: the file. 404 { error: "not_found" }: no such draft for this browser, or the connector is off.
 * - 500 { error: "failed" }: worth trying again.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/connector/drafts/[id]/word">) {
  await connection();
  const env = process.env;
  if (!connectorOn(env)) return answer({ error: "not_found" }, 404);
  try {
    const { id } = await ctx.params;
    const linkIds: string[] = [];
    const token = (await cookies()).get(CONNECTOR_COOKIE)?.value;
    if (token) {
      const state = await peekLink(linkDepsFromEnv(env), token);
      // Only a free link is held by a cookie. A member's link counts through their sign-in alone, which ends
      // with their membership; its secret in a cookie opens nothing.
      if (state.ok && state.link.kind === "demo") linkIds.push(state.link.id);
    }
    const member = await currentMember();
    if (member) linkIds.push(...(await memberLinks(memberLinkDepsFromEnv(env), member)).map((l) => l.id));
    if (linkIds.length === 0) return answer({ error: "not_found" }, 404);

    const runs = runsDepsFromEnv(env, requestOrigin(request, env));
    const draft = await draftForBrowser(draftDepsFromEnv(env, runs, matterContextDepsFromEnv(env)), linkIds, id);
    if (!draft) return answer({ error: "not_found" }, 404);
    const file = await draftWordFile(draft);
    return new Response(file.bytes as BodyInit, {
      status: 200,
      headers: {
        ...PRIVATE,
        "Content-Type": EXPORT_TYPES.docx,
        "Content-Disposition": attachmentHeader(file.fileName),
        "Content-Length": String(file.bytes.byteLength),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    // Never the error's own text in the answer: it could carry the draft.
    console.error("[spector] Could not make a draft's Word file");
    return answer({ error: "failed" }, 500);
  }
}
