import { conversationGiven, findTasks, messagesFixtureModel } from "@spector/brain";
import type { ActionItems } from "@spector/core/messages";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asActionItems, conversationFor } from "@/server/messages/for-spector";
import { CLOSED } from "@/server/messages/write";

/** As long as a chat answer may take: a long conversation is read at once. */
export const maxDuration = 300;

const answer = (body: ActionItems | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });

const Ask = z.object({ thread: z.uuid().nullable() }).strict();

const FAILED = "Spector couldn't read the conversation. Try again.";

/**
 * Action items: { thread } in, what's still to be done in the channel or in that thread out
 * (packages/brain/src/features/messages/tasks.ts). It's read here, as the person asking, and goes to them alone.
 * Nothing is made: a task is, when they press Make task and save it (task-actions.ts), and an event in Calendar's form.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/messages/[channel]/tasks">) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "messages-tasks")) return answer({ error: CLOSED }, 404);
  const body = Ask.safeParse(await request.json().catch(() => null));
  if (!body.success) return answer({ error: FAILED }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const { thread } = body.data;
    const conversation = await conversationFor((await ctx.params).channel, thread);
    if (!conversation) return answer({ error: CLOSED }, 404);
    const { clientId, matterId, named, leftOut, from, asOf, ...given } = conversation;
    const read = { from, to: asOf };
    // Nothing said yet: that takes none of their questions for the day.
    if ("stop" in conversationGiven(given, thread !== null)) return leftOut ? answer({ error: AI_DECLINED_COPY }, 403) : answer({ status: "empty", read, leftOut });
    const run = await runAiFeature({
      feature: "messages-tasks",
      member,
      clientIds: clientId ? [clientId] : [],
      typed: null,
      matterId,
      signal: request.signal,
      recorded: messagesFixtureModel,
      call: (model, context) => findTasks({ ...given, context, signal: request.signal }, model, thread !== null),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    return answer(run.data.status === "found" ? { ...run.data, ...(await asActionItems(run.data.items, named)), read, leftOut } : { ...run.data, read, leftOut });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't find action items", err);
    return answer({ error: FAILED }, 500);
  }
}
