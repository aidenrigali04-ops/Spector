import {
  READ_CALENDAR_DAYS_DEFAULT,
  READ_CALENDAR_DAYS_MAX,
  READ_LIMIT_DEFAULT,
  READ_LIMIT_MAX,
  READ_PAGE_SPAN_MAX,
  READ_PAGE_TEXT_MAX,
  READER_NAMES,
  scopedStatus,
  type GapReason,
  type ReadGap,
  type ReadRow,
  type ReadScope,
  type ReaderName,
  type ReaderResult,
  type ScopedRead,
  type ReadSource,
} from "@spector/core";
import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { Actor } from "./errors";

/**
 * Scoped readers (F track, slice 1). Each reads one kind of record for one client or one matter, as the member,
 * under row-level security, and never writes. Ids are resolved here, through the scope: a caller names a client or
 * a matter and gets only what hangs from it.
 *
 * What crosses matters: a matter read gives that matter's rows and, from the client, only the note pinned to the
 * client (how the client likes to be reached), and only when that note is client-wide and unmarked. A client read
 * gives the client-wide rows (those on no matter). Offers, medical details, strategy, deadlines and every other
 * matter row stay on their matter.
 */

/** The scope once resolved: the client always, the matter when the read is of one. */
export interface ResolvedScope {
  kind: "client" | "matter";
  clientId: string;
  matterId: string | null;
}

export interface ReadPage {
  limit?: number;
  cursor?: string;
  /** Calendar only: the first day (YYYY-MM-DD, UTC midnight) and how many days. Defaults: now, two weeks. */
  from?: string;
  days?: number;
}

/** A cursor that is not one of ours. */
export class ReadCursorError extends Error {
  constructor() {
    super("That cursor can't be read.");
    this.name = "ReadCursorError";
  }
}

interface Key {
  k: string;
  id: string;
}
const KEY_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export function parseReadCursor(cursor: string | undefined): Key | null {
  if (cursor === undefined) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<Key>;
    if (typeof v.k === "string" && KEY_RE.test(v.k) && typeof v.id === "string" && isUuid(v.id)) return { k: v.k, id: v.id };
  } catch {
    // falls through
  }
  throw new ReadCursorError();
}
const cursorOf = (key: Key) => Buffer.from(JSON.stringify({ k: key.k, id: key.id }), "utf8").toString("base64url");
const limitOf = (p: ReadPage) => Math.min(Math.max(p.limit ?? READ_LIMIT_DEFAULT, 1), READ_LIMIT_MAX);
const stamp = (expr: string) => `to_char(${expr} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
/** A firm member's name, for a row that names one: a reader gives the person, not only their id. */
const nameOf = (expr: string) => `(select pf.display_name from public.profiles pf where pf.id = ${expr})`;
const cut = (text: string | null) =>
  text !== null && text.length > READ_PAGE_TEXT_MAX ? { text: text.slice(0, READ_PAGE_TEXT_MAX), truncated: true } : { text, truncated: false };

interface Paged<R> {
  rows: R[];
  nextCursor: string | null;
  /** Rows were left out that no cursor reaches. */
  truncated?: boolean;
}

/**
 * One keyset page. `sql` is a select ending in its where clause; `sort` is a timestamptz expression and `id` a
 * uuid one. The row's `k` (the sort key, to the microsecond) and `id` make the next cursor.
 */
async function page<R extends Key>(
  q: Queryable,
  o: { select: string; from: string; sort: string; id: string; dir: "asc" | "desc"; params: unknown[] },
  p: ReadPage,
): Promise<Paged<R>> {
  const limit = limitOf(p);
  const after = parseReadCursor(p.cursor);
  const params = [...o.params];
  let keyset = "";
  if (after) {
    params.push(after.k, after.id);
    keyset = ` and (${o.sort}, ${o.id}) ${o.dir === "asc" ? ">" : "<"} ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(limit + 1);
  const found = (
    await q.query<R>(
      `select ${o.select}, ${stamp(o.sort)} as k, (${o.id})::text as id ${o.from}${keyset}
       order by ${o.sort} ${o.dir}, ${o.id} ${o.dir} limit $${params.length}`,
      params,
    )
  ).rows;
  const rows = found.slice(0, limit);
  return { rows, nextCursor: found.length > limit ? cursorOf(rows[rows.length - 1]!) : null };
}

