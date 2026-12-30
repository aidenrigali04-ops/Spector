import { agreementsFixtureModel, rewordAgreement } from "@spector/brain";
import { keepsAll, REWRITE_BLOCKS_MAX, REWRITE_MAX, REWRITE_STYLES, rewritePieces, WRITE_CHANGES_MAX, WRITE_REQUEST_MAX, type DocRewrite, type RewriteBar } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { draftToRead } from "@/server/agreements/reading";
import { recordsToWriteFrom } from "@/server/agreements/records";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { Picks } from "@/server/docs/picks";
import { stretch, STRETCH_CHANGED } from "@/server/docs/stretches";

/** A long selection takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { rewrite: DocRewrite; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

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

const NOT_FOUND = "This agreement isn't available.";
const FAILED = "Spector couldn't reword this. Try again.";
const HELD = { sent: "This agreement has been sent, so its text can't change.", view: "Only someone who can edit this agreement can reword it." };
const TOO_LONG = `That's too much to reword at once. Select up to ${REWRITE_BLOCKS_MAX} paragraphs, or a shorter part.`;
/** An agreement holds no suggestions and no code, so a stretch that reads as either isn't what was selected. */
const BARRED: Record<RewriteBar, string> = { changed: STRETCH_CHANGED, suggested: STRETCH_CHANGED, code: STRETCH_CHANGED, too_long: TOO_LONG };

/**
 * Rewords what's selected in a draft agreement: { style, words, draft, picks, targets } in, { rewrite, notRead } out
 * (packages/brain/src/features/agreements/reword.ts). The browser says which stretches, and the server reads them here,
 * as the person asking, from the last save: the editor saves first. It changes nothing: the person sees the reword, and
 * using it is their own edit of the draft, saved as any other (saveAgreementBody). Only for a draft they may edit.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/agreements/[id]/reword">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "agreements-reword")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That selection couldn't be read. Select it again." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const read = await draftToRead((await ctx.params).id);
    if (!read) return answer({ error: NOT_FOUND }, 404);
    if ("bar" in read) return answer({ error: HELD[read.bar] }, read.bar === "sent" ? 409 : 403);
    const { agreement, content, passages, stands } = read;
    const { style, words, draft, picks, targets } = body.data;
    const selected = rewritePieces(content, targets);
    if ("bar" in selected) return answer({ error: BARRED[selected.bar] }, 409);
    const { pieces } = selected;
    // A draft of something else, or one that lost what these stretches keep.
    if (draft && (draft.length !== pieces.length || !draft.every((d, i) => keepsAll(pieces[i]!.text, d)))) return answer({ error: STRETCH_CHANGED }, 409);
    // Their own words may ask for something on file. The menu's ways never do.
    const filed = words.length ? await recordsToWriteFrom(agreement, member, { words: words.join("\n"), picks }) : undefined;
    // Stopped while the records were read: it uses none of the day's questions.
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "agreements-reword",
      member,
      clientIds: [agreement.client_id, ...(filed?.clientIds ?? [])],
      typed: words.join("\n"),
      matterId: agreement.matter_id,
      signal: request.signal,
      recorded: agreementsFixtureModel,
      call: (model, context) =>
        rewordAgreement({ title: agreement.title, passages, stands, pieces, client: agreement.client_name, style, words, draft, records: filed, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ rewrite: run.data, notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't reword part of an agreement", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
