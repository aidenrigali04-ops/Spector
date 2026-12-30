import { invoicesFixtureModel, readNarratives } from "@spector/brain";
import { NARRATIVE_MAX, type NarrativesAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { runAiFeature } from "@/server/ai/run";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer, row } from "@/server/sql";

export const maxDuration = 120;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: NarrativesAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });
const NOT_FOUND = "This matter isn't available.";
const FAILED = "Spector couldn't check this. Try again.";

const Ask = z.object({ matterId: z.uuid(), words: z.string().trim().min(1).max(NARRATIVE_MAX) }).strict();

/**
 * One time entry's narrative, as the person has it in the form: { matterId, words } in, the same answer as for a draft's
 * lines out, of one line (packages/brain/src/features/invoices/narratives.ts). Nothing on file is read but whose matter
 * it is, and nothing is saved.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "invoices-narratives")) return answer({ error: NOT_FOUND }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: FAILED }, 400);
  const { matterId, words } = ask.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const matter = await asViewer((q) => row<{ clientId: string }>(q, `select m.client_id::text as "clientId" from public.matters m where m.id = $1`, [matterId]));
    if (!matter) return answer({ error: NOT_FOUND }, 404);
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "invoices-narratives",
      member,
      clientIds: [matter.clientId],
      typed: words,
      matterId,
      signal: request.signal,
      recorded: invoicesFixtureModel,
      call: (model, context) => readNarratives({ lines: [{ n: 1, words }], context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    return answer({ status: run.data.status, findings: run.data.status === "read" ? run.data.findings : [], read: 1, after: null, left: 0 });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't check a time entry's narrative", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
