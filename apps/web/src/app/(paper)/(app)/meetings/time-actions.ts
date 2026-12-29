"use server";

import { BILLABLE_KINDS } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logTimeOnMeeting, timeOnMeeting, type MeetingTime } from "@/server/meetings/time";
import { viewOnlyWords } from "@/server/crm/view-only";
import { getViewer } from "@/server/viewer";

/* One's own time on a meeting, as an entry on Invoicing's Time page. */

const ID = z.uuid();
const GONE = "You can't log time on this meeting.";
const Log = z
  .object({
    from: z.uuid(),
    matter: z.uuid(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    logged: z.number().int().min(0),
    minutes: z.number().int().min(1).max(1_440),
    narrative: z.string().max(2_000),
    billable: z.enum(BILLABLE_KINDS),
  })
  .strict();

export async function meetingTime(id: string): Promise<{ ok: true; time: MeetingTime } | { ok: false; message: string }> {
  const time = ID.safeParse(id).success ? await timeOnMeeting(id) : null;
  return time ? { ok: true, time } : { ok: false, message: GONE };
}

/**
 * `from` is who filled it in; `matter`, `day` and `logged` are what the dialog showed them. When any of that has
 * changed (the meeting was moved, or a first try did go through) nothing is saved, and `time` says what's there now:
 * the same hour is never billed twice, or on another day, without the person seeing it.
 */
export async function logMeetingTime(id: string, raw: unknown): Promise<{ ok: true } | { ok: false; message: string; time?: MeetingTime }> {
  const log = Log.safeParse(raw);
  if (!log.success || !ID.safeParse(id).success) return { ok: false, message: "Check the hours and what you did." };
  const { from, matter, day, logged, ...entry } = log.data;
  if ((await getViewer()).id !== from) return { ok: false, message: "You're signed in as someone else now. Reload the page to log your time." };
  const { data, error } = await logTimeOnMeeting(id, { matter, day, logged }, entry);
  if (error) {
    const views = viewOnlyWords(error);
    if (!views) console.error("[spector] Could not log time on a meeting", error.code, error.message);
    return { ok: false, message: views ?? "Something went wrong. Try again." };
  }
  if (data.saved) {
    revalidatePath("/invoices/time");
    return { ok: true };
  }
  const { time } = data;
  if (!time) return { ok: false, message: GONE };
  const moved = time.matter.id !== matter || time.day !== day;
  if (time.closed) return { ok: false, message: "This meeting changed since you opened this.", time };
  return { ok: false, message: moved ? "This meeting was moved since you opened this. Check where its time goes now." : "Your time on this matter changed since you opened this. Check it before you log more.", time };
}
