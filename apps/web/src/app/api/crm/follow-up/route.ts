import { clientsFixtureModel, draftFollowUp } from "@spector/brain";
import type { FollowUpAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { earlierUpdates, followUpPage, latestActivity } from "@/server/crm/follow-up";
import { PRIVATE } from "@/server/crm/route-guard";
import { viewOnly } from "@/server/crm/view-only";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take. */
export const maxDuration = 300;

const Ask = z.object({ object: z.enum(["client", "person"]), id: z.uuid() }).strict();

/** What a long file is read for: they name nobody, and what a client is told of next holds one of them. */
const WORDS = "sign signed send sent due owed paid deadline meeting";

const FAILED = "Spector couldn't draft the email. Try again.";
const ABSENT = "That client or person can't be found.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * A draft of the email that follows the latest call, meeting or note (M1, Slice 6): { object, id } in, { draft, from,
 * notRead } out (packages/brain/src/features/clients/follow-up.ts). It's for the person who asked, to change and send from
 * their own mail app. Nothing is sent and nothing is kept.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-follow-up")) return answer({ error: ABSENT }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read." }, 400);
  const of = ask.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const page = await followUpPage(db, member, of);
    if (!page) return answer({ error: ABSENT }, 404);
    if (await viewOnly("client", page.clientId)) return answer({ error: "You can view this client, not write to them for the firm." }, 403);
    if ((await clientsWhoDeclinedAi(db, member.firmId, [page.clientId])).size) return answer({ error: AI_DECLINED_COPY }, 403);
    const { latest, newerMarked } = await latestActivity(db, member, of, page);
    const kept = newerMarked ? ["Something newer is marked as an offer, medical or strategy, so Spector didn't write from it."] : [];
    if (!latest) return answer<FollowUpAnswer>({ draft: { status: "empty" }, from: null, notRead: kept });
    const [records, updates] = await Promise.all([
      // A client reads the email, so it's written from what they may see of their own file and nothing else of it.
      firmRecords(db, member, { clientReads: page.clientId, scopes: [latest.matterId ? { matterId: latest.matterId } : { clientId: page.clientId }], words: WORDS, kinds: ["matter", "agreement", "invoice"] }),
      earlierUpdates(db, member, page),
    ]);
    const about = { from: latest.said, notRead: [...kept, ...records.notRead] };
    // Stopped while the records were read: that takes none of their questions for the day.
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    const run = await runAiFeature({
      feature: "clients-follow-up",
      member,
      clientIds: [...new Set([page.clientId, ...records.clientIds])],
      typed: null,
      matterId: latest.matterId,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) =>
        draftFollowUp(
          { to: page.to, from: { name: member.name, firm: member.firmName }, latest: latest.given, records: { records: [...records.records, ...updates], today: records.today }, context, signal: request.signal },
          model,
        ),
    });
    return run.ok ? answer<FollowUpAnswer>({ ...about, draft: run.data }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A follow-up couldn't be drafted", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
