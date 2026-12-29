import { docsFixtureModel, rewriteSelection } from "@spector/brain";
import { passagesOf, REWRITE_BLOCKS_MAX, REWRITE_MAX, REWRITE_STYLES, rewritePieces, type DocRewrite, type RewriteBar } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { getDocument } from "@/server/docs/queries";
import { stretch, STRETCH_CHANGED } from "@/server/docs/stretches";

/** A long selection takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { rewrite: DocRewrite; revision: number } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z
  .object({
    style: z.enum(REWRITE_STYLES),
    // Past the limits it's still read, to say so.
    targets: z
      .array(stretch(REWRITE_MAX * 10))
      .min(1)
      .max(REWRITE_BLOCKS_MAX * 50),
  })
  .strict();

const NOT_FOUND = "This document isn't available.";
const BARRED: Record<RewriteBar, string> = {
  changed: STRETCH_CHANGED,
  suggested: "Part of this is only suggested. Accept or reject those suggestions, then try again.",
  code: "Part of this is code, which Spector leaves as it is. Select the text around it.",
  too_long: `That's too much to rewrite at once. Select up to ${REWRITE_BLOCKS_MAX} paragraphs, or a shorter part.`,
};

/**
 * Rewrites what's selected in a document: { style, targets } in, { rewrite, revision } out
 * (packages/brain/src/features/docs/rewrite.ts). The browser says which stretches, and the server reads them here, as
 * the person asking, from the last save: the editor saves first. It changes nothing: the person sees the rewrite, and
 * the editor puts it in as their suggestion. Only for someone who may edit the document.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/rewrite">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-rewrite")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That selection couldn't be read. Select it again." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    if (doc.role !== "editor") return answer({ error: "Only someone who can edit this document can rewrite it." }, 403);
    const read = rewritePieces(doc.content, body.data.targets);
    if ("bar" in read) return answer({ error: BARRED[read.bar] }, 409);
    const run = await runAiFeature({
      feature: "docs-rewrite",
      member,
      clientIds: [doc.client.id],
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) =>
        rewriteSelection(
          { title: doc.title, passages: passagesOf(doc.content), pieces: read.pieces, style: body.data.style, client: doc.client.name, context, signal: request.signal },
          model,
        ),
    });
    return run.ok ? answer({ rewrite: run.data, revision: doc.revision }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't rewrite part of a document", err);
    return answer({ error: "Spector couldn't rewrite this. Try again." }, 500);
  }
}
