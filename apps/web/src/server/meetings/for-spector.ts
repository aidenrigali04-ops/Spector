import "server-only";
import { calendarDate, timeRange, zoneLabel, zonedParts } from "@spector/core";
import { noteBlocks, noteLines, PARTICIPANT_ROLE_LABEL, refusedAi, refusedCopy, type GivenNote } from "@spector/core/meetings";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { aiFeatureOn, type AiFeature } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember, type Member } from "@/lib/member";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";
import { meetingsThatRefusedAi } from "./ai-consent";
import { meetingDetail, type MeetingDetail } from "./queries";

/*
 * A meeting as Spector is given it (M7, AI from the typed notes): read as the person asking, with the notes shared on
 * it. No private note is in it, the asker's own included, as in the shared reader of the firm's records
 * (server/ai/records.ts), and nothing says there is one.
 */

export interface ForSpector {
  id: string;
  title: string;
  /** When it is, how it's held, what it's filed to and who is in it, for the firm's own reading. */
  details: string;
  /** The same without what the firm says of it: for what a client reads. */
  plainDetails: string;
  reader: string;
  /** Those shared with everyone who can open the meeting, the person's own first. */
  notes: GivenNote[];
  /** Those in it who aren't the firm's. */
  guests: string[];
  client: { id: string; name: string } | null;
  matterId: string | null;
  startsAt: string;
  timeZone: string;
}

function detailsOf(m: MeetingDetail, now: Date): { details: string; plainDetails: string } {
  const start = new Date(m.startsAt);
  const day = zonedParts(start, m.timeZone).date;
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: m.timeZone }).format(start);
  const when = `${weekday}, ${calendarDate(start, m.timeZone)}, ${timeRange(m.startsAt, m.endsAt, m.timeZone)} ${zoneLabel(day, m.timeZone)}${m.how ? `, ${m.how}` : ""}.`;
  const stands = m.state === "canceled" ? "It was canceled." : start > now ? "It hasn't started yet." : null;
  const filed = m.matter ? `Filed to the matter ${m.matter.name}${m.client ? `, for the client ${m.client.name}` : ""}.` : m.client ? `Filed to the client ${m.client.name}.` : "Not filed to a client or matter.";
  const people = (marks: boolean) => {
    const named = m.participants.map((p) => {
      const said = [p.role ? PARTICIPANT_ROLE_LABEL[p.role].toLowerCase() : null, marks && p.attendance !== "unknown" ? (p.attendance === "attended" ? "attended" : "did not attend") : null].filter(Boolean);
      return said.length ? `${p.name} (${said.join(", ")})` : p.name;
    });
    return named.length ? `People: ${named.join("; ")}.` : null;
  };
  const line = (...said: (string | null)[]) => said.filter(Boolean).join(" ");
  return { details: line(when, stands, `Run by ${m.organizer.name}.`, filed, people(true)), plainDetails: line(when, stands, people(false)) };
}

/** Null when there's no such meeting, or it isn't theirs to open. */
async function meetingFor(id: string, reader: Pick<Member, "userId" | "name">): Promise<{ meeting: ForSpector; refused: string[] } | null> {
  const m = await meetingDetail(id);
  if (!m) return null;
  const shared = m.notes.filter((n) => n.visibility === "matter");
  const notes = shared.map(
    (n): GivenNote => ({
      id: n.id,
      of: n.author.id === reader.userId ? "mine" : "team",
      by: n.author.name,
      lines: noteLines(noteBlocks(n)),
    }),
  );
  return {
    meeting: { id: m.id, title: m.title, ...detailsOf(m, new Date()), reader: reader.name, notes, guests: m.participants.filter((p) => !p.userId).map((p) => p.name), client: m.client, matterId: m.matter?.id ?? null, startsAt: m.startsAt, timeZone: m.timeZone },
    refused: refusedAi(m.participants).map((p) => p.name),
  };
}

export const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

const FAILED = "Spector couldn't read the meeting. Try again.";
const ABSENT = "That meeting can't be found.";

/**
 * A route that reads a meeting's notes for one person: `run` gets what was asked, who asks and the meeting as they may
 * read it, once they may. Someone's no to AI use at the meeting stops it before anything else is read, and it takes none
 * of the person's questions for the day. A meeting that isn't open to them is as absent as one that isn't there.
 */
export function meetingRoute<T>(feature: AiFeature, body: z.ZodType<T>, run: (it: { ask: T; member: Member; meeting: ForSpector; signal: AbortSignal }) => Promise<Response>) {
  return async (request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> => {
    if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
    if (!aiFeatureOn(process.env, feature)) return answer({ error: ABSENT }, 404);
    const ask = body.safeParse(await request.json().catch(() => null));
    if (!ask.success) return answer({ error: "That couldn't be read. Try a shorter question." }, 400);
    try {
      const member = await currentMember();
      if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
      const found = await meetingFor((await ctx.params).id, member);
      if (!found) return answer({ error: ABSENT }, 404);
      const db = await firmDbFromEnv(process.env);
      if (!db) return answer({ error: FAILED }, 503);
      if (found.refused.length || (await meetingsThatRefusedAi(db, member.firmId, [found.meeting.id])).size) return answer({ error: refusedCopy(found.refused) }, 403);
      return await run({ ask: ask.data, member, meeting: found.meeting, signal: request.signal });
    } catch (err) {
      unstable_rethrow(err);
      console.error(`[spector] ${feature} couldn't read a meeting`, err);
      return answer({ error: FAILED }, 500);
    }
  };
}
