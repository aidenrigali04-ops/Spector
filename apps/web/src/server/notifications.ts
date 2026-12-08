import "server-only";
import { firmMembers } from "@/server/crm/members";
import { asViewer, rows } from "@/server/sql";

/*
 * The signed-in person's notices in this firm, as the rail's Notifications shows them (Slice 7, Task 41).
 * Row-level security keeps each to its recipient and to records they can still see. The rows one change
 * made (same kind, same person, same moment: a bulk change) read as one notice.
 */

export type NoticeKind = "mention" | "assigned" | "team" | "task" | "activity" | "stage";
export type NoticeObject = "client" | "person" | "matter";

export interface Notice {
  /** The rows it stands for: one, or each one a bulk change made. Marking it marks them all. */
  ids: string[];
  kind: NoticeKind;
  /** How many records it's about: more than one for a bulk change. */
  count: number;
  object: NoticeObject | null;
  recordId: string | null;
  /** The record's name now; null for a bulk change. */
  recordName: string | null;
  /** Who did it, by the name they have now. */
  actorName: string;
  /** The note, call or meeting, by its first line. */
  activity: { kind: "note" | "call" | "meeting"; excerpt: string } | null;
  task: { title: string } | null;
  /** The stage a followed matter moved to, as it was named then. */
  stage: string | null;
  /** When it happened, exactly: the cursor for older ones, and how far Mark all as read reaches. */
  at: string;
  read: boolean;
  href: string;
}

/** Notices a panel shows at once; older ones come a page at a time. */
export const NOTICE_PAGE = 30;
const EXCERPT = 140;

type Row = {
  ids: string[];
  kind: NoticeKind;
  object: NoticeObject | null;
  record_id: string | null;
  actor_id: string | null;
  at: string;
  count: number;
  read: boolean;
  detail: string | null;
  record_name: string | null;
  activity_kind: "note" | "call" | "meeting" | null;
  activity_title: string | null;
  body: string | null;
  task_title: string | null;
};

const RECORD_PATH: Record<NoticeObject, string> = { client: "/clients", person: "/clients/people", matter: "/matters" };

/** Where a notice goes: its record; My tasks for a task; the person's own list for a bulk change. */
function hrefOf(r: Row): string {
  if (r.kind === "task") return "/clients/tasks";
  if (r.count > 1) return r.object === "client" ? "/clients?view=mine" : r.object === "matter" ? "/matters?view=mine" : "/clients";
  return r.object && r.record_id ? `${RECORD_PATH[r.object]}/${r.record_id}` : "/clients";
}

/** A note's first line with words in it, or its title: what a notice quotes. */
function excerptOf(body: string | null, title: string | null): string {
  const line = (body ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? title?.trim() ?? "";
  return line.length > EXCERPT ? `${line.slice(0, EXCERPT - 1).trimEnd()}…` : line;
}

/**
 * A page of notices, newest first: all of them, or those with something unread. `before` is the last
 * one's `at`, for the page after.
 */
export async function inbox({ unread, before = null, limit = NOTICE_PAGE }: { unread: boolean; before?: string | null; limit?: number }): Promise<Notice[]> {
  const [found, members] = await Promise.all([
    asViewer((q, viewer) =>
      rows<Row>(
        q,
        `with g as (
           select n.kind, n.object, n.actor_id, n.created_at,
             array_agg(n.id order by n.id) as ids,
             count(*)::int as count,
             bool_and(n.read_at is not null) as read,
             (array_agg(n.record_id))[1] as record_id,
             (array_agg(n.activity_id))[1] as activity_id,
             (array_agg(n.task_id))[1] as task_id,
             (array_agg(n.detail))[1] as detail
           from public.notifications n
           where n.workspace_id = $1 and ($2::timestamptz is null or n.created_at < $2::timestamptz)
           group by n.kind, n.object, n.actor_id, n.created_at
           having not $3::boolean or bool_or(n.read_at is null)
           order by n.created_at desc, n.kind
           limit $4
         )
         select g.ids, g.kind, g.object, g.record_id, g.actor_id, to_jsonb(g.created_at) #>> '{}' as at, g.count, g.read, g.detail,
           case when g.count = 1 then coalesce(c.name, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), m.name) end as record_name,
           a.kind::text as activity_kind, a.title as activity_title, a.body, t.title as task_title
         from g
         left join public.clients c on g.object = 'client' and c.id = g.record_id
         left join public.people p on g.object = 'person' and p.id = g.record_id
         left join public.matters m on g.object = 'matter' and m.id = g.record_id
         left join public.activities a on a.id = g.activity_id
         left join public.tasks t on t.id = g.task_id
         order by g.created_at desc, g.kind`,
        [viewer.firm.id, before, unread, limit],
      ),
    ),
    firmMembers(),
  ]);
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  return found.map((r) => ({
    ids: r.ids,
    kind: r.kind,
    count: r.count,
    object: r.object,
    recordId: r.count === 1 ? r.record_id : null,
    recordName: r.record_name,
    actorName: (r.actor_id && nameOf.get(r.actor_id)) || "Former member",
    activity: r.activity_kind ? { kind: r.activity_kind, excerpt: excerptOf(r.body, r.activity_title) } : null,
    task: r.task_title ? { title: r.task_title } : null,
    stage: r.kind === "stage" ? r.detail : null,
    at: r.at,
    read: r.read,
    href: hrefOf(r),
  }));
}

/** How many notices have something unread, counted as the panel shows them (a bulk change is one). */
export async function unreadCount(): Promise<number> {
  return asViewer(async (q, viewer) => {
    const [found] = await rows<{ n: number }>(
      q,
      `select count(*)::int as n from (
         select 1 from public.notifications where workspace_id = $1 and read_at is null group by kind, object, actor_id, created_at
       ) g`,
      [viewer.firm.id],
    );
    return found?.n ?? 0;
  });
}

export interface NotificationPreferences {
  mentions: boolean;
  assignments: boolean;
  follows: boolean;
}

/** What the signed-in person hears about: everything until they turn something off. */
export async function notificationPreferences(): Promise<NotificationPreferences> {
  return asViewer(async (q, viewer) => {
    const [found] = await rows<NotificationPreferences>(
      q,
      "select mentions, assignments, follows from public.notification_preferences where workspace_id = $1 and user_id = auth.uid()",
      [viewer.firm.id],
    );
    return found ?? { mentions: true, assignments: true, follows: true };
  });
}