const ref = (kind: ReadSource["kind"], id: string, href: string | null): ReadSource => ({ kind, id, href });
/** `matter_id = M` for a matter read; `client_id = C and matter_id is null` for a client read. `$2` and `$3`. */
const linked = (alias: string, s: ResolvedScope) =>
  s.kind === "matter" ? `${alias}.matter_id = $2 and $3::uuid is not null` : `${alias}.client_id = $3 and ${alias}.matter_id is null and $2::uuid is null`;
const scopeParams = (m: Actor, s: ResolvedScope) => [m.firmId, s.matterId, s.clientId];

/** The client or matter a read is about, as the member sees it; null when missing, deleted, elsewhere or closed. */
export async function resolveReadScopeIn(q: Queryable, m: Actor, scope: ReadScope): Promise<ResolvedScope | null> {
  if ("matterId" in scope) {
    if (!isUuid(scope.matterId)) return null;
    const row = (
      await q.query<{ client: string }>(
        `select x.client_id::text as client from public.matters x join public.clients c on c.id = x.client_id
         where x.id = $1 and x.workspace_id = $2 and x.deleted_at is null and c.deleted_at is null`,
        [scope.matterId, m.firmId],
      )
    ).rows[0];
    return row ? { kind: "matter", clientId: row.client, matterId: scope.matterId } : null;
  }
  if (!isUuid(scope.clientId)) return null;
  const row = (
    await q.query<{ id: string }>(`select id::text as id from public.clients where id = $1 and workspace_id = $2 and deleted_at is null`, [
      scope.clientId,
      m.firmId,
    ])
  ).rows[0];
  return row ? { kind: "client", clientId: scope.clientId, matterId: null } : null;
}

type Reader = (q: Queryable, m: Actor, s: ResolvedScope, p: ReadPage) => Promise<Paged<ReadRow>>;

/** The client's own card: who they are, never how to reach them. */
const readClient: Reader = async (q, m, s) => {
  const rows = (
    await q.query<{ id: string; name: string; kind: string; status: string; practice_area: string | null; rev: string }>(
      `select c.id::text as id, c.name, c.kind::text as kind, c.status::text as status, c.practice_area, ${stamp("c.updated_at")} as rev
       from public.clients c where c.id = $1 and c.workspace_id = $2 and c.deleted_at is null`,
      [s.clientId, m.firmId],
    )
  ).rows;
  return {
    rows: rows.map((r) => ({
      source: ref("client", r.id, `/clients/${r.id}`),
      revision: r.rev,
      value: { name: r.name, kind: r.kind, status: r.status, practiceArea: r.practice_area },
    })),
    nextCursor: null,
  };
};

/** The matter read, or (for a client) the client's matters this member can open, by name only. */
const readMatter: Reader = async (q, m, s, p) => {
  const found = await page<Key & Record<string, string | null>>(
    q,
    {
      select: `x.name, x.number, x.status::text as status, x.practice_area, x.jurisdiction, x.access::text as access,
               x.lead_id::text as lead_id, ${nameOf("x.lead_id")} as lead_name, x.opened_on::text as opened_on, ${stamp("x.updated_at")} as rev`,
      from: `from public.matters x where x.workspace_id = $1 and x.deleted_at is null and x.client_id = $3
             and ($2::uuid is null or x.id = $2)`,
      sort: "x.created_at",
      id: "x.id",
      dir: "desc",
      params: scopeParams(m, s),
    },
    p,
  );
  return {
    nextCursor: found.nextCursor,
    rows: found.rows.map((r) => ({
      source: ref("matter", r.id, `/matters/${r.id}`),
      revision: r.rev!,
      value:
        s.kind === "matter"
          ? {
              name: r.name,
              number: r.number,
              status: r.status,
              practiceArea: r.practice_area,
              jurisdiction: r.jurisdiction,
              access: r.access,
              leadId: r.lead_id,
              leadName: r.lead_name,
              openedOn: r.opened_on,
              clientId: s.clientId,
            }
          : { name: r.name, number: r.number, status: r.status },
    })),
  };
};

