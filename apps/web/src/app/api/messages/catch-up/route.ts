import { catchUp, messagesFixtureModel } from "@spector/brain";
import type { CatchUp } from "@spector/core/messages";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clientsWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { newForSpector } from "@/server/messages/for-spector";
import { CLOSED } from "@/server/messages/write";

/** As long as a chat answer may take: many conversations are read at once. */
export const maxDuration = 300;

const answer = (body: CatchUp | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** One channel from the message its New line is over, or null for every conversation with something new. */
const Ask = z.object({ at: z.object({ channel: z.uuid(), since: z.uuid() }).strict().nullable() }).strict();

const FAILED = "Spector couldn't read what's new. Try again.";

/**
 * Catch me up: { at } in, what's new in each conversation out (packages/brain/src/features/messages/catch-up.ts). It's
 * read here, as the person asking, and goes to them alone: nothing is posted, nobody is told, and nothing is marked read.
 * Direct messages aren't read, nor is what's about a client who declined AI use, and the answer says how many were left out.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "messages-catch-up")) return answer({ error: CLOSED }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { at } = body.data;
    const found = await newForSpector(at);
    if (!found) return answer({ error: CLOSED }, 404);
    const clientsOf = (places: typeof found.places) => [...new Set(places.flatMap((p) => p.clientId ?? []))];
    // Asked in a channel of theirs, the page says why nothing is read (runAiFeature). Across channels, the others still are.
    const db = at ? null : await firmDbFromEnv(process.env);
    const declined = db ? await clientsWhoDeclinedAi(db, member.firmId, clientsOf(found.places)) : new Set<string>();
    const places = found.places.filter((p) => !p.clientId || !declined.has(p.clientId));
    const leftOut = { direct: found.direct, declined: found.places.length - places.length, further: found.further, messages: found.leftOut };
    if (!places.length) return answer({ status: "nothing", leftOut });
    const run = await runAiFeature({
      feature: "messages-catch-up",
      member,
      clientIds: clientsOf(places),
      typed: null,
      matterId: at ? places[0]!.matterId : null,
      signal: request.signal,
      recorded: messagesFixtureModel,
      call: (model, context) => catchUp({ reader: found.reader, places, context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (!run.data) return answer({ status: "refused", leftOut });
    return answer({ status: "read", places: run.data.places, to: found.asOf, leftOut: { ...leftOut, further: leftOut.further || run.data.cut > 0 } });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't catch someone up", err);
    return answer({ error: FAILED }, 500);
  }
}
