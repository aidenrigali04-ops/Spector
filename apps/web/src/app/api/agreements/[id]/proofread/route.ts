import { agreementsFixtureModel, proofread } from "@spector/brain";
import { bodyText, proofPart, type DocProof } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import type { AgreementDetail } from "@/server/agreements/queries";
import { draftToRead } from "@/server/agreements/reading";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { misspelledFor } from "@/server/docs/misspelled";

/** A long agreement takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { proof: DocProof } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** The paragraph it goes on from: one part of a long agreement is read at a time. */
const Ask = z.object({ from: z.number().int().min(0).max(1_000_000).default(0) }).strict();

const NOT_FOUND = "This agreement isn't available.";
const FAILED = "Spector couldn't proofread this. Try again.";
const HELD = { sent: "This agreement has been sent, so its text can't change.", view: "Only someone who can edit this agreement can proofread it." };

/** A value longer than this is a sentence, not a name. */
const NAME_MAX = 80;
/** Who and what it's about, as the firm has them on file: no fix touches a word of one, wherever it's typed. */
const namesIn = ({ client_name, matter_title, recipients, variables }: AgreementDetail): string[] =>
  [client_name, matter_title, ...recipients.map((r) => r.name), ...Object.values(variables)].filter((name): name is string => Boolean(name) && name!.length <= NAME_MAX);

/**
 * Proofreads a draft agreement: { from } in, { proof } out, by the rules a document is proofread by
 * (packages/brain/src/features/docs/proofread.ts). It reads the last save, which the editor makes first, as the person
 * asking. It changes nothing: a fix is their own edit of the draft, made when they press Fix and saved as any other
 * (saveAgreementBody). Its values, its signers' fields and its fee table are never touched. Only for a draft they may edit.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/agreements/[id]/proofread">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "agreements-proofread")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const read = await draftToRead((await ctx.params).id);
    if (!read) return answer({ error: NOT_FOUND }, 404);
    if ("bar" in read) return answer({ error: HELD[read.bar] }, read.bar === "sent" ? 409 : 403);
    const { agreement, content, passages, fees } = read;
    const part = proofPart(content, body.data.from);
    if (passages.length > fees) part.skipped.push("fees");
    // Nothing to read uses none of the day's questions.
    if (!part.pieces.length) return answer({ proof: body.data.from ? { status: "checked", fixes: [], next: null, skipped: part.skipped } : { status: "empty" } });
    const misspelled = await misspelledFor(member);
    const run = await runAiFeature({
      feature: "agreements-proofread",
      member,
      clientIds: [agreement.client_id],
      matterId: agreement.matter_id,
      signal: request.signal,
      recorded: agreementsFixtureModel,
      call: (model, context) =>
        proofread({ title: agreement.title, part, words: bodyText(content), names: namesIn(agreement), misspelled, purpose: "agreements_proofread", context, signal: request.signal }, model),
    });
    return run.ok ? answer({ proof: run.data }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't proofread an agreement", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
