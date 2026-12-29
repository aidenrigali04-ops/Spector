import { answerFromFound, messagesFixtureModel } from "@spector/brain";
import { findsWords, parseSearch, type FoundAnswer } from "@spector/core/messages";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clientsWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { foundForSpector } from "@/server/messages/for-spector";
import { CLOSED } from "@/server/messages/write";

/** As long as a chat answer may take: many messages are read at once. */
export const maxDuration = 300;

const answer = (body: FoundAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** What's in the search box. */
const Ask = z.object({ text: z.string().max(500) }).strict();

const FAILED = "Spector couldn't answer from these messages. Try again.";

/**
 * Answer from these messages: { text } in, what the messages that search finds say about it out
 * (packages/brain/src/features/messages/search.ts). The search is run again here, as the person asking, so nothing is
 * read that their own page of results wouldn't show, and the answer goes to them alone. Direct messages aren't read, nor
 * is what's about a client who declined AI use, and the answer says how many were left out.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "messages-search")) return answer({ error: CLOSED }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  const typed = body.data.text.trim();
  if (!findsWords(parseSearch(typed))) return answer({ error: "Type what to look for first." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const found = await foundForSpector(typed);
    const clientsOf = (places: typeof found.places) => [...new Set(places.flatMap((p) => p.clientId ?? []))];
    const db = await firmDbFromEnv(process.env);
    const declined = db ? await clientsWhoDeclinedAi(db, member.firmId, clientsOf(found.places)) : new Set<string>();
    const places = found.places.filter((p) => !p.clientId || !declined.has(p.clientId));
    const count = (some: typeof places) => some.reduce((n, p) => n + p.messages.length, 0);
    const about = { to: found.asOf, of: found.of, leftOut: { direct: found.direct, declined: found.leftOut + count(found.places) - count(places) } };
    if (!places.length) return answer({ reading: { status: "empty" }, read: 0, ...about });
    const run = await runAiFeature({
      feature: "messages-search",
      member,
      clientIds: clientsOf(places),
      typed,
      matterId: null,
      signal: request.signal,
      recorded: messagesFixtureModel,
      call: (model, context) => answerFromFound({ reader: found.reader, typed, places, context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    return answer({ ...run.data, ...about });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't answer from a search", err);
    return answer({ error: FAILED }, 500);
  }
}