interface ActivityRow extends Key {
  kind: string;
  title: string | null;
  body: string;
  occurred_at: string;
  matter_id: string | null;
  marked: string | null;
  outcome: string | null;
  rev: string;
}
const ACTIVITY_SELECT = `a.kind::text as kind, a.outcome, a.title, a.body, ${stamp("a.occurred_at")} as occurred_at, a.matter_id::text as matter_id,
  a.marked, ${stamp("a.updated_at")} as rev`;

function activityRow(r: ActivityRow, s: ResolvedScope, preference: boolean): ReadRow {
  const body = cut(r.body);
  return {
    source: ref(r.kind === "note" ? "note" : "activity", r.id, r.matter_id ? `/matters/${r.matter_id}` : `/clients/${s.clientId}`),
    revision: r.rev,
    value: {
      kind: r.kind,
      title: r.title,
      body: body.text,
      truncated: body.truncated,
      occurredAt: r.occurred_at,
      /** What came of a call: "connected", "no_answer". */
      outcome: r.outcome,
      matterId: r.matter_id,
      marked: r.marked,
      /** The note pinned to the client: how they like to be reached. The one thing a matter read takes from the client. */
      role: preference ? "communication_preference" : null,
      crossesMatters: preference && s.kind === "matter" && r.matter_id === null,
    },
  };
}

/** Notes, calls and meetings. A matter read adds the client's pinned, client-wide, unmarked note, first. */
const readActivity: Reader = async (q, m, s, p) => {
  const pinned = (
    await q.query<ActivityRow>(
      `select ${ACTIVITY_SELECT}, ${stamp("a.occurred_at")} as k, a.id::text as id
       from public.record_pins pin join public.activities a on a.id = pin.activity_id and a.workspace_id = pin.workspace_id
       where pin.object = 'client' and pin.record_id = $2 and pin.workspace_id = $1 and a.deleted_at is null and a.kind = 'note'
         and a.client_id = pin.record_id and a.matter_id is null and a.marked is null`,
      [m.firmId, s.clientId],
    )
  ).rows;
  const pinnedId = pinned[0]?.id ?? null;
  const found = await page<ActivityRow>(
    q,
    {
      select: ACTIVITY_SELECT,
      from: `from public.activities a where a.workspace_id = $1 and a.deleted_at is null and ${linked("a", s)}
             and ($4::uuid is null or a.id <> $4)`,
      sort: "a.occurred_at",
      id: "a.id",
      dir: "desc",
      params: [...scopeParams(m, s), pinnedId],
    },
    p,
  );
  const first = p.cursor === undefined ? pinned.map((r) => activityRow(r, s, true)) : [];
  return { rows: [...first, ...found.rows.map((r) => activityRow(r, s, false))], nextCursor: found.nextCursor };
};

const readTasks: Reader = async (q, m, s, p) => {
  const found = await page<Key & { title: string; notes: string | null; due_at: string | null; assignee: string; assignee_name: string | null; completed_at: string | null; revision: number }>(
    q,
    {
      select: `t.title, t.notes, ${stamp("t.due_at")} as due_at, t.assignee_id::text as assignee, ${nameOf("t.assignee_id")} as assignee_name, ${stamp("t.completed_at")} as completed_at, t.revision`,
      from: `from public.tasks t where t.workspace_id = $1 and t.deleted_at is null and ${linked("t", s)}`,
      sort: "t.created_at",
      id: "t.id",
      dir: "desc",
      params: scopeParams(m, s),
    },
    p,
  );
  return {
    nextCursor: found.nextCursor,
    rows: found.rows.map((r) => {
      const notes = cut(r.notes);
      return {
        source: ref("task", r.id, "/clients/tasks"),
        revision: String(r.revision),
        value: { title: r.title, notes: notes.text, truncated: notes.truncated, dueAt: r.due_at, assigneeId: r.assignee, assigneeName: r.assignee_name, completedAt: r.completed_at },
      };
    }),
  };
};

