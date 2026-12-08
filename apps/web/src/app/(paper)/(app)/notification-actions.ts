"use server";

import { z } from "zod";
import { asViewer } from "@/server/sql";

/*
 * Marking the rail's notices read or unread (Slice 7, Task 41). Row-level security lets a person change
 * only their own, and only `read_at`.
 */

export type NoticeMarked = { ok: boolean };

const Ids = z.array(z.uuid()).min(1).max(1_000);
const Through = z.object({ through: z.iso.datetime({ offset: true }) });

async function mark(sql: string, params: unknown[]): Promise<NoticeMarked> {
  try {
    await asViewer((q, viewer) => q.query(sql, [viewer.firm.id, ...params]));
    return { ok: true };
  } catch (err) {
    console.error("[spector] Could not mark notifications", err);
    return { ok: false };
  }
}

/** Reads a notice: every row it stands for. */
export async function markRead(ids: string[]): Promise<NoticeMarked> {
  const parsed = Ids.safeParse(ids);
  if (!parsed.success) return { ok: false };
  return mark("update public.notifications set read_at = now() where workspace_id = $1 and id = any($2::uuid[]) and read_at is null", [parsed.data]);
}

/** Puts a notice back among the unread. */
export async function markUnread(ids: string[]): Promise<NoticeMarked> {
  const parsed = Ids.safeParse(ids);
  if (!parsed.success) return { ok: false };
  return mark("update public.notifications set read_at = null where workspace_id = $1 and id = any($2::uuid[]) and read_at is not null", [parsed.data]);
}

/** Reads everything up to the newest notice the person was shown; one that arrived since stays unread. */
export async function markAllRead(input: { through: string }): Promise<NoticeMarked> {
  const parsed = Through.safeParse(input);
  if (!parsed.success) return { ok: false };
  return mark("update public.notifications set read_at = now() where workspace_id = $1 and read_at is null and created_at <= $2::timestamptz", [
    parsed.data.through,
  ]);
}
