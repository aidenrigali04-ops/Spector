import { calendarFixtureModel, readCalendarCreate } from "@spector/brain";
import { EVENT_WORDS_MAX, type ReadInWords } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clientMeantWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { canOpenClient, eventFor, matterClient } from "@/server/calendar/in-words";
import { calendarPreferences } from "@/server/calendar/preferences";
import { firmMembers } from "@/server/crm/members";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";

export const maxDuration = 60;

const Minute = z.number().int().min(0).max(24 * 60);
const Ask = z
  .object({
    text: z.string().max(EVENT_WORDS_MAX),
    /** The matter the event is on already. */
    matterId: z.uuid().nullable(),
    /** The client it's for, when it has no matter. */
    clientId: z.uuid().nullable(),
    /** The kind the person chose, when it isn't the one a form starts with. */
    kind: z.enum(["deadline", "hearing", "deposition", "consultation"]).nullable(),
    /** Where it is on the grid now, which the words may move. */
    slot: z.discriminatedUnion("allDay", [
      z.object({ allDay: z.literal(false), day: z.iso.date(), start: Minute, end: Minute }).strict(),
      z.object({ allDay: z.literal(true), day: z.iso.date() }).strict(),
    ]),
  })
  .strict();

const FAILED = "Spector couldn't read that. Try again.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * An event typed in words, split into the parts of the form (Calendar's AI, part 1). The model is given the line and
 * nothing else; the day, the colleagues and the matter are found here, in what the person can open. Nothing is saved.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "calendar-create")) return answer({ error: "Not found." }, 404);
  const parsed = Ask.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer({ error: "That couldn't be read. It may be too long." }, 400);
  const { text, matterId, clientId, kind, slot } = parsed.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const its = matterId ? await matterClient(db, member, matterId) : clientId && (await canOpenClient(db, member, clientId)) ? clientId : null;
    if (matterId && !its) return answer({ error: "That matter can't be found." }, 404);
    if (clientId && !its) return answer({ error: "That client can't be found." }, 404);
    if (!text.trim()) return answer<ReadInWords>({ status: "none" });
    const declined = await clientMeantWhoDeclinedAi(db, member, text);
    if (declined) return answer({ error: `This looks like it's about ${declined}, a client who declined AI use, so Spector didn't read it.` }, 403);
    const run = await runAiFeature({
      feature: "calendar-create",
      member,
      clientIds: its ? [its] : [],
      // Looked at above, before anything else is read.
      typed: null,
      matterId,
      signal: request.signal,
      recorded: calendarFixtureModel,
      call: (model, context) => readCalendarCreate({ typed: text, context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (run.data.status !== "found") return answer<ReadInWords>(run.data);
    const [people, { timeZone }] = await Promise.all([firmMembers(), calendarPreferences()]);
    return answer<ReadInWords>({ status: "read", event: await eventFor(db, member, run.data, { people, matterId, clientId, chose: kind, slot, now: new Date(), timeZone }) });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] An event in words couldn't be read", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
