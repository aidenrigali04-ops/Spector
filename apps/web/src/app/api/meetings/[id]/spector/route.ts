import { askMeeting, meetingGiven, meetingsFixtureModel, summarizeMeeting } from "@spector/brain";
import { MEETING_ASK_MAX, MEETING_EARLIER, MEETING_EARLIER_ANSWER_MAX, type MeetingAnswer } from "@spector/core/meetings";
import { z } from "zod";
import { firmDbFromEnv } from "@/lib/db";
import { earlierToAsk } from "@/server/ai/consent";
import { firmRecords } from "@/server/ai/records";
import { runAiFeature } from "@/server/ai/run";
import { answer, meetingRoute } from "@/server/meetings/for-spector";

/** As long as a chat answer may take: long notes are read at once. */
export const maxDuration = 300;

const Ask = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("summary") }).strict(),
  z
    .object({
      kind: z.literal("question"),
      question: z.string().trim().min(1).max(MEETING_ASK_MAX),
      earlier: z
        .array(z.object({ question: z.string().max(MEETING_ASK_MAX), answer: z.string().max(MEETING_EARLIER_ANSWER_MAX) }).strict())
        .max(MEETING_EARLIER)
        .default([]),
    })
    .strict(),
]);

/**
 * Asks about a meeting, or sums its notes up: { kind, … } in, { reading, keep, filed, notRead } out
 * (packages/brain/src/features/meetings/read.ts). Both are read from the shared notes. A question is answered from the
 * firm's records too, on the meeting's client or matter and those it names, and an answer that was given any is kept in
 * the person's private notes alone. Nothing is written here: the page adds it to a note when they say so.
 */
export const POST = meetingRoute("meetings-read", Ask, async ({ ask, member, meeting, signal }) => {
  const { client, matterId } = meeting;
  const db = ask.kind === "question" ? await firmDbFromEnv(process.env) : null;
  const { earlier, notRead } = db && ask.kind === "question" ? await earlierToAsk(db, member, ask.earlier) : { earlier: [], notRead: [] };
  const filed =
    db && ask.kind === "question"
      ? await firmRecords(db, member, {
          scopes: matterId ? [{ matterId }] : client ? [{ clientId: client.id }] : [],
          words: ask.question,
          earlier: earlier.map((e) => e.question),
          except: meeting.id,
        })
      : undefined;
  // Stopped while the records were read: that takes none of their questions for the day, and nor does having nothing
  // to answer from.
  if (signal.aborted) return answer({ error: "Stopped." }, 499);
  const given = { title: meeting.title, details: meeting.details, reader: meeting.reader, notes: meeting.notes };
  const read = Boolean(filed?.records.length);
  const about: Omit<MeetingAnswer, "reading"> = { keep: read || earlier.length ? "private" : "matter", filed: read, notRead: [...notRead, ...(filed?.notRead ?? [])] };
  const it = meetingGiven(given, about.filed);
  if ("stop" in it) return answer<MeetingAnswer>({ ...about, reading: it.stop });
  const run = await runAiFeature({
    feature: "meetings-read",
    member,
    clientIds: [...new Set([...(client ? [client.id] : []), ...(filed?.clientIds ?? [])])],
    typed: ask.kind === "question" ? ask.question : null,
    matterId,
    signal,
    recorded: meetingsFixtureModel,
    call: (model, context) => {
      const input = { ...given, context, signal };
      return ask.kind === "summary" ? summarizeMeeting(input, model) : askMeeting({ ...input, question: ask.question, earlier, records: filed }, model);
    },
  });
  return run.ok ? answer<MeetingAnswer>({ ...about, reading: run.data }) : answer({ error: run.message }, run.status);
});