/** Busy blocks listed with one calendar read, at most. More than that and the section says `truncated`. */
const BUSY_MAX = 200;
/** One changed occurrence of a series that has since been deleted is gone with it, as the calendar has it. */
const LIVE_SERIES = `(e.series_id is null or exists (select 1 from public.events sp where sp.id = e.series_id and sp.deleted_at is null))`;
/** A series' occurrences that were cancelled or moved, as `busy_blocks` gives them. */
const SKIPS = `case when e.recurrence is null then '{}'::text[]
  else array(select so.occurrence::text from public.events so where so.series_id = e.id order by so.occurrence) end`;

/**
 * The scope's events in a window, soonest first, and (for a matter) when its team is otherwise busy. A busy block
 * says whose calendar and when, and nothing else: no title, guest, client or matter.
 */
const readCalendar: Reader = async (q, m, s, p) => {
  const days = Math.min(Math.max(p.days ?? READ_CALENDAR_DAYS_DEFAULT, 1), READ_CALENDAR_DAYS_MAX);
  const from = p.from ? `${p.from}T00:00:00Z` : null;
  const start = "coalesce(e.starts_at, e.start_date::timestamp at time zone e.time_zone)";
  const end = "coalesce(e.ends_at, e.end_date::timestamp at time zone e.time_zone)";
  const window = `(select coalesce($4::timestamptz, now()) as a, coalesce($4::timestamptz, now()) + make_interval(days => $5) as b) w`;
  const inWindow = `${start} < w.b
             and case when e.recurrence is null then ${end} > w.a
                      else e.repeats_until is null or (e.repeats_until + 1)::timestamp at time zone e.time_zone > w.a end`;
  const found = await page<
    Key & {
      kind: string;
      title: string;
      location: string | null;
      visibility: string;
      organizer: string;
      organizer_name: string | null;
      responsible: string | null;
      responsible_name: string | null;
      done_at: string | null;
      repeats_until: string | null;
      all_day: boolean;
      starts_at: string | null;
      ends_at: string | null;
      start_date: string | null;
      end_date: string | null;
      time_zone: string;
      recurrence: string | null;
      skips: string[];
      rev: string;
    }
  >(
    q,
    {
      select: `e.kind::text as kind, e.title, e.location, e.visibility, e.organizer_id::text as organizer, ${nameOf("e.organizer_id")} as organizer_name,
               e.responsible_id::text as responsible, ${nameOf("e.responsible_id")} as responsible_name, ${stamp("e.done_at")} as done_at,
               e.repeats_until::text as repeats_until, e.all_day,
               ${stamp("e.starts_at")} as starts_at, ${stamp("e.ends_at")} as ends_at, e.start_date::text as start_date,
               e.end_date::text as end_date, e.time_zone, e.recurrence, ${SKIPS} as skips, ${stamp("e.updated_at")} as rev`,
      from: `from public.events e cross join ${window} where e.workspace_id = $1 and e.deleted_at is null and ${linked("e", s)}
             and ${LIVE_SERIES} and ${inWindow}`,
      sort: start,
      id: "e.id",
      dir: "asc",
      params: [...scopeParams(m, s), from, days],
    },
    p,
  );
  const rows: ReadRow[] = found.rows.map((r) => ({
    source: ref("event", r.id, "/calendar"),
    revision: r.rev,
    value: {
      busyOnly: false,
      kind: r.kind,
      title: r.title,
      location: r.location,
      private: r.visibility === "private",
      organizerId: r.organizer,
      organizerName: r.organizer_name,
      /** A deadline's owner and when it was marked done; null for other events and for one still open. */
      responsibleId: r.responsible,
      responsibleName: r.responsible_name,
      doneAt: r.done_at,
      allDay: r.all_day,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      startDate: r.start_date,
      endDate: r.end_date,
      timeZone: r.time_zone,
      /**
       * The repeat rule, when it repeats: the times above are the first occurrence's. `skips` are the occurrences
       * cancelled or moved; a moved one that is still on comes as its own row.
       */
      recurrence: r.recurrence,
      skips: r.skips,
      repeatsUntil: r.repeats_until,
    },
  }));
  let truncated = false;
  if (s.kind === "matter" && p.cursor === undefined) {
    // Two halves, which never overlap: what the member cannot read (busy_blocks gives times only), and what they
    // can read on another matter or on none, cut down here to the same times-only shape.
    const busy = (
      await q.query<{
        member: string;
        member_name: string | null;
        all_day: boolean;
        starts_at: string | null;
        ends_at: string | null;
        start_date: string | null;
        end_date: string | null;
        recurrence: string | null;
        skips: string[];
      }>(
        `with w as (select w.a, w.b from ${window}),
              team as (select array(select t.user_id from public.matter_team t where t.matter_id = $2
                                    union select x.lead_id from public.matters x where x.id = $2 and x.lead_id is not null) as ids)
         select b.member::text as member, ${nameOf("b.member")} as member_name, b.all_day, ${stamp("b.starts_at")} as starts_at,
                ${stamp("b.ends_at")} as ends_at, b.start_date::text as start_date, b.end_date::text as end_date, b.recurrence, b.skips
         from (
           select k.member_id as member, k.all_day, k.starts_at, k.ends_at, k.start_date, k.end_date, k.recurrence, k.skips
           from w cross join team cross join lateral public.busy_blocks($1, team.ids, w.a, w.b) k
           union all
           select x.member, e.all_day, e.starts_at, e.ends_at, e.start_date, e.end_date, e.recurrence, ${SKIPS}
           from public.events e cross join w cross join team
           cross join lateral (
             select e.organizer_id as member
             union select g.user_id from public.event_guests g where g.event_id = e.id and g.response <> 'no'
           ) x
           where e.workspace_id = $1 and e.deleted_at is null and e.kind <> 'deadline' and e.matter_id is distinct from $2
             and x.member = any (team.ids) and ${LIVE_SERIES} and ${inWindow}
         ) b
         where $3::uuid is not null
         order by coalesce(b.starts_at, b.start_date::timestamptz), b.member
         limit ${BUSY_MAX + 1}`,
        [...scopeParams(m, s), from, days],
      )
    ).rows;
    truncated = busy.length > BUSY_MAX;
    for (const b of busy.slice(0, BUSY_MAX)) {
      rows.push({
        source: ref("busy", `${b.member}:${b.starts_at ?? b.start_date}`, null),
        revision: null,
        value: {
          busyOnly: true,
          memberId: b.member,
          memberName: b.member_name,
          allDay: b.all_day,
          startsAt: b.starts_at,
          endsAt: b.ends_at,
          startDate: b.start_date,
          endDate: b.end_date,
          /** When it repeats: the rule, with the times above its first, and the occurrences cancelled or moved. */
          recurrence: b.recurrence,
          skips: b.skips,
        },
      });
    }
  }
  return { rows, nextCursor: found.nextCursor, truncated };
};

