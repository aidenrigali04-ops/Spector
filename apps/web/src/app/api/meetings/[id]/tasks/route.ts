import { findMeetingTasks, meetingGiven, meetingsFixtureModel } from "@spector/brain";
import type { MeetingTasks, ProposedTask } from "@spector/core/meetings";
import { daySaid, named } from "@spector/core/messages";
import { z } from "zod";
import { runAiFeature } from "@/server/ai/run";
import { firmMembers } from "@/server/crm/members";
import { answer, meetingRoute } from "@/server/meetings/for-spector";

/** As long as a chat answer may take: long notes are read at once. */
export const maxDuration = 300;

/**
 * What a meeting's shared notes leave to be done: {} in, tasks to offer out (packages/brain/src/features/meetings/tasks.ts).
 * Who has it is the one person by that name, when they're the firm's, and its day is counted from the meeting's. Nothing is made: a
 * task is, when the person saves it.
 */
export const POST = meetingRoute("meetings-tasks", z.object({}).strict(), async ({ member, meeting, signal }) => {
  const { client, matterId } = meeting;
  const given = { title: meeting.title, details: meeting.details, reader: meeting.reader, notes: meeting.notes };
  const it = meetingGiven(given);
  if ("stop" in it) return answer<MeetingTasks>({ status: it.stop.status === "too_long" ? "too_long" : "empty" });
  const run = await runAiFeature({
    feature: "meetings-tasks",
    member,
    clientIds: client ? [client.id] : [],
    typed: null,
    matterId,
    signal,
    recorded: meetingsFixtureModel,
    call: (model, context) => findMeetingTasks({ ...given, context, signal }, model),
  });
  if (!run.ok) return answer({ error: run.message }, run.status);
  if (run.data.status !== "found") return answer<MeetingTasks>(run.data);
  const people = [...(await firmMembers()).map((m) => ({ id: m.id, name: m.name })), ...meeting.guests.map((name) => ({ id: null, name }))];
  const items = run.data.items.map(({ when, ...item }): ProposedTask => {
    // Someone at the firm, and only when nobody else there or at the meeting has that name. A client's promise is nobody's here.
    const [who, another] = item.who && item.whose === "firm" ? named(item.who, people, (p) => p.name) : [];
    return {
      ...item,
      owner: who?.id && !another ? { id: who.id, name: who.name } : null,
      due: when ? { words: when, day: daySaid(when, meeting.startsAt, meeting.timeZone) } : null,
    };
  });
  return answer<MeetingTasks>({ ...run.data, items });
});
