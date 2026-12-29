"use server";

import { DAY_KINDS, dayKey, isDay, type DayTime } from "@spector/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dayTimeOn } from "@/server/billing/day";
import { viewOnlyWords } from "@/server/crm/view-only";
import { tryAsViewer } from "@/server/sql";
import { getViewer } from "@/server/viewer";

/* Time from the person's own day (M5, Slice 6c): what they did on it, and recording what they gave hours to. */

const FAILED = "Something went wrong. Try again.";
const CLOSED = "You can't record time from this day.";
const Day = z.string().refine(isDay);
const Record = z
  .object({
    /** Who filled it in. */
    me: z.uuid(),
    day: Day,
    /** The person's time on each matter that day, as they were shown it. */
    logged: z.record(z.uuid(), z.number().int().min(0)),
    entries: z
      .array(z.object({ kind: z.enum(DAY_KINDS), id: z.uuid(), matterId: z.uuid(), minutes: z.number().int().min(1).max(1_440), words: z.string().trim().min(1).max(2_000) }).strict())
      .min(1)
      .max(100),
  })
  .strict();
export type DayRecord = z.infer<typeof Record>;
export type DayRead = { ok: true; time: DayTime } | { ok: false; message: string };
/** `time` is the day as it is now, when it isn't what they were shown. */
export type DayRecorded = { ok: true } | { ok: false; message: string; time?: DayTime };

export async function readDayTime(day: string): Promise<DayRead> {
  if (!Day.safeParse(day).success) return { ok: false, message: CLOSED };
  const { data, error } = await tryAsViewer((q, viewer) => dayTimeOn(q, viewer, day));
  if (error) console.error("[spector] Couldn't read a day for its time", error.code, error.message);
  return data ? { ok: true, time: data } : { ok: false, message: error ? "We couldn't read this day. Try again." : CLOSED };
}

/**
 * Records every entry, or none. Nothing is saved when the day isn't what the person was shown: something in it was
 * logged in another tab or from its meeting, moved to another matter, or had time added beside it. The look and the
 * save are one step for one person, matter and day, as they are for time on a meeting (`logTimeOnMeeting`), and what
 * both miss the database's own index refuses.
 */
export async function recordDayTime(raw: unknown): Promise<DayRecorded> {
  const parsed = Record.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Check the hours and what you did." };
  const { me, day, logged, entries } = parsed.data;
  if ((await getViewer()).id !== me) return { ok: false, message: "You're signed in as someone else now. Reload the page to record your time." };
  const { data, error } = await tryAsViewer(async (q, viewer): Promise<{ saved: true } | { saved: false; time: DayTime | null }> => {
    for (const matter of [...new Set(entries.map((e) => e.matterId))].sort()) {
      await q.query("select pg_advisory_xact_lock(hashtextextended('meeting-time:' || $1::text || ':' || $2::text || ':' || $3::text, 0))", [viewer.id, matter, day]);
    }
    const time = await dayTimeOn(q, viewer, day);
    const there = new Map(time?.things.map((t) => [dayKey(t), t]));
    const same = entries.every((e) => there.get(dayKey(e))?.matterId === e.matterId && time!.matters.find((m) => m.id === e.matterId)!.logged === logged[e.matterId]);
    if (!same || there.size === 0) return { saved: false, time };
    for (const e of entries) {
      await q.query("select public.time_entry_save(null, null, $1::jsonb)", [JSON.stringify({ matter_id: e.matterId, work_date: day, minutes: e.minutes, narrative: e.words, from_kind: e.kind, from_id: e.id })]);
    }
    return { saved: true };
  });
  if (!error && data.saved) {
    revalidatePath("/invoices/time");
    return { ok: true };
  }
  if (error && error.code !== "23505") {
    const views = viewOnlyWords(error);
    if (!views) console.error("[spector] Couldn't record a day's time", error.code, error.message);
    return { ok: false, message: views ?? FAILED };
  }
  const now = error ? await readDayTime(day) : null;
  const time = error ? (now?.ok ? now.time : null) : data.saved ? null : data.time;
  return time ? { ok: false, message: "Some of this was logged or changed since you opened it, so nothing was recorded. Check what's left.", time } : { ok: false, message: CLOSED };
}
