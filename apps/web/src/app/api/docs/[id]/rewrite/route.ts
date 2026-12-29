import { changeSelection, docsFixtureModel, rewriteSelection } from "@spector/brain";
import { keepsAll, passagesOf, REWRITE_BLOCKS_MAX, REWRITE_MAX, REWRITE_STYLES, rewritePieces, WRITE_CHANGES_MAX, WRITE_REQUEST_MAX, type DocRewrite, type RewriteBar } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { Picks, recordsFor } from "@/server/docs/picks";
import { getDocument } from "@/server/docs/queries";
import { stretch, STRETCH_CHANGED } from "@/server/docs/stretches";

/** A long selection takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { rewrite: DocRewrite; revision: number; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z
  .object({
    /** One of the menu's ways, their own words, or one and then the other. */
    style: z.enum(REWRITE_STYLES).nullable().default(null),
    /** What they asked for in their own words, in order: the last is what's wanted now. */
    words: z
      .array(z.string().trim().min(1).max(WRITE_REQUEST_MAX))
      .max(WRITE_CHANGES_MAX)
      .default([]),
    /** Each stretch as it came back last, when that's what they want changed. */
    draft: z
      .array(z.string().max(REWRITE_MAX * 3))
      .max(REWRITE_BLOCKS_MAX)
      .refine((all) => all.reduce((n, d) => n + d.length, 0) <= REWRITE_MAX * 3)
      .optional(),
    picks: Picks,
    // Past the limits it's still read, to say so.
    targets: z
      .array(stretch(REWRITE_MAX * 10))
      .min(1)
      .max(REWRITE_BLOCKS_MAX * 50),
  })
  .strict()
  .refine(({ style, words, draft }) => (words.length ? !style || draft : style && !draft));

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't rewrite this. Try again.";
const BARRED: Record<RewriteBar, string> = {
  changed: STRETCH_CHANGED,
  suggested: "Part of this is only suggested. Accept or reject those suggestions, then try again.",
  code: "Part of this is code, which Spector leaves as it is. Select the text around it.",
  too_long: `That's too much to rewrite at once. Select up to ${REWRITE_BLOCKS_MAX} paragraphs, or a shorter part.`,
};

/**
 * Rewrites what's selected in a document: { style, words, draft, picks, targets } in, { rewrite, revision, notRead } out
 * (packages/brain/src/features/docs/rewrite.ts, and change.ts for their own words, which reads the firm's records too).
 * The browser says which stretches, and the server reads them here, as the person asking, from the last save: the
 * editor saves first. It changes nothing: the person sees the rewrite, and the editor puts it in as their suggestion.
 * Only for someone who may edit the document.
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
    const { style, words, draft, picks, targets } = body.data;
    const read = rewritePieces(doc.content, targets);
    if ("bar" in read) return answer({ error: BARRED[read.bar] }, 409);
    const { pieces } = read;
    // A draft of something else, or one that lost what these stretches keep.
    if (draft && (draft.length !== pieces.length || !draft.every((d, i) => keepsAll(pieces[i]!.text, d)))) return answer({ error: STRETCH_CHANGED }, 409);
    // Their own words may ask for something on file. The menu's ways never do.
    const filed = words.length ? await recordsFor(doc, member, { words: words.join("\n"), picks }) : undefined;
    // Stopped while the records were read: it uses none of the day's questions.
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "docs-rewrite",
      member,
      clientIds: [doc.client.id, ...(filed?.clientIds ?? [])],
      typed: words.join("\n"),
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) => {
        const input = { title: doc.title, passages: passagesOf(doc.content), pieces, client: doc.client.name, context, signal: request.signal };
        return style && !words.length ? rewriteSelection({ ...input, style }, model) : changeSelection({ ...input, style, words, draft, records: filed }, model);
      },
    });
    return run.ok ? answer({ rewrite: run.data, revision: doc.revision, notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't rewrite part of a document", err);
    return answer({ error: FAILED }, 500);
  }
}
