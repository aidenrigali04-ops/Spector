import { invoicesFixtureModel, narrativesThatFit, readNarratives } from "@spector/brain";
import type { NarrativesAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { narrativesOn } from "@/server/billing/narratives";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer } from "@/server/sql";

/** Forty lines take a while, and are waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: NarrativesAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });
const NOT_FOUND = "This draft isn't available.";
const FAILED = "Spector couldn't check these descriptions. Try again.";

/** Where to go on from: the last line that was read. */
const Body = z.object({ after: z.number().int().min(0).max(10_000).default(0) });

/**
 * Better words for a draft's time lines, and what's left to the person: { after } in, { status, findings, read, after,
 * left } out (packages/brain/src/features/invoices/narratives.ts). The lines are read here, as the person asking, from
 * the last save: the editor saves before it asks. It changes nothing.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/billing/invoices/[id]/descriptions">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "invoices-narratives")) return answer({ error: NOT_FOUND }, 404);
  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) return answer({ error: NOT_FOUND }, 404);
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const found = await asViewer((q) => narrativesOn(q, id.data, body.data.after));
    if (!found) return answer({ error: NOT_FOUND }, 404);
    const { read, left } = narrativesThatFit(found.lines);
    // Nothing to read: it uses none of the day's questions.
    if (!read.length) return answer({ status: "read", findings: [], read: 0, after: null, left: 0 });
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "invoices-narratives",
      member,
      clientIds: [found.clientId],
      typed: null,
      matterId: found.matterId,
      signal: request.signal,
      recorded: invoicesFixtureModel,
      call: (model, context) => readNarratives({ lines: read, context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    return answer({ status: run.data.status, findings: run.data.status === "read" ? run.data.findings : [], read: read.length, after: left ? read.at(-1)!.n : null, left });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't check a draft invoice's descriptions", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