/** An agreement's title, status and version. Never its text, its recipients or anything that signs. */
const readAgreements: Reader = async (q, m, s, p) => {
  const found = await page<Key & { title: string; status: string; revision: number; updated_at: string; sent_at: string | null; completed_at: string | null }>(
    q,
    {
      select: `g.title, g.status, g.revision, ${stamp("g.updated_at")} as updated_at, ${stamp("g.sent_at")} as sent_at, ${stamp("g.completed_at")} as completed_at`,
      from: `from public.agreements g where g.workspace_id = $1 and g.deleted_at is null and ${linked("g", s)}`,
      sort: "g.created_at",
      id: "g.id",
      dir: "desc",
      params: scopeParams(m, s),
    },
    p,
  );
  return {
    nextCursor: found.nextCursor,
    rows: found.rows.map((r) => ({
      source: ref("agreement", r.id, `/agreements/${r.id}`),
      revision: String(r.revision),
      value: { title: r.title, status: r.status, updatedAt: r.updated_at, sentAt: r.sent_at, completedAt: r.completed_at },
    })),
  };
};

/** A matter's records: what each is and its dates. Their pages come from `readRecordPageSpan`. A client has none. */
const readRecords: Reader = async (q, m, s, p) => {
  if (s.kind !== "matter") return { rows: [], nextCursor: null };
  const found = await page<
    Key & { name: string; kind: string; received_on: string | null; document_date: string | null; status: string; page_count: number | null; pages_flagged: number | null; rev: string }
  >(
    q,
    {
      select: `f.name, f.kind, f.received_on::text as received_on, f.document_date::text as document_date, f.status, f.page_count, f.pages_flagged,
               ${stamp("coalesce(f.updated_at, f.created_at)")} as rev`,
      from: `from public.evidence_files f where f.workspace_id = $1 and f.removed_at is null and f.matter_id = $2 and $3::uuid is not null`,
      sort: "f.created_at",
      id: "f.id",
      dir: "desc",
      params: scopeParams(m, s),
    },
    p,
  );
  return {
    nextCursor: found.nextCursor,
    rows: found.rows.map((r) => ({
      source: ref("record", r.id, `/matters/${s.matterId}`),
      revision: r.rev,
      value: { name: r.name, kind: r.kind, receivedOn: r.received_on, documentDate: r.document_date, status: r.status, pageCount: r.page_count, pagesFlagged: r.pages_flagged },
    })),
  };
};

