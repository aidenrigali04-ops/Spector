import { checkInvoiceTerms, invoicesFixtureModel, termsThatFit } from "@spector/brain";
import type { TermsAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { termsToCheckOn } from "@/server/billing/terms";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer } from "@/server/sql";

/** A long agreement takes a while, and is waited for whole. */
export const maxDuration = 300;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: TermsAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });
const NOT_FOUND = "This draft isn't available.";
const FAILED = "Spector couldn't check this draft. Try again.";

/**
 * A draft beside the signed agreement's written terms: nothing in, { check, read, left } out
 * (packages/brain/src/features/invoices/terms.ts). The draft and the agreement are read here, as the person asking,
 * from the last save: the review saves before it opens. It changes nothing.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/billing/invoices/[id]/terms">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "invoices-prebill")) return answer({ error: NOT_FOUND }, 404);
  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) return answer({ error: NOT_FOUND }, 404);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const found = await asViewer((q, viewer) => termsToCheckOn(q, viewer, id.data));
    if (!found) return answer({ error: NOT_FOUND }, 404);
    const { matterId, clientId, draft, agreements, more } = found;
    const { read, left } = termsThatFit(agreements);
    const sources = { read: read.map(named), left: [...left, ...more].map(named) };
    // Nothing to read, or too much: it uses none of the day's questions.
    if (!agreements.length) return answer({ check: { status: "empty" }, ...sources });
    if (!read.length) return answer({ check: { status: "too_long" }, ...sources });
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "invoices-prebill",
      member,
      clientIds: [clientId],
      typed: null,
      matterId,
      signal: request.signal,
      recorded: invoicesFixtureModel,
      call: (model, context) => checkInvoiceTerms({ agreements: read, draft, context, signal: request.signal }, model),
    });
    return run.ok ? answer({ check: run.data, ...sources }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't check a draft invoice against its agreement", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}

const named = ({ id, title }: { id: string; title: string }) => ({ id, title });
