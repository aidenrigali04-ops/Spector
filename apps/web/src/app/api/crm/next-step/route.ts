import { clientsFixtureModel, suggestNextStep } from "@spector/brain";
import type { NextStepAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { stalledMatter } from "@/server/crm/follow-up";
import { PRIVATE } from "@/server/crm/route-guard";
import { viewOnly } from "@/server/crm/view-only";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take: a full file is read at once. */
export const maxDuration = 300;

const Ask = z.object({ id: z.uuid() }).strict();

/** What a long file is read for: they name nobody, and what holds a matter up holds one of them. */
const WORDS = "waiting missing overdue due open task promise deadline hearing call review draft sign signed send sent received unpaid";

const FAILED = "Spector couldn't suggest a next step. Try again.";
const ABSENT = "That matter can't be found.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * The next step on a matter that has stalled (M1, Slice 6): { id } in, { step, notRead } out
 * (packages/brain/src/features/clients/next-step.ts). A suggestion for the person who asked, who makes a task of it or
 * doesn't. Nothing is written here.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-next-step")) return answer({ error: ABSENT }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read." }, 400);
  const { id } = ask.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const matter = await stalledMatter(db, member, id);
    if (!matter) return answer({ error: ABSENT }, 404);
    if (await viewOnly("matter", id)) return answer({ error: "You can view this matter, not add a task to it." }, 403);
    if ((await clientsWhoDeclinedAi(db, member.firmId, [matter.clientId])).size) return answer({ error: AI_DECLINED_COPY }, 403);
    // It moved since the page was read.
    if (!matter.stalled) return answer({ error: "This matter isn't stalled any more. Reload the page to see where it is." }, 404);
    const records = await firmRecords(db, member, { scopes: [{ matterId: id }], words: WORDS });
    // Stopped while the records were read: that takes none of their questions for the day.
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    const run = await runAiFeature({
      feature: "clients-next-step",
      member,
      clientIds: [...new Set([matter.clientId, ...records.clientIds])],
      typed: null,
      matterId: id,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) => suggestNextStep({ about: matter.about, reader: member.name, standing: matter.standing, records, context, signal: request.signal }, model),
    });
    return run.ok ? answer<NextStepAnswer>({ step: run.data, notRead: records.notRead }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A next step couldn't be suggested", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
