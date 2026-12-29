import { agreementsFixtureModel, improveAgreement } from "@spector/brain";
import { allPieces, clauseLines, partyNames, sectionsMissing, type DraftGaps } from "@spector/core/agreements";
import type { SpectorDb } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { getTemplateOn } from "@/server/agreements/library";
import type { AgreementDetail } from "@/server/agreements/queries";
import { draftToRead, partiesOnFile, type DraftRead } from "@/server/agreements/reading";
import { textsNamingWhoDeclinedAi } from "@/server/ai/consent";
import { AI_UNAVAILABLE_COPY, runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer } from "@/server/sql";

/** A long agreement takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { found: DraftGaps; reads: DraftRead["reads"] } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const NOT_FOUND = "This agreement isn't available.";
const FAILED = "Spector couldn't check this. Try again.";
const HELD = { sent: "This agreement has been sent, so its text can't change.", view: "Only someone who can edit this agreement can improve it." };

/**
 * The template it was made from, and which of its sections this has nothing like. Null when there's none they can read.
 * `skipped`: the titles of those the model isn't given, so they aren't compared: one that names a client who declined AI
 * use, and every one when that can't be looked up. The person is told which, and never why.
 */
async function comparedWith({ template_id, content, variables, recipients }: AgreementDetail, db: SpectorDb, firmId: string) {
  const template = template_id ? await asViewer((q, viewer) => getTemplateOn(q, viewer, template_id)) : null;
  if (!template) return null;
  const roles = partyNames(recipients);
  const all = sectionsMissing(content, variables, template.content).map((section) => ({ ...section, lines: clauseLines(section.content, variables, roles) }));
  const saysOf = ({ title, lines }: (typeof all)[number]) => [title, ...lines.map((l) => l.text)].join("\n");
  const naming = await textsNamingWhoDeclinedAi(db, firmId, all.map(saysOf), "asClient").catch((err: unknown) => {
    console.error("[spector] Couldn't look up which of a template's sections may be compared", (err as Error)?.name);
    return new Set(all.map(saysOf));
  });
  return { name: template.name, missing: all.filter((s) => !naming.has(saysOf(s))), skipped: all.filter((s) => naming.has(saysOf(s))).map((s) => s.title) };
}

/**
 * Finds what to put right in a draft agreement: { found, reads } out (packages/brain/src/features/agreements/improve.ts). It
 * reads the last save, which the editor makes first, and its template, as the person asking: no record of the firm's,
 * since the client reads what it says. It changes nothing: a change is their own edit of the draft, made when they press
 * it and saved as any other (saveAgreementBody). Only for a draft they may edit.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/agreements/[id]/improve">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "agreements-improve")) return answer({ error: NOT_FOUND }, 404);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: AI_UNAVAILABLE_COPY }, 503);
    const read = await draftToRead((await ctx.params).id);
    if (!read) return answer({ error: NOT_FOUND }, 404);
    if ("bar" in read) return answer({ error: HELD[read.bar] }, read.bar === "sent" ? 409 : 403);
    const { agreement, content, passages, reads } = read;
    // Nothing to read uses none of the day's questions.
    if (!passages.length) return answer({ found: { status: "empty" }, reads });
    const template = await comparedWith(agreement, db, member.firmId);
    const run = await runAiFeature({
      feature: "agreements-improve",
      member,
      clientIds: [agreement.client_id],
      typed: null,
      matterId: agreement.matter_id,
      signal: request.signal,
      recorded: agreementsFixtureModel,
      call: (model, context) =>
        improveAgreement(
          { title: agreement.title, doc: agreement.content, values: agreement.variables, passages, pieces: allPieces(content), names: partiesOnFile(agreement), template, context, signal: request.signal },
          model,
        ),
    });
    const skipped = template?.skipped ?? [];
    return run.ok ? answer({ found: run.data.status === "checked" && skipped.length ? { ...run.data, skipped } : run.data, reads }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't check an agreement for loose ends", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
