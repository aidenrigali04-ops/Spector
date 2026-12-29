import { docsFixtureModel, proofread } from "@spector/brain";
import { bodyText, documentLanguage, proofPart, type DocProof } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { misspelledFor } from "@/server/docs/misspelled";
import { getDocument } from "@/server/docs/queries";

/** A long document takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { proof: DocProof; revision: number } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** The paragraph it goes on from: one part of a long document is read at a time. */
const Ask = z.object({ from: z.number().int().min(0).max(1_000_000).default(0) }).strict();

const NOT_FOUND = "This document isn't available.";
const FAILED = "Spector couldn't proofread this. Try again.";

/**
 * Proofreads a document: { from } in, { proof, revision } out (packages/brain/src/features/docs/proofread.ts). It reads
 * the last save, as the person asking: the editor saves first. It changes nothing: each fix goes in when the person
 * presses Fix. Only for someone who may edit the document.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/docs/[id]/proofread">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "docs-proofread")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { id } = await ctx.params;
    const doc = await getDocument(id);
    if (!doc || doc.removed) return answer({ error: NOT_FOUND }, 404);
    if (doc.role !== "editor") return answer({ error: "Only someone who can edit this document can proofread it." }, 403);
    const part = proofPart(doc.content, body.data.from);
    // Nothing to read uses none of the day's questions.
    if (!part.pieces.length) return answer({ proof: body.data.from ? { status: "checked", fixes: [], next: null, skipped: part.skipped } : { status: "empty" }, revision: doc.revision });
    // The dictionary is an English one: in a translated document a word spelled another way always waits to be looked at.
    const misspelled = documentLanguage(doc.content) ? undefined : await misspelledFor(member);
    const run = await runAiFeature({
      feature: "docs-proofread",
      member,
      clientIds: [doc.client.id],
      typed: null,
      matterId: doc.matter?.id ?? null,
      signal: request.signal,
      recorded: docsFixtureModel,
      call: (model, context) =>
        proofread({ title: doc.title, part, words: bodyText(doc.content), names: [doc.client.name, ...(doc.matter ? [doc.matter.title] : [])], misspelled, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ proof: run.data, revision: doc.revision }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't proofread a document", err);
    return answer({ error: FAILED }, 500);
  }
}
