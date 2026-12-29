import { agreementsFixtureModel, writeInAgreement, type AgreementWriting } from "@spector/brain";
import { missingVariables, variableInfo } from "@spector/core/agreements";
import { WRITE_BLOCKS_MAX, WRITE_CHANGES_MAX, WRITE_DRAFT_MAX, WRITE_REQUEST_MAX, WRITTEN_KINDS, type DocJSON, type DocWriting } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clausesToOffer, clauseStartedFrom, type ClauseToOffer } from "@/server/agreements/clauses-to-offer";
import type { AgreementDetail } from "@/server/agreements/queries";
import { draftToRead } from "@/server/agreements/reading";
import { recordsToWriteFrom } from "@/server/agreements/records";
import { AI_UNAVAILABLE_COPY, runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { Picks } from "@/server/docs/picks";

/** A few sections take a while, and are waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { writing: DocWriting; notRead?: string[] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const words = z.string().trim().min(1).max(WRITE_REQUEST_MAX);
const Ask = z
  .object({
    /** What they want in the agreement. */
    request: words,
    /** The text block it goes after, by its place among them. */
    after: z.number().int().min(0).nullable(),
    picks: Picks,
    /** One written, and none of the library's: they've seen what that has. */
    fresh: z.boolean().default(false),
    /** What came back before, and what to change in it. */
    redo: z
      .object({
        draft: z
          .array(z.object({ kind: z.enum(WRITTEN_KINDS), text: z.string().max(WRITE_DRAFT_MAX) }).strict())
          .min(1)
          .max(WRITE_BLOCKS_MAX)
          .refine((all) => all.reduce((n, b) => n + b.text.length, 0) <= WRITE_DRAFT_MAX),
        earlier: z.array(words).max(WRITE_CHANGES_MAX).default([]),
        change: words,
        /** The clause of the library it was, or was written from. */
        clause: z.uuid().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const NOT_FOUND = "This agreement isn't available.";
const FAILED = "Spector couldn't write this. Try again.";
const HELD = { sent: "This agreement has been sent, so its text can't change.", view: "Only someone who can edit this agreement can write in it." };

/** What came back, as the card shows it. A clause of the library is the library's own content, never what the model says it is. */
function asWriting(got: AgreementWriting, offered: readonly ClauseToOffer[], agreement: AgreementDetail): DocWriting {
  if (got.status !== "clause") return got;
  const clause = offered.find((c) => c.id === got.clause.id);
  if (!clause) return { status: "unusable" };
  return {
    status: "written",
    blocks: [...clause.lines],
    from: [],
    records: [],
    needed: missingVariables(clause.content, agreement.variables).map((key) => variableInfo(key).label),
    unsure: got.lacks,
    kept: { id: clause.id, title: clause.title, starter: clause.by === "starter", content: clause.content as DocJSON },
  };
}

/**
 * A clause for one place in a draft agreement: { request, after, picks, fresh, redo } in, { writing, notRead } out
 * (packages/brain/src/features/agreements/write.ts). The library's own where it says what was asked, else written from
 * the agreement's last save, which the editor makes first, and from its client's own records, read here as the person
 * asking. It changes nothing: the person reads it, and using it is their own edit of the draft, saved as any other
 * (saveAgreementBody). Only for a draft they may edit.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/agreements/[id]/write">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "agreements-write")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That couldn't be read. Try a shorter request." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: AI_UNAVAILABLE_COPY }, 503);
    const read = await draftToRead((await ctx.params).id);
    if (!read) return answer({ error: NOT_FOUND }, 404);
    if ("bar" in read) return answer({ error: HELD[read.bar] }, read.bar === "sent" ? 409 : 403);
    const { agreement, passages, fees, stands } = read;
    const ask = body.data;
    const said = [ask.request, ...(ask.redo?.earlier ?? []), ask.redo?.change].filter(Boolean).join("\n");
    const [filed, offered, startedFrom] = await Promise.all([
      recordsToWriteFrom(agreement, member, { words: said, picks: ask.picks }),
      ask.fresh || ask.redo ? [] : clausesToOffer(db, member.firmId, agreement, ask.request),
      ask.redo?.clause ? clauseStartedFrom(db, member.firmId, agreement, ask.redo.clause) : undefined,
    ]);
    // Stopped while the records were read: it uses none of the day's questions.
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    // The nearest passage at or above the block: one with nothing in it has none of its own, and a fee table's lines aren't a place.
    const after = ask.after === null ? null : (passages.slice(0, fees).findLast((p) => p.index <= ask.after!)?.index ?? null);
    const run = await runAiFeature({
      feature: "agreements-write",
      member,
      clientIds: [agreement.client_id, ...(filed?.clientIds ?? [])],
      typed: said,
      matterId: agreement.matter_id,
      signal: request.signal,
      recorded: agreementsFixtureModel,
      call: (model, context) =>
        writeInAgreement({ title: agreement.title, passages, stands, client: agreement.client_name, clauses: offered, request: ask.request, after, redo: ask.redo, startedFrom, records: filed, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ writing: asWriting(run.data, offered, agreement), notRead: filed?.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't write in an agreement", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
