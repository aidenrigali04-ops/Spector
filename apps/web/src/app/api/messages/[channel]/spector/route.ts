import { askConversation, conversationGiven, messagesFixtureModel, summarizeThread } from "@spector/brain";
import { ASK_MAX, EARLIER_ANSWER_MAX, EARLIER_ASKED, namesDeclined, type SpectorAnswer } from "@spector/core/messages";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, earlierToAsk } from "@/server/ai/consent";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { conversationFor, mayShare } from "@/server/messages/for-spector";
import { CLOSED } from "@/server/messages/write";

/** As long as a chat answer may take: a long conversation is read at once. */
export const maxDuration = 300;

const answer = (body: SpectorAnswer | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("summary"), thread: z.uuid() }).strict(),
  z
    .object({
      kind: z.literal("question"),
      /** Asked in a thread, only the thread is read. */
      thread: z.uuid().nullable().default(null),
      question: z.string().trim().min(1).max(ASK_MAX),
      /** A record was picked in it with @: a chip hides its name from whoever may not open it, and these words don't. */
      namesRecord: z.boolean().default(false),
      /** The firm's records aren't read for it, nor what was answered from them before it, so that it can be shared. */
      onlyMessages: z.literal(true).optional(),
      earlier: z
        .array(z.object({ question: z.string().max(ASK_MAX), answer: z.string().max(EARLIER_ANSWER_MAX), kept: z.literal(true).optional() }).strict())
        .max(EARLIER_ASKED)
        .default([]),
    })
    .strict(),
]);

const FAILED = "Spector couldn't read the conversation. Try again.";

/**
 * Ask Spector in a conversation, or for a thread's summary: { kind, thread, question, earlier } in, { reading, read,
 * share, filed, notRead } out (packages/brain/src/features/messages/read.ts). The messages are read here, as the person asking.
 * A question is answered from the firm's records too, on the client or matter the channel is about and those it names
 * (server/ai/records.ts); `notRead` is what of them wasn't read. An answer that was given any isn't to share, so a
 * question can be asked of the messages alone. The answer goes to them alone: nothing is posted, nobody is told, and
 * nothing is marked read. A conversation that isn't open to them is as absent as one that isn't there.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/messages/[channel]/spector">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "messages-read")) return answer({ error: CLOSED }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: "That question couldn't be read. Try a shorter one." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const ask = body.data;
    const conversation = await conversationFor((await ctx.params).channel, ask.thread);
    if (!conversation) return answer({ error: CLOSED }, 404);
    const { clientId, matterId, named, leftOut, from, asOf, ...given } = conversation;
    const read = { from, to: asOf };
    // A thread's summary is what was said in it, and nothing else.
    const db = ask.kind === "question" ? await firmDbFromEnv(process.env) : null;
    const before = ask.kind === "question" ? ask.earlier.filter((e) => !(ask.onlyMessages && e.kept)) : [];
    const { earlier, notRead } = db ? await earlierToAsk(db, member, before) : { earlier: [], notRead: [] };
    const filed =
      db && ask.kind === "question" && !ask.onlyMessages
        ? await firmRecords(db, member, {
            scopes: matterId ? [{ matterId }] : clientId ? [{ clientId }] : [],
            words: ask.question,
            earlier: earlier.map((e) => e.question),
          })
        : undefined;
    // Stopped while the records were read: that takes none of their questions for the day, and nor does having nothing
    // to answer from.
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const about = { read, filed: Boolean(filed?.records.length), notRead: [...notRead, ...(filed?.notRead ?? []), ...[namesDeclined(leftOut)].filter((x) => x !== null)] };
    const it = conversationGiven(given, ask.thread !== null, about.filed);
    if ("stop" in it) return leftOut ? answer({ error: AI_DECLINED_COPY }, 403) : answer({ ...about, reading: it.stop, share: false });
    const run = await runAiFeature({
      feature: "messages-read",
      member,
      clientIds: [...new Set([...(clientId ? [clientId] : []), ...(filed?.clientIds ?? [])])],
      typed: ask.kind === "question" ? ask.question : null,
      matterId,
      signal: request.signal,
      recorded: messagesFixtureModel,
      call: (model, context) => {
        const input = { ...given, context, signal: request.signal };
        return ask.kind === "summary" ? summarizeThread(input, model) : askConversation({ ...input, question: ask.question, earlier, records: filed }, model, ask.thread !== null);
      },
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    const asked = ask.kind === "question" ? { ...ask, earlier } : { question: null };
    return answer({ ...about, reading: run.data, share: mayShare(run.data, named, { ...asked, records: filed?.records.length ?? 0 }) });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't answer from a conversation", err);
    return answer({ error: FAILED }, 500);
  }
}
