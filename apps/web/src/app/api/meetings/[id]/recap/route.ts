import { draftRecap, meetingGiven, meetingsFixtureModel } from "@spector/brain";
import type { RecapDraft } from "@spector/core/meetings";
import { z } from "zod";
import { runAiFeature } from "@/server/ai/run";
import { answer, meetingRoute } from "@/server/meetings/for-spector";

/** As long as a chat answer may take: long notes are read at once. */
export const maxDuration = 300;

/**
 * A draft of the recap for the meeting's client: {} in, the text to edit out (packages/brain/src/features/meetings/recap.ts).
 * It's written from the shared notes alone: it isn't given the firm's own title for the meeting, or what it marked of who
 * came. Nothing is saved or sent: the person edits it in Share, and an attorney reads it first when they say.
 */
export const POST = meetingRoute("meetings-recap", z.object({}).strict(), async ({ member, meeting, signal }) => {
  const { client, matterId } = meeting;
  if (!client) return answer({ error: "File the meeting first: a recap is for the client it's filed with." }, 409);
  const given = { title: "Meeting", details: meeting.plainDetails, reader: meeting.reader, notes: meeting.notes };
  const it = meetingGiven(given);
  if ("stop" in it) return answer<RecapDraft>({ status: it.stop.status === "too_long" ? "too_long" : "empty" });
  const run = await runAiFeature({
    feature: "meetings-recap",
    member,
    clientIds: [client.id],
    typed: null,
    matterId,
    signal,
    recorded: meetingsFixtureModel,
    call: (model, context) => draftRecap({ ...given, to: client.name, context, signal }, model),
  });
  return run.ok ? answer<RecapDraft>(run.data) : answer({ error: run.message }, run.status);
});
