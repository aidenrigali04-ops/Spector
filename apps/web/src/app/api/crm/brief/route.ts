import { briefable, briefClient, clientsFixtureModel } from "@spector/brain";
import { LAST_CONTACT_WORDS, type BriefAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { briefPage, lastContact } from "@/server/crm/brief";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take: a full file is read at once. */
export const maxDuration = 300;

const Ask = z.object({ object: z.enum(["client", "matter"]), id: z.uuid() }).strict();

/** What a long file is read for: they name nobody, and every record of what's to come or still open holds one of them. */
const WORDS = "event hearing deadline meeting task due open waiting received promise update sent signed offer paid owed";

const FAILED = "Spector couldn't write the brief. Try again.";
const ABSENT = "That client or matter can't be found.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * The Spector brief of a client or a matter (M1, Slice 6): { object, id } in, { brief, lastContact, notRead } out
 * (packages/brain/src/features/clients/brief.ts). Made when someone asks for it, never when a page opens, from the
 * firm's records as that person may read them. Nothing is written, and the brief is kept nowhere.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "clients-brief")) return answer({ error: ABSENT }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read." }, 400);
  const of = ask.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const page = await briefPage(db, member, of);
    if (!page) return answer({ error: ABSENT }, 404);
    if ((await clientsWhoDeclinedAi(db, member.firmId, [page.clientId])).size) return answer({ error: AI_DECLINED_COPY }, 403);
    const [records, { contact, last }] = await Promise.all([firmRecords(db, member, { scopes: [of.object === "client" ? { clientId: of.id } : { matterId: of.id }], words: WORDS }), lastContact(db, member, of, page)]);
    const about = { lastContact: contact && last ? { day: contact.day, how: LAST_CONTACT_WORDS[last.kind] } : null, notRead: records.notRead };
    // Stopped while the records were read, or with nothing to say: that takes none of their questions for the day.
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    if (!briefable({ records, contact })) return answer<BriefAnswer>({ ...about, brief: { status: "nothing" } });
    const run = await runAiFeature({
      feature: "clients-brief",
      member,
      clientIds: [...new Set([page.clientId, ...records.clientIds])],
      typed: null,
      matterId: of.object === "matter" ? of.id : null,
      signal: request.signal,
      recorded: clientsFixtureModel,
      call: (model, context) => briefClient({ about: page.about, reader: member.name, records, contact, context, signal: request.signal }, model),
    });
    return run.ok ? answer<BriefAnswer>({ ...about, brief: run.data }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A brief couldn't be written", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
