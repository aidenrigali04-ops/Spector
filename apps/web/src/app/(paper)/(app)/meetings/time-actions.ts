"use server";

import { BILLABLE_KINDS } from "@spector/core";
import { z } from "zod";
import { saveTimeEntry } from "@/app/(paper)/(app)/invoices/time/actions";
import { timeOnMeeting, type MeetingTime } from "@/server/meetings/time";
import { getViewer } from "@/server/viewer";

/*
 * One's own time on a meeting. It becomes an entry on Invoicing's Time page, through Invoicing's own action, so its
 * rules on who records, on what and at which rate are the ones that count.
 */

const ID = z.uuid();
const GONE = "You can't log time on this meeting.";
const Log = z
  .object({ from: z.uuid(), matter: z.uuid(), seen: z.number().int().min(0), minutes: z.number().int().min(1).max(1440), narrative: z.string().max(2_000), billable: z.enum(BILLABLE_KINDS) })
  .strict();

export async function meetingTime(id: string): Promise<{ ok: true; time: MeetingTime } | { ok: false; message: string }> {
  const time = ID.safeParse(id).success ? await timeOnMeeting(id) : null;
  return time ? { ok: true, time } : { ok: false, message: GONE };
}

/**
 * `from` is who filled it in, `matter` where they were told it goes, and `seen` the time they were told they have there
 * that day. When that has changed, by a first try that did go through or from another tab, nothing is saved and `time`
 * says what's there now: the same hour is never billed twice without the person seeing it.
 */
export async function logMeetingTime(id: string, raw: unknown): Promise<{ ok: true } | { ok: false; message: string; time?: MeetingTime }> {
  const log = Log.safeParse(raw);
  if (!log.success) return { ok: false, message: "Check the hours and what you did." };
  const { from, matter, seen, ...entry } = log.data;
  if ((await getViewer()).id !== from) return { ok: false, message: "You're signed in as someone else now. Reload the page to log your time." };
  const now = await meetingTime(id);
  if (!now.ok) return now;
  const { time } = now;
  if (time.matter.id !== matter) return { ok: false, message: `This meeting was moved, and its time would go on ${time.matter.label} now. Close this and open it again.` };
  if (time.closed) return { ok: false, message: "This meeting takes no time now. Close this and open it again." };
  if (time.logged !== seen) return { ok: false, message: "Your time on this matter changed since you opened this. Check it before you log more.", time };
  const saved = await saveTimeEntry(null, null, { matterId: matter, workDate: time.day, ...entry });
  return saved.ok ? { ok: true } : { ok: false, message: saved.message };
}
