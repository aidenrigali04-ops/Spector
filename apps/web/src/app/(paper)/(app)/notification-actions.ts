"use server";

import { z } from "zod";
import { keyOfCursor, markAllNotices, markNotice, NoticeKeySchema, type NoticeKey } from "@/server/notifications";
import { tryAsViewer } from "@/server/sql";

/*
 * Marking the rail's notices read or unread (Slice 7, Task 41). A notice is named by its group's key, so one
 * that stands for a bulk change of thousands of records is as small to mark as one. Row-level security lets a
 * person change only their own, and only `read_at`. A session that has run out goes to sign-in.
 */

export type NoticeMarked = { ok: boolean };

/** At most the notices of 33 pages: more than anyone opens before marking them all. */
const MarkAll = z.object({ shown: z.array(NoticeKeySchema).max(1_000), after: z.string().max(400).nullable() });

async function mark(run: Parameters<typeof tryAsViewer>[0]): Promise<NoticeMarked> {
  const { error } = await tryAsViewer(run);
  if (error) console.error("[spector] Could not mark notifications", error);
  return { ok: !error };
}

/** Reads a notice: every row it stands for. */
export async function markRead(key: NoticeKey): Promise<NoticeMarked> {
  const parsed = NoticeKeySchema.safeParse(key);
  if (!parsed.success) return { ok: false };
  return mark((q, viewer) => markNotice(q, viewer.firm.id, parsed.data, true));
}

/** Puts a notice back among the unread. */
export async function markUnread(key: NoticeKey): Promise<NoticeMarked> {
  const parsed = NoticeKeySchema.safeParse(key);
  if (!parsed.success) return { ok: false };
  return mark((q, viewer) => markNotice(q, viewer.firm.id, parsed.data, false));
}

/**
 * Reads the notices the person was shown and, when there were more, every one after them (`after`, the cursor
 * the panel was given for its next page). One that arrived since, newer than those, stays unread.
 */
export async function markAllRead(input: { shown: NoticeKey[]; after: string | null }): Promise<NoticeMarked> {
  const parsed = MarkAll.safeParse(input);
  if (!parsed.success) return { ok: false };
  const after = parsed.data.after === null ? null : keyOfCursor(parsed.data.after);
  if (parsed.data.after !== null && !after) return { ok: false };
  return mark((q, viewer) => markAllNotices(q, viewer.firm.id, parsed.data.shown, after));
}
