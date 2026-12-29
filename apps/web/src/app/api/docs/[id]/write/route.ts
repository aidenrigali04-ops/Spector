import { docGiven, docsFixtureModel, writeInDocument } from "@spector/brain";
import { passagesOf, WRITE_BLOCKS_MAX, WRITE_CHANGES_MAX, WRITE_DRAFT_MAX, WRITE_REQUEST_MAX, WRITTEN_KINDS, type DocWriting } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { Picks, recordsFor } from "@/server/docs/picks";
import { getDocument } from "@/server/docs/queries";

/** A few sections take a while, and are waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { writing: DocWriting; revision: number; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const words = z.string().trim().min(1).max(WRITE_REQUEST_MAX);
const Ask = z
  .object({
    /** What to write. */
    request: words,
    /** The text block the caret is in, by its place among them: the new text goes after it. */
    after: z.number().int().min(0).nullable(),
    picks: Picks,
    /** What was written before, and what to change in it. */
    redo: z
      .object({
        draft: z
          .array(z.object({ kind: z.enum(WRITTEN_KINDS), text: z.string().max(WRITE_DRAFT_MAX) }).strict())
          .min(1)
          .max(WRITE_BLOCKS_MAX)
          .refine((all) => all.reduce((n, b) => n + b.text.length, 0) <= WRITE_DRAFT_MAX),
        /** The changes made in it already, the latest last. */
        earlier: z.array(words).max(WRITE_CHANGES_MAX).default([]),
        change: words,
      })
      .strict()
      .optional(),
  })
  .strict();

const NOT_FOUND = "This document isn't available.";

/**
 * Help me write: { request, after, picks, redo } in, { writing, revision, notRead } out
 * (packages/brain/src/features/docs/write.ts). It's written from the document's last save, which the editor makes
 * first, and from the firm's records on its client and matter, on those the request names and on what was brought in,
 * all read here as the person asking (server/ai/records.ts). It changes nothing: the person reads it, and the editor
 * puts it in as their suggestion. Only for someone who may edit the document.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/write">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-write")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That couldn't be read. Try a shorter request." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    if (doc.role !== "editor") return answer({ error: "Only someone who can edit this document can write in it." }, 403);
    const ask = body.data;
    const passages = passagesOf(doc.content);
    // Too much to read: said without using one of their questions for the day. An empty one is where writing starts.
    const given = docGiven({ title: doc.title, passages });
    if (passages.length && "stop" in given) return answer({ writing: { status: "too_long" }, revision: doc.revision });
    const typed = [ask.request, ...(ask.redo?.earlier ?? []), ask.redo?.change].filter(Boolean).join("\n");
    const filed = await recordsFor(doc, member, { words: typed, picks: ask.picks });
    // Stopped while the records were read: it uses none of the day's questions.
    if (request.signal.aborted) return answer({ error: "Spector couldn't write this. Try again." }, 499);
    // The nearest passage at or above the caret's block: one with nothing in it has none of its own.
    const after = ask.after === null ? null : (passages.findLast((p) => p.index <= ask.after!)?.index ?? null);
    const run = await runAiFeature({
      feature: "docs-write",
      member,
      clientIds: [doc.client.id, ...(filed?.clientIds ?? [])],
      typed,
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) => writeInDocument({ title: doc.title, passages, request: ask.request, after, redo: ask.redo, records: filed, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ writing: run.data, revision: doc.revision, notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't write in a document", err);
    return answer({ error: "Spector couldn't write this. Try again." }, 500);
  }
}