/** A document's filing details: its title, owner and version. Never its text. */
const readDocs: Reader = async (q, m, s, p) => {
  const found = await page<Key & { title: string; owner: string; owner_name: string | null; revision: number; updated_at: string }>(
    q,
    {
      select: `d.title, d.owner_id::text as owner, ${nameOf("d.owner_id")} as owner_name, d.revision, ${stamp("d.updated_at")} as updated_at`,
      from: `from public.documents d where d.workspace_id = $1 and d.deleted_at is null and ${linked("d", s)}`,
      sort: "d.created_at",
      id: "d.id",
      dir: "desc",
      params: scopeParams(m, s),
    },
    p,
  );
  return {
    nextCursor: found.nextCursor,
    rows: found.rows.map((r) => ({
      source: ref("doc", r.id, `/docs/${r.id}`),
      revision: String(r.revision),
      value: { title: r.title, ownerId: r.owner, ownerName: r.owner_name, updatedAt: r.updated_at },
    })),
  };
};

const READERS: Record<ReaderName, Reader> = {
  client: readClient,
  matter: readMatter,
  activity: readActivity,
  tasks: readTasks,
  calendar: readCalendar,
  agreements: readAgreements,
  records: readRecords,
  docs: readDocs,
};

export interface ScopedReadOptions extends ReadPage {
  /** Which readers; all of them when left out. */
  readers?: readonly ReaderName[];
  /** Readers switched off: each answers `unavailable` (reason `off`) without touching the database. */
  off?: readonly ReaderName[];
  now?: () => Date;
}

/**
 * Reads a client or a matter through the readers asked for. The scope is resolved first, as the member: one they
 * cannot see reads as `not_found`, like one that does not exist. Each reader then runs in its own member
 * transaction, so one that fails is named as a gap and the rest still answer.
 */
export async function readScoped(db: SpectorDb, m: Actor, scope: ReadScope, opts: ScopedReadOptions = {}): Promise<ScopedRead> {
  const now = opts.now ?? (() => new Date());
  parseReadCursor(opts.cursor);
  const resolved = await db.asMember(m.userId, (q) => resolveReadScopeIn(q, m, scope));
  if (!resolved) return { status: "not_found" };
  const asked = READER_NAMES.filter((r) => (opts.readers ?? READER_NAMES).includes(r));
  const sections: Partial<Record<ReaderName, ReaderResult>> = {};
  const gaps: ReadGap[] = [];
  const down = (reader: ReaderName, reason: GapReason) => {
    sections[reader] = { status: "unavailable", reason, retrievedAt: now().toISOString() };
    gaps.push({ reader, reason });
  };
  for (const reader of asked) {
    if (opts.off?.includes(reader)) {
      down(reader, "off");
      continue;
    }
    try {
      // The scope is resolved again inside the reader's own transaction: access taken away between the two reads
      // gives nothing, not a stale answer.
      const read = await db.asMember(m.userId, async (q) => ((await resolveReadScopeIn(q, m, scope)) ? READERS[reader](q, m, resolved, opts) : null));
      const retrievedAt = now().toISOString();
      if (!read) return { status: "not_found" };
      sections[reader] = read.rows.length === 0 ? { status: "empty", retrievedAt } : { status: "ok", rows: read.rows, nextCursor: read.nextCursor, truncated: read.truncated === true, retrievedAt };
    } catch {
      down(reader, "failed");
    }
  }
  return { status: scopedStatus(sections), scope: resolved, sections, gaps, retrievedAt: now().toISOString() };
}

