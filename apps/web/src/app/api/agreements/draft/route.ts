import { agreementsFixtureModel, planAgreement } from "@spector/brain";
import type { AgreementPlanning } from "@spector/core/agreements";
import { WRITE_REQUEST_MAX } from "@spector/core/docs";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { plannedFor, templatesToPlanFrom } from "@/server/agreements/plan";
import { AI_DECLINED_COPY, clientInDraftWhoDeclinedAi } from "@/server/ai/consent";
import { AI_UNAVAILABLE_COPY, runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";

/** Several long templates take a while to read. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: { planning: AgreementPlanning } | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z
  .object({
    /** What they need, in their words. */
    request: z.string().trim().min(1).max(WRITE_REQUEST_MAX),
    client_id: z.uuid(),
    matter_id: z.uuid().nullable().default(null),
    /** The template they chose, or null for none; left out, Spector looks for the closest. */
    template_id: z.uuid().nullable().optional(),
  })
  .strict();

const NOT_FOUND = "This isn't available.";
const NO_CLIENT = "That client or matter isn't available. Pick another.";
const VIEW = "Only someone who can work with this client can start an agreement for them.";
const NO_TEMPLATE = "Spector can't read that template. You can still start from it, or pick another.";
const FAILED = "Spector couldn't plan this. Try again.";
/** Someone the request names, who isn't the client it's for. */
const names = (client: string) => `Your words name ${client}, who declined AI use, so Spector can't read them. Take the name out, or start from a template.`;

/**
 * What a new agreement is to be made of: { request, client_id, matter_id, template_id } in, { planning } out
 * (packages/brain/src/features/agreements/plan.ts). The closest of the firm's templates, and what was asked for that it
 * lacks, in the lawyer's own words. It makes nothing: the lawyer picks the template, and `create_agreement` makes the draft
 * from it as from one picked by hand.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "agreements-draft")) return answer({ error: NOT_FOUND }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That couldn't be read. Try a shorter request." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: AI_UNAVAILABLE_COPY }, 503);
    const { request: asked, client_id, matter_id, template_id: use } = body.data;
    const whose = await plannedFor(client_id, matter_id);
    if (!whose) return answer({ error: NO_CLIENT }, 404);
    if (whose === "view") return answer({ error: VIEW }, 403);
    // Before anything is given to a model: the words may name another client, who said no.
    const declined = await clientInDraftWhoDeclinedAi(db, member, asked);
    if (declined) return answer({ error: declined === whose.client ? AI_DECLINED_COPY : names(declined) }, 403);
    const templates = use === null ? [] : await templatesToPlanFrom(db, member.firmId, use ?? null);
    if (use && !templates.length) return answer({ error: NO_TEMPLATE }, 404);
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "agreements-draft",
      member,
      clientIds: [client_id],
      // Looked at above, before anything else is read.
      typed: null,
      matterId: matter_id,
      signal: request.signal,
      recorded: agreementsFixtureModel,
      call: (model, context) => planAgreement({ request: asked, templates, use, client: whose.client, known: whose.known, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ planning: run.data }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't plan an agreement", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
