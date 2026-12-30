import { calendarFixtureModel, prepareForWeek, weekPreparable } from "@spector/brain";
import { isCalendarDate, type MyWeekRead, type WeekPrepAnswer } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { eventAhead, ownWeek, WEEK_KINDS, weekToPrepare } from "@/server/calendar/my-week";
import { PRIVATE } from "@/server/crm/route-guard";
import { fromThisSite } from "@/server/docs/from-this-site";

/** As long as a chat answer may take. */
export const maxDuration = 300;

const Day = z.string().refine(isCalendarDate);
const Ask = z.object({ date: Day }).strict();

const UNREAD = "Your week couldn't be read. Try again.";
const FAILED = "Spector couldn't look through your week. Try again.";

const answer = <T extends object>(body: T | { error: string }, status = 200): Response => Response.json(body, { status, headers: PRIVATE });

/**
 * My week (Calendar's AI, part 6): what of the signed-in person's own week needs a look, worked out by code. `?date=` is
 * a day of it. No model is called, so it's there whether or not Spector can be asked what needs preparing.
 */
export async function GET(request: Request): Promise<Response> {
  const date = Day.safeParse(new URL(request.url).searchParams.get("date"));
  if (!date.success) return answer({ error: "That couldn't be read." }, 400);
  try {
    if (!(await currentMember())) return answer({ error: "Sign in to see your week." }, 401);
    const { week, ahead, timeZone } = await ownWeek(date.data);
    return answer<MyWeekRead>({ week, ahead: aiFeatureOn(process.env, "calendar-week") ? ahead.map((e) => eventAhead(e, timeZone)) : null });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Somebody's week couldn't be read", err instanceof Error ? err.name : "unknown");
    return answer({ error: UNREAD }, 500);
  }
}

/**
 * What needs preparing in it: { date } in, { prep, notRead } out (packages/brain/src/features/calendar/week.ts). Asked
 * for with a press, from the events ahead and the firm's records of their clients and matters as that person may read
 * them. Nothing is written, and it's kept nowhere.
 */
export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "calendar-week")) return answer({ error: "This isn't available." }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read." }, 400);
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const { events, notRead } = await weekToPrepare(db, member, await ownWeek(ask.data.date));
    // None is ahead by now, or none may be read, and why is said.
    if (!events.length) return answer<WeekPrepAnswer>({ prep: { status: notRead.length ? "unread" : "nothing" }, notRead });
    const read = await firmRecords(db, member, {
      scopes: events.map((e) => e.scope),
      words: events.map((e) => `${e.record.title} ${e.record.text}`).join(" "),
      kinds: WEEK_KINDS,
      only: true,
    });
    // Each event ahead is given on its own, first. One client's no may have come in as this was read.
    const records = { ...read, records: read.records.filter((r) => !(r.kind === "event" && events.some((e) => r.href.startsWith(`/calendar/event/${e.event.id}`)))) };
    const missed = [...new Set([...notRead, ...read.notRead])];
    if (request.signal.aborted) return answer({ error: "Stopped." }, 499);
    // With nothing to read, no model is asked, and none of the person's questions is used.
    if (!weekPreparable({ events, records })) return answer<WeekPrepAnswer>({ prep: { status: "nothing" }, notRead: missed });
    const matters = new Set(events.map((e) => e.record.filed.matterId));
    const run = await runAiFeature({
      feature: "calendar-week",
      member,
      clientIds: [...new Set([...events.map((e) => e.clientId), ...records.clientIds])],
      // Nothing is typed for it. What the events say was looked at as they were picked.
      typed: null,
      matterId: matters.size === 1 ? [...matters][0]! : null,
      signal: request.signal,
      recorded: calendarFixtureModel,
      call: (model, context) => prepareForWeek({ events, reader: member.name, records, context, signal: request.signal }, model),
    });
    return run.ok ? answer<WeekPrepAnswer>({ prep: run.data, notRead: missed }) : answer({ error: run.message }, run.status);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A week couldn't be looked through", err instanceof Error ? err.name : "unknown");
    return answer({ error: FAILED }, 500);
  }
}
