import "server-only";
import type { DateSource, EventKind } from "@spector/core";
import type { Queryable } from "@spector/db";
import { asViewer, row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import type { Named } from "./week";

/*
 * Amended scheduling orders (M2, Slice 7b), read for Calendar's pages: a matter's events and deadlines that an order
 * can move, and its orders, pending first, then its history. Writes go through public.prepare_schedule_change,
 * apply_schedule_change and reject_schedule_change, which check who may.
 */

/** An event or deadline on the matter that an order can move: one-off, live, and readable. */
export interface Movable {
  id: string;
  kind: EventKind;
  title: string;
  /** The day it's on, on the firm's clock (a deadline's due day). */
  day: string;
  /** Whether the person may change it, and so approve an order that moves it. */
  mayChange: boolean;
}

export interface OrderRow {
  adds: boolean;
  title: string;
  /** null for a new deadline. */
  oldDate: string | null;
  newDate: string;
  /** The event that moved, or the one a new row made once applied. */
  eventId: string | null;
  /** Pending only: the event changed (or went) since the order was prepared. */
  changed: boolean;
  /** Pending only: the person may change the event. A new row is anyone's. */
  mayChange: boolean;
  /** The document its date was read from, and the sentence there. Null when it was typed, or the document can't be read any more. */
  source: (DateSource & { name: string }) | null;
}

export interface ScheduleChange {
  id: string;
  orderTitle: string;
  orderDate: string;
  amends: string | null;
  kind: "supersedes" | "adds";
  state: "pending" | "applied" | "rejected";
  preparedBy: Named | null;
  preparedAt: string;
  decidedBy: Named | null;
  decidedAt: string | null;
  decidedNote: string | null;
  rows: OrderRow[];
  /** Pending, and the person may change every event in it. */
  mayApply: boolean;
  /** Pending, and the person prepared it or may apply it. */
  mayReject: boolean;
}

export interface MatterOrders {
  matter: { id: string; name: string };
  movable: Movable[];
  changes: ScheduleChange[];
}

const NAME = (alias: string) => `coalesce(nullif(${alias}.display_name, ''), ${alias}.email, 'Former member')`;

/** The matter's movable events from 30 days back, by day, and its orders; null when the matter can't be read. */
export async function matterOrdersOn(q: Queryable, viewer: Viewer, matterId: string): Promise<MatterOrders | null> {
  const matter = await row<{ id: string; name: string }>(
    q,
    "select id, name from public.matters where id = $1 and workspace_id = $2 and deleted_at is null",
    [matterId, viewer.firm.id],
  );
  if (!matter) return null;
  const [movable, changes, changeRows] = await Promise.all([
    rows<Movable>(
      q,
      `select e.id, e.kind::text as kind, e.title, to_char(private.deadline_due(e), 'YYYY-MM-DD') as day,
              private.may_change_event(e, $3::uuid) as "mayChange"
       from public.events e
       where e.matter_id = $1 and e.workspace_id = $2 and e.deleted_at is null and e.recurrence is null and e.series_id is null
         and private.deadline_due(e) >= (now() at time zone $4)::date - 30
       order by private.deadline_due(e), e.starts_at nulls first, e.title
       limit 500`,
      [matterId, viewer.firm.id, viewer.id, viewer.firm.timezone],
    ),
    rows<Omit<ScheduleChange, "rows" | "mayApply" | "mayReject"> & { preparedById: string | null }>(
      q,
      `select c.id, c.order_title as "orderTitle", to_char(c.order_date, 'YYYY-MM-DD') as "orderDate", c.amends, c.kind, c.state,
              c.prepared_by as "preparedById",
              case when c.prepared_by is null then null else json_build_object('id', c.prepared_by, 'name', ${NAME("pp")}) end as "preparedBy",
              to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "preparedAt",
              case when c.decided_by is null then null else json_build_object('id', c.decided_by, 'name', ${NAME("dp")}) end as "decidedBy",
              to_char(c.decided_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "decidedAt", c.decided_note as "decidedNote"
       from public.schedule_changes c
       left join public.profiles pp on pp.id = c.prepared_by
       left join public.profiles dp on dp.id = c.decided_by
       where c.matter_id = $1 and c.workspace_id = $2
       order by c.state = 'pending' desc, c.created_at desc
       limit 100`,
      [matterId, viewer.firm.id],
    ),
    rows<OrderRow & { changeId: string }>(
      q,
      `select r.change_id as "changeId", r.adds, r.title, to_char(r.old_date, 'YYYY-MM-DD') as "oldDate", to_char(r.new_date, 'YYYY-MM-DD') as "newDate",
              coalesce(r.event_id, r.new_event_id) as "eventId",
              (c.state = 'pending' and not r.adds and (e.id is null or e.deleted_at is not null or md5(e::text) is distinct from r.seen)) as changed,
              (r.adds or (e.id is not null and private.may_change_event(e, $3::uuid))) as "mayChange",
              case when f.id is null then null else json_build_object('file', f.id, 'name', f.name, 'page', s.page_no, 'sentence', s.sentence) end as source
       from public.schedule_change_rows r
       join public.schedule_changes c on c.id = r.change_id
       left join public.events e on e.id = r.event_id
       left join public.schedule_change_sources s on s.row_id = r.id
       left join public.evidence_files f on f.id = s.file_id
       where c.matter_id = $1 and c.workspace_id = $2
       order by r.change_id, r.position`,
      [matterId, viewer.firm.id, viewer.id],
    ),
  ]);
  const byChange = new Map<string, OrderRow[]>();
  for (const { changeId, ...r } of changeRows) byChange.set(changeId, [...(byChange.get(changeId) ?? []), r]);
  return {
    matter,
    movable,
    changes: changes.map(({ preparedById, ...c }) => {
      const listed = byChange.get(c.id) ?? [];
      const pending = c.state === "pending";
      const mayApply = pending && listed.every((r) => r.mayChange);
      return { ...c, rows: listed, mayApply, mayReject: pending && (preparedById === viewer.id || mayApply) };
    }),
  };
}

/** The signed-in person's view of a matter's orders. */
export function matterOrders(matterId: string): Promise<MatterOrders | null> {
  return asViewer((q, viewer) => matterOrdersOn(q, viewer, matterId));
}