export type PageSpanRead =
  | { status: "not_found" }
  | { status: "unavailable"; reason: GapReason; retrievedAt: string }
  | { status: "empty"; retrievedAt: string }
  | { status: "ok"; rows: ReadRow[]; retrievedAt: string };

/**
 * A short run of one record's pages (at most `READ_PAGE_SPAN_MAX`, each cut at `READ_PAGE_TEXT_MAX` characters).
 * The record must be on the matter named: one on another matter reads as `not_found`. `quality` and `textSource` are the
 * page's own (`PageQuality`); both are "typed" where nobody could read the page and a person typed its text in.
 */
export async function readRecordPageSpan(
  db: SpectorDb,
  m: Actor,
  ask: { matterId: string; recordId: string; from: number; to?: number },
  opts: { off?: readonly ReaderName[]; now?: () => Date } = {},
): Promise<PageSpanRead> {
  const now = opts.now ?? (() => new Date());
  if (!isUuid(ask.recordId) || !Number.isInteger(ask.from) || ask.from < 1) return { status: "not_found" };
  const to = Math.min(ask.to ?? ask.from, ask.from + READ_PAGE_SPAN_MAX - 1);
  const scope = await db.asMember(m.userId, (q) => resolveReadScopeIn(q, m, { matterId: ask.matterId }));
  if (!scope) return { status: "not_found" };
  if (opts.off?.includes("records")) return { status: "unavailable", reason: "off", retrievedAt: now().toISOString() };
  try {
    const found = await db.asMember(m.userId, async (q) => {
      const file = (
        await q.query<{ id: string }>(
          `select f.id::text as id from public.evidence_files f
           where f.id = $1 and f.workspace_id = $2 and f.matter_id = $3 and f.removed_at is null`,
          [ask.recordId, m.firmId, ask.matterId],
        )
      ).rows[0];
      if (!file) return null;
      return (
        await q.query<{ id: string; page_no: number; text: string; text_source: string; quality: string; text_revision: number }>(
          `select p.id::text as id, p.page_no, left(p.text, $4) as text, p.text_source, p.quality, p.text_revision,
                  length(p.text) > $4 as truncated
           from public.evidence_pages p
           where p.file_id = $1 and p.workspace_id = $2 and p.matter_id = $3 and p.page_no between $5 and $6
           order by p.page_no`,
          [ask.recordId, m.firmId, ask.matterId, READ_PAGE_TEXT_MAX, ask.from, to],
        )
      ).rows as { id: string; page_no: number; text: string; text_source: string; quality: string; text_revision: number; truncated?: boolean }[];
    });
    const retrievedAt = now().toISOString();
    if (!found) return { status: "not_found" };
    if (found.length === 0) return { status: "empty", retrievedAt };
    return {
      status: "ok",
      retrievedAt,
      rows: found.map((p) => ({
        source: ref("record_page", p.id, `/matters/${ask.matterId}`),
        revision: String(p.text_revision),
        value: { recordId: ask.recordId, page: p.page_no, text: p.text, truncated: p.truncated === true, textSource: p.text_source, quality: p.quality },
      })),
    };
  } catch {
    return { status: "unavailable", reason: "failed", retrievedAt: now().toISOString() };
  }
}
