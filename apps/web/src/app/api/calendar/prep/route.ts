import { calendarFixtureModel, preparable, prepareForEvent } from "@spector/brain";
import { LAST_CONTACT_WORDS, type PrepAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { AI_DECLINED_COPY, clientMeantWhoDeclinedAi, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { prepEvent, prepKinds, prepWords } from "@/server/calendar/prep";
import { briefPage, lastContact } from "@/server/crm/brief";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take: a full file is read at once. */
export const maxDuration = 300;

/** `at`: which one of a series, by its key. */
const Ask = z.object({ id: z.uuid(), at: z.string().max(24).nullable() }).strict();

const FAILED = "Spector couldn't write the prep brief. Try again.";
const ABSENT = "That event can't be found.";
const UNFILED = "This event isn't on a client or a matter, so there are no records to prepare from. Add one and try again.";
const GONE = "This event's client or matter isn't there any more, so there are no records to prepare from.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * The prep brief of a hearing, a deposition or a meeting (Calendar's AI, part 4): { id, at } in, { prep, lastContact,
 * notRead } out (packages/brain/src/features/calendar/prep.ts). Made when someone asks for it on the event's card, from
 * the event and the firm's records of its matter as that person may read them. Nothing is written, and it's kept nowhere.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "calendar-prep")) return answer({ error: ABSENT }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const event = await prepEvent(ask.data.id, ask.data.at);
    if (!event) return answer({ error: ABSENT }, 404);
    const page = event.of && (await briefPage(db, member, event.of));
    if (!event.of) return answer({ error: UNFILED }, 422);
    if (!page) return answer({ error: GONE }, 422);
    if ((await clientsWhoDeclinedAi(db, member.firmId, [page.clientId])).size) return answer({ error: AI_DECLINED_COPY }, 403);
    // Its title and notes are typed freely, and may be about somebody else's client too, by the name people say.
    const declined = await clientMeantWhoDeclinedAi(db, member, event.says);
    if (declined) return answer({ error: `This event names ${declined}, a client who declined AI use, so Spector didn't read it.` }, 403);
    const { of } = event;
    const [read, { contact, last }] = await Promise.all([
      firmRecords(db, member, { scopes: [of.object === "client" ? { clientId: of.id } : { matterId: of.id }], words: prepWords(event), kinds: prepKinds(event.kind), only: true }),
      lastContact(db, member, of, page),
    ]);
    // The event is given on its own, first and whole.
    const records = { ...read, records: read.records.filter((r) => !(r.kind === "event" && [ask.data.id, event.id].some((id) => r.href.startsWith(`/calendar/event/${id}`)))) };
    const about = { lastContact: contact && last ? { day: contact.day, how: LAST_CONTACT_WORDS[last.kind], href: contact.record.href } : null, notRead: records.notRead };
    // Stopped while the records were read, or with nothing to say: that takes none of their questions for the day.
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    if (!preparable({ records })) return answer<PrepAnswer>({ ...about, prep: { status: "nothing" } });
    const run = await runAiFeature({
      feature: "calendar-prep",
      member,
      clientIds: [...new Set([page.clientId, ...records.clientIds])],
      // Nothing is typed for it. What the event says was looked at above.
      typed: null,
      matterId: of.object === "matter" ? of.id : null,
      signal: request.signal,
      recorded: calendarFixtureModel,
      call: (model, context) => prepareForEvent({ kind: event.kind, event: event.record, reader: member.name, records, contact, context, signal: request.signal }, model),
    });
    return run.ok ? answer<PrepAnswer>({ ...about, prep: run.data }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A prep brief couldn't be written", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
