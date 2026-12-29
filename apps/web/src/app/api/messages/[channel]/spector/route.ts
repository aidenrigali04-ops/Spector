import { askConversation, conversationGiven, messagesFixtureModel, summarizeThread } from "@spector/brain";
import { ASK_MAX, EARLIER_ANSWER_MAX, EARLIER_ASKED, type SpectorAnswer } from "@spector/core/messages";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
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
      earlier: z
        .array(z.object({ question: z.string().max(ASK_MAX), answer: z.string().max(EARLIER_ANSWER_MAX) }).strict())
        .max(EARLIER_ASKED)
        .default([]),
    })
    .strict(),
]);

const FAILED = "Spector couldn't read the conversation. Try again.";

/**
 * Ask Spector in a conversation, or for a thread's summary: { kind, thread, question, earlier } in, { reading, read,
 * share } out (packages/brain/src/features/messages/read.ts). The messages are read here, as the person asking. The
 * answer goes to them alone: nothing is posted, nobody is told, and nothing is marked read. A conversation that isn't
 * open to them is as absent as one that isn't there.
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
    const { clientId, matterId, named, from, asOf, ...given } = conversation;
    const read = { from, to: asOf };
    // Nothing said yet: that takes none of their questions for the day.
    const it = conversationGiven(given, ask.thread !== null);
    if ("stop" in it) return answer({ reading: it.stop, read, share: false });
    const run = await runAiFeature({
      feature: "messages-read",
      member,
      clientIds: clientId ? [clientId] : [],
      matterId,
      signal: request.signal,
      recorded: messagesFixtureModel,
      call: (model, context) => {
        const input = { ...given, context, signal: request.signal };
        return ask.kind === "summary" ? summarizeThread(input, model) : askConversation({ ...input, question: ask.question, earlier: ask.earlier }, model, ask.thread !== null);
      },
    });
    return run.ok ? answer({ reading: run.data, read, share: mayShare(run.data, named) }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't answer from a conversation", err);
    return answer({ error: FAILED }, 500);
  }
}
