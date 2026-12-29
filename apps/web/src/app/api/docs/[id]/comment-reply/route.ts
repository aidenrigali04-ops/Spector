import { docsFixtureModel, replyToComment } from "@spector/brain";
import { passagesOf, REPLY_WORDS_MAX, saidIn, type CommentReply } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { listComments } from "@/server/docs/comments";
import { fromThisSite } from "@/server/docs/from-this-site";
import { getDocument } from "@/server/docs/queries";
import { getViewer } from "@/server/viewer";

/** As long as a question about the document may take: a long one is read whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { reply: CommentReply; revision: number } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z
  .object({
    /** The thread, by its first comment. */
    comment: z.string().uuid(),
    /** What's typed for the reply so far. */
    words: z.string().trim().max(REPLY_WORDS_MAX).default(""),
  })
  .strict();

const NOT_FOUND = "This document isn't available.";
const NO_THREAD = "That comment isn't there any more.";
const FAILED = "Spector couldn't draft a reply. Try again.";

/**
 * A reply to a comment, drafted (Slice 8, Task 45): { comment, words } in, { reply, revision } out
 * (packages/brain/src/features/docs/comment-reply.ts). Everyone who can open the document reads its comments, so only the
 * document, the thread and what the person typed are read for it, and none of the firm's other records. Nothing is
 * posted: the reply goes in the box they were typing in. The document and the thread are read as the person asking; one
 * they may only view, and can't comment on, isn't written for.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/comment-reply">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-comments")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That couldn't be read. Try a shorter one." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    if (doc.role === "viewer") return answer({ error: "You can read this document, but not comment on it." }, 403);
    const [found, me] = await Promise.all([listComments(id, member), getViewer()]);
    const thread = "threads" in found ? found.threads.find((t) => t.id === body.data.comment) : undefined;
    if (!thread) return answer({ error: NO_THREAD }, 404);
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "docs-comments",
      member,
      clientIds: [doc.client.id],
      typed: body.data.words,
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) =>
        replyToComment({ title: doc.title, passages: passagesOf(doc.content), on: thread.anchor.quote, thread: saidIn(thread), me: me.name, words: body.data.words, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ reply: run.data, revision: doc.revision }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't draft a reply to a comment", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
